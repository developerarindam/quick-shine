"use client";

import { useState } from "react";
import { Check, Copy, Download, ShieldCheck, ShieldOff } from "lucide-react";
import { useConfirm, useToast } from "./overlays";
import { Badge, Button, Card, Field, Input, SectionTitle } from "./ui";
import { api, useApi } from "@/app/lib/api";
import { fmtDate } from "@/app/lib/format";

/* ───────────── Pieces shared by sign-in and My profile ───────────── */

/** 6-digit code box — big, numeric keypad on phones, fills from SMS-style autofill. */
export function CodeInput({ value, onChange, autoFocus = true }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <Input
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
      inputMode="numeric"
      autoComplete="one-time-code"
      placeholder="000000"
      aria-label="6-digit code"
      autoFocus={autoFocus}
      className="h-14 text-center font-mono text-2xl font-bold tracking-[0.5em] placeholder:tracking-[0.5em]"
    />
  );
}

/** QR code to scan, with the key to type in by hand if the camera won't do. */
export function SetupQr({ qr, secret }: { qr: string; secret: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3 text-sm text-slate-600">
      <ol className="list-decimal space-y-1 pl-5">
        <li>
          Open an authenticator app — <b>Google Authenticator</b>, <b>Microsoft Authenticator</b> or <b>Authy</b> (free).
        </li>
        <li>Tap “+” and scan this code.</li>
        <li>Type the 6-digit code it shows.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} alt="QR code for your authenticator app" width={200} height={200} className="mx-auto rounded-xl border border-slate-200 bg-white p-2" />
      <div className="rounded-xl bg-slate-50 px-3 py-2">
        <p className="text-xs text-slate-500">Can&apos;t scan? Enter this key in the app:</p>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 break-all font-mono text-sm font-semibold tracking-wider text-slate-800">{secret.match(/.{1,4}/g)?.join(" ")}</code>
          <button
            type="button"
            className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-white"
            aria-label="Copy key"
            onClick={() => navigator.clipboard?.writeText(secret).then(() => setCopied(true))}
          >
            {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Backup codes, shown once, with copy / download. */
export function BackupCodes({ codes }: { codes: string[] }) {
  const text = `Quick Shine backup codes — each works once\n\n${codes.join("\n")}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "quick-shine-backup-codes.txt" });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-3">
      <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
        If you lose your phone, each of these codes signs you in <b>once</b>. Keep them somewhere safe — they won&apos;t be shown again.
      </p>
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3 font-mono text-sm font-semibold tracking-wider text-slate-800">
        {codes.map((c) => (
          <span key={c} className="text-center">
            {c}
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="flex-1" icon={<Copy className="size-4" />} onClick={() => navigator.clipboard?.writeText(text)}>
          Copy
        </Button>
        <Button type="button" variant="outline" className="flex-1" icon={<Download className="size-4" />} onClick={download}>
          Download
        </Button>
      </div>
    </div>
  );
}

/* ───────────── My profile: turn on / off, new backup codes ───────────── */

type Status = { enabled: boolean; required: boolean; backupCodesLeft: number; enabledAt: string | null };

export function TwoFactorCard() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, reload } = useApi<Status>("/api/auth/2fa");
  const [setup, setSetup] = useState<{ qr: string; secret: string } | null>(null);
  const [mode, setMode] = useState<"" | "backup" | "disable">("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  const call = async <T,>(body: unknown) => {
    setBusy(true);
    try {
      return await api<T>("/api/auth/2fa", { method: "POST", body });
    } catch (e) {
      toast((e as Error).message, "error");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setSetup(null);
    setMode("");
    setCode("");
    setPassword("");
  };

  const start = async () => {
    const r = await call<{ qr: string; secret: string }>({ action: "setup" });
    if (r) setSetup(r);
  };
  const enable = async () => {
    const r = await call<{ backupCodes: string[] }>({ action: "enable", code });
    if (r) {
      reset();
      setCodes(r.backupCodes);
      toast("Two-step sign-in is on");
      reload();
    }
  };
  const newCodes = async () => {
    const r = await call<{ backupCodes: string[] }>({ action: "backup", code });
    if (r) {
      reset();
      setCodes(r.backupCodes);
      reload();
    }
  };
  const disable = async () => {
    const ok = await confirm({ title: "Turn off two-step sign-in?", message: "Your password alone will sign you in again.", confirmText: "Turn off", danger: true });
    if (!ok) return;
    if (await call({ action: "disable", password })) {
      reset();
      toast("Two-step sign-in is off");
      reload();
    }
  };

  return (
    <>
      <SectionTitle>Two-step sign-in</SectionTitle>
      <Card className="space-y-4 p-4">
        {!data ? (
          <p className="text-sm text-slate-400">Loading…</p>
        ) : codes ? (
          <>
            <BackupCodes codes={codes} />
            <Button className="w-full" onClick={() => setCodes(null)}>
              Done
            </Button>
          </>
        ) : !data.enabled ? (
          setup ? (
            <>
              <SetupQr qr={setup.qr} secret={setup.secret} />
              <CodeInput value={code} onChange={setCode} />
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={reset}>
                  Cancel
                </Button>
                <Button className="flex-1" loading={busy} disabled={code.length !== 6} onClick={enable} icon={<ShieldCheck className="size-4" />}>
                  Turn on
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-start gap-3">
                <ShieldOff className="mt-0.5 size-5 shrink-0 text-slate-400" />
                <p className="text-sm text-slate-600">
                  Off. Turn it on and signing in will also need a 6-digit code from an authenticator app on your phone — so a stolen password isn&apos;t enough.
                  {data.required && <b className="text-amber-700"> The studio requires it for your role — you&apos;ll be asked at your next sign-in.</b>}
                </p>
              </div>
              <Button className="w-full" loading={busy} onClick={start} icon={<ShieldCheck className="size-4" />}>
                Turn on two-step sign-in
              </Button>
            </>
          )
        ) : (
          <>
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" />
              <div className="text-sm text-slate-600">
                <p className="flex flex-wrap items-center gap-2">
                  <Badge tone="green">On</Badge>
                  {data.enabledAt && <span>since {fmtDate(data.enabledAt)}</span>}
                  {data.required && <Badge tone="brand">Required by the studio</Badge>}
                </p>
                <p className={data.backupCodesLeft <= 2 ? "mt-1 font-medium text-amber-700" : "mt-1"}>{data.backupCodesLeft} backup code(s) left</p>
              </div>
            </div>
            {mode === "backup" ? (
              <>
                <Field label="Code from your app">
                  <CodeInput value={code} onChange={setCode} />
                </Field>
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1" onClick={reset}>
                    Cancel
                  </Button>
                  <Button className="flex-1" loading={busy} disabled={code.length !== 6} onClick={newCodes}>
                    Make new codes
                  </Button>
                </div>
              </>
            ) : mode === "disable" ? (
              <>
                <Field label="Your password">
                  <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
                </Field>
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1" onClick={reset}>
                    Cancel
                  </Button>
                  <Button variant="danger" className="flex-1" loading={busy} disabled={!password} onClick={disable}>
                    Turn off
                  </Button>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setMode("backup")}>
                  New backup codes
                </Button>
                {!data.required && (
                  <Button variant="outline" size="sm" className="text-red-600" onClick={() => setMode("disable")}>
                    Turn off
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </Card>
    </>
  );
}
