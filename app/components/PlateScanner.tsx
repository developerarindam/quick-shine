"use client";

// Number-plate scanner for New job. Everything happens on the phone: the camera picture is
// cropped to the guide box, cleaned up (grey, contrast, black & white) and read by Tesseract.js
// (free, open source). The reading engine and its language file come from a public CDN the
// first time and are cached by the browser — no server, no API key, nothing uploaded.

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ImageUp, Loader2, RefreshCw, X } from "lucide-react";
import type { Worker } from "tesseract.js";
import { readPlate } from "@/app/lib/plate";
import { Button } from "./ui";

// the guide box on screen: plate-shaped (bike plates are about 2 : 1)
const BOX_ASPECT = 2;
const BOX_MAX_W = 560;
const boxSize = (cw: number, ch: number) => {
  let w = Math.min(cw * 0.84, BOX_MAX_W);
  let h = w / BOX_ASPECT;
  if (h > ch * 0.6) {
    h = ch * 0.6;
    w = h * BOX_ASPECT;
  }
  return { w, h };
};
type Rect = { x: number; y: number; w: number; h: number };

let workerPromise: Promise<Worker> | null = null;
/** One reading engine for the whole session, started when the scanner first opens. */
function getWorker() {
  workerPromise ||= (async () => {
    const { createWorker, PSM } = await import("tesseract.js");
    const worker = await createWorker("eng");
    await worker.setParameters({
      tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK, // two-line bike plates
    });
    return worker;
  })().catch((e) => {
    workerPromise = null; // let the next attempt retry (e.g. after going online)
    throw e;
  });
  return workerPromise;
}

/** The part of the picture to read, at most 1000 px wide. */
function cropTo(source: CanvasImageSource, r: Rect) {
  const scale = Math.min(1, 1000 / r.w);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(r.w * scale);
  canvas.height = Math.round(r.h * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

/** Crop → grey → stretch contrast → black & white. Dark text on a light plate comes out black on white. */
function prepare(source: CanvasImageSource, r: Rect): HTMLCanvasElement {
  const { canvas, ctx } = cropTo(source, r);

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  const grey = new Uint8Array(canvas.width * canvas.height);
  let min = 255;
  let max = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const g = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    grey[p] = g;
    if (g < min) min = g;
    if (g > max) max = g;
  }
  // Otsu's threshold on the contrast-stretched picture
  const range = Math.max(1, max - min);
  const hist = new Array(256).fill(0);
  for (let p = 0; p < grey.length; p++) hist[(grey[p] = ((grey[p] - min) * 255) / range)]++;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = grey.length - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  // plates are mostly background: if most pixels came out dark, it's light text on dark — flip it
  let dark = 0;
  for (let p = 0; p < grey.length; p++) if (grey[p] < threshold) dark++;
  const flip = dark > grey.length / 2;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const black = grey[p] < threshold !== flip;
    d[i] = d[i + 1] = d[i + 2] = black ? 0 : 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

async function recognize(source: CanvasImageSource, r: Rect) {
  const worker = await getWorker();
  // cleaned-up picture first; if that finds no plate, the plain picture as a fallback
  const first = readPlate((await worker.recognize(prepare(source, r))).data.text);
  if (first) return first;
  return readPlate((await worker.recognize(cropTo(source, r).canvas)).data.text);
}

type State = "starting" | "ready" | "nocamera" | "reading" | "failed";

/** Full-screen scanner. Calls onResult with the plate (e.g. "WB 02 AB 1234") and closes. */
export default function PlateScanner({ open, onClose, onResult }: { open: boolean; onClose: () => void; onResult: (plate: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<State>("starting");
  const [engineReady, setEngineReady] = useState(false);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    if (!open) return;
    let live = true;
    // warm the reading engine while the camera starts
    getWorker()
      .then(() => live && setEngineReady(true))
      .catch(() => {});
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera API");
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (!live) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setState("ready");
      } catch {
        if (live) setState("nocamera");
      }
    })();
    return () => {
      live = false;
      stop();
      setState("starting");
    };
  }, [open, stop]);

  const finish = (plate: string) => {
    stop();
    onResult(plate);
    onClose();
  };

  const snap = async () => {
    const v = videoRef.current;
    const stage = stageRef.current;
    if (!v || !stage || !v.videoWidth) return;
    // the video fills the screen trimmed ("cover"): map the on-screen guide box onto the picture
    const { width: cw, height: ch } = stage.getBoundingClientRect();
    const s = Math.max(cw / v.videoWidth, ch / v.videoHeight);
    const box = boxSize(cw, ch);
    const crop = { w: box.w / s, h: box.h / s, x: (v.videoWidth - box.w / s) / 2, y: (v.videoHeight - box.h / s) / 2 };
    setState("reading");
    try {
      const found = await recognize(v, crop);
      if (found) finish(found.compact);
      else setState("failed");
    } catch {
      setState("failed");
    }
  };

  const fromPhoto = async (file?: File | null) => {
    if (!file) return;
    setState("reading");
    try {
      const bitmap = await createImageBitmap(file);
      // a photo is usually framed on the plate already — read the whole picture
      const found = await recognize(bitmap, { x: 0, y: 0, w: bitmap.width, h: bitmap.height });
      bitmap.close();
      if (found) finish(found.compact);
      else setState("failed");
    } catch {
      setState("failed");
    }
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black text-white" role="dialog" aria-label="Scan number plate">
      <div className="flex items-center justify-between px-4 pb-2 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <p className="font-semibold">Scan number plate</p>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 hover:bg-white/10">
          <X className="size-5" />
        </button>
      </div>

      <div ref={stageRef} className="relative min-h-0 flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted className="absolute inset-0 h-full w-full object-cover" />
        {state !== "nocamera" && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center [container-type:size]">
            {/* guide box — matches the crop that gets read */}
            <div
              className="rounded-2xl border-[3px] border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]"
              style={{ width: `min(84%, ${BOX_MAX_W}px, ${60 * BOX_ASPECT}cqh)`, aspectRatio: `${BOX_ASPECT} / 1` }}
            />
          </div>
        )}
        {state === "nocamera" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center text-sm text-white/80">
            <Camera className="size-10 text-white/60" />
            Camera isn&apos;t available here — take or choose a photo of the plate instead.
          </div>
        )}
        {state === "reading" && (
          <div className="absolute inset-x-0 bottom-6 flex justify-center">
            <span className="flex items-center gap-2 rounded-full bg-black/70 px-4 py-2 text-sm">
              <Loader2 className="size-4 animate-spin" /> Reading plate…
            </span>
          </div>
        )}
        {state === "failed" && (
          <div className="absolute inset-x-4 bottom-6 rounded-2xl bg-black/75 p-4 text-center text-sm">
            Couldn&apos;t read the plate. Fill the box with the plate, hold steady and avoid glare — or close and type it.
          </div>
        )}
      </div>

      <div className="space-y-3 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4">
        <p className="text-center text-xs text-white/60">
          {state === "ready" || state === "failed" ? "Fit the whole plate inside the box" : state === "starting" ? "Starting camera…" : " "}
          {!engineReady && state !== "nocamera" ? " · getting the reader ready (first time only)" : ""}
        </p>
        <div className="flex items-center justify-center gap-6">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex size-12 items-center justify-center rounded-full bg-white/10"
            aria-label="Choose a photo"
          >
            <ImageUp className="size-5" />
          </button>
          {state !== "nocamera" ? (
            <button
              type="button"
              onClick={snap}
              disabled={state !== "ready" && state !== "failed"}
              aria-label="Capture"
              className="flex size-18 items-center justify-center rounded-full border-4 border-white bg-white/20 transition active:scale-95 disabled:opacity-40"
            >
              {state === "failed" ? <RefreshCw className="size-7" /> : <span className="size-12 rounded-full bg-white" />}
            </button>
          ) : (
            <Button size="lg" onClick={() => fileRef.current?.click()} icon={<Camera className="size-5" />}>
              Take photo
            </Button>
          )}
          <span className="size-12" />
        </div>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => fromPhoto(e.target.files?.[0])} />
      </div>
    </div>
  );
}
