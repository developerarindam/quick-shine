"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Check, History, Keyboard, Phone, Plus, ScanLine, Sparkles, UserPlus, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useLowStock, useSession } from "@/app/components/AppShell";
import { useToast } from "@/app/components/overlays";
import {
  Button,
  Card,
  Input,
  MoneyInput,
  Page,
  Plate,
  SectionTitle,
  Segmented,
  Select,
  Skeleton,
  Textarea,
  cn,
} from "@/app/components/ui";
import { api, useApi } from "@/app/lib/api";
import { STATUS_META, calcTotals, type DiscountType, type JobStatus, type PaymentType } from "@/app/lib/jobs";
import { fmtDate, fmtDateTime, inr, toDateTimeInput } from "@/app/lib/format";
import { allowed, can } from "@/app/lib/roles";
import { OnlinePayeeNote } from "@/app/components/OnlinePayeeNote";
import type { Bike, Service, TeamMember } from "@/app/lib/types";

const CATEGORY_LABEL: Record<Service["category"], string> = {
  basic: "Wash & basic",
  premium: "Premium detailing",
  addon: "Add-ons",
};

const compact = (s?: string) => (s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

// the plate scanner (and its OCR engine) only load when someone taps Scan
const PlateScanner = dynamic(() => import("@/app/components/PlateScanner"), { ssr: false });

// suggestions (and the new-customer form) appear only after this many letters / digits
const MIN_SEARCH = 6;

// basePrice / comboPrice come from the services list; `edited` = price typed by hand (never auto-changed)
type Line = { serviceId: string; name: string; price: string; basePrice: number; comboPrice?: number; edited?: boolean };

const hasCombo = (s: { price: number; comboPrice?: number | null }) => s.comboPrice !== undefined && s.comboPrice !== null && s.comboPrice !== s.price;

/** With 2+ services, lines that have a combo price use it (e.g. Foam Wash ₹119 → ₹99); alone they use the normal price. */
function applyCombo(lines: Line[]): Line[] {
  const combo = lines.length > 1;
  return lines.map((l) =>
    l.edited ? l : { ...l, price: String(combo && l.comboPrice !== undefined && l.comboPrice !== null ? l.comboPrice : l.basePrice) }
  );
}

export default function NewJobPage() {
  return (
    <Suspense>
      <NewJobForm />
    </Suspense>
  );
}

function NewJobForm() {
  const router = useRouter();
  const params = useSearchParams();
  const user = useSession();
  const toast = useToast();
  const lowStock = useLowStock();

  const services = useApi<Service[]>("/api/services");
  const team = useApi<TeamMember[]>("/api/users?lite=1");

  // ── Bike ──
  const [bikeQuery, setBikeQuery] = useState("");
  const [bike, setBike] = useState<Bike | null>(null);
  const [newBike, setNewBike] = useState({ ownerName: "", phone: "", model: "" });
  const bikeInputRef = useRef<HTMLInputElement>(null);
  const bikeSectionRef = useRef<HTMLDivElement>(null);

  // ── Services & bill ──
  const [lines, setLines] = useState<Line[]>([]);
  const [discountType, setDiscountType] = useState<DiscountType>("flat");
  const [discount, setDiscount] = useState("");

  // ── Payment & workflow ──
  const [paymentType, setPaymentType] = useState<PaymentType | "split">("cash");
  const [advance, setAdvance] = useState("");
  // Cash + Online: online follows "total − cash" until it's typed in by hand
  const [splitCash, setSplitCash] = useState("");
  const [splitOnline, setSplitOnline] = useState<string | null>(null);
  const [status, setStatus] = useState<JobStatus>("in_progress");
  const [assignedTo, setAssignedTo] = useState(user.id);
  const [notes, setNotes] = useState("");
  const [collectedBy, setCollectedBy] = useState(user.id);
  // Super Admin can enter an older job; untouched means "now" (set by the server)
  const canBackdate = can.editHistory(user.role);
  // without these permissions the list / combo price is billed and there's no discount
  const canSetPrice = allowed(user, "editPrices");
  const canDiscount = allowed(user, "giveDiscount");
  const [jobDate, setJobDate] = useState(() => toDateTimeInput(new Date()));
  const [dateTouched, setDateTouched] = useState(false);
  const backdated = dateTouched && new Date(jobDate).getTime() < Date.now() - 10 * 60 * 1000;
  const [showNotes, setShowNotes] = useState(false);
  const [saving, setSaving] = useState(false);

  // Pre-select a bike when coming from the bike's page (?bike=<id>) — loads just that bike
  const preselect = params.get("bike");
  useEffect(() => {
    if (!preselect) return;
    let live = true;
    api<{ bike: Bike; jobs: unknown[] }>(`/api/bikes/${preselect}`)
      .then((r) => live && setBike((cur) => cur || { ...r.bike, visits: r.jobs.length }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [preselect]);

  // No bikes are loaded up front: once MIN_SEARCH letters / digits are typed, the server
  // looks the number up (after a short pause in typing) and returns the matching bike(s).
  const q = compact(bikeQuery);
  const [search, setSearch] = useState<{ q: string; results?: Bike[]; failed?: boolean }>({ q: "" });
  // a scanned plate that matches a known bike exactly is picked straight away
  const [scanOpen, setScanOpen] = useState(false);
  const scannedRef = useRef("");
  useEffect(() => {
    if (q.length < MIN_SEARCH) return;
    let live = true;
    const timer = setTimeout(() => {
      api<Bike[]>(`/api/bikes/search?vehicleNo=${encodeURIComponent(q)}`)
        .then((results) => {
          if (!live) return;
          setSearch({ q, results });
          const exact = scannedRef.current === q && results.find((b) => compact(b.bikeNumber) === q);
          if (exact) {
            scannedRef.current = "";
            setBike(exact);
            setBikeQuery("");
          }
        })
        .catch(() => live && setSearch({ q, failed: true }));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q]);
  // only use an answer that belongs to what's typed now
  const current = q.length >= MIN_SEARCH && search.q === q ? search : null;
  const searching = q.length >= MIN_SEARCH && !current;
  const suggestions = current?.results || [];
  const exactMatch = suggestions.find((b) => compact(b.bikeNumber) === q);
  // nothing found for this number → new customer
  const isNewBike = !bike && !!current && suggestions.length === 0;

  // keyboard: highlighted suggestion (↑ / ↓, Enter picks it)
  const [hi, setHi] = useState(0);
  const highlighted = suggestions.length ? Math.min(hi, suggestions.length - 1) : -1;
  const ownerRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const modelRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const [showDiscount, setShowDiscount] = useState(false);
  const [showDate, setShowDate] = useState(false);
  const [showKeys, setShowKeys] = useState(false);

  const selectBike = (b: Bike) => {
    setBike(b);
    setBikeQuery("");
    setHi(0);
  };

  const clearBike = () => {
    setBike(null);
    setTimeout(() => bikeInputRef.current?.focus(), 50);
  };

  // ── Services ──
  const grouped = useMemo(() => {
    const g: Record<string, Service[]> = {};
    for (const s of services.data || []) (g[s.category] ||= []).push(s);
    return (["basic", "premium", "addon"] as const).filter((c) => g[c]?.length).map((c) => ({ category: c, items: g[c] }));
  }, [services.data]);
  // keys 1–9, 0 toggle the first ten services, in the order they're shown
  const keyOf = useMemo(() => {
    const m = new Map<string, string>();
    grouped.flatMap((g) => g.items).slice(0, 10).forEach((s, i) => m.set(s._id, i === 9 ? "0" : String(i + 1)));
    return m;
  }, [grouped]);

  const toggleService = (s: Service) => {
    setLines((prev) =>
      applyCombo(
        prev.some((l) => l.serviceId === s._id)
          ? prev.filter((l) => l.serviceId !== s._id)
          : [...prev, { serviceId: s._id, name: s.name, price: String(s.price), basePrice: s.price, comboPrice: s.comboPrice ?? undefined }]
      )
    );
  };

  const totals = calcTotals(
    lines.map((l) => Number(l.price) || 0),
    Number(discount) || 0,
    discountType
  );

  const cashPart = Number(splitCash) || 0;
  const onlinePart = splitOnline === null ? Math.max(0, totals.total - cashPart) : Number(splitOnline) || 0;
  const splitLeft = Math.round((totals.total - cashPart - onlinePart) * 100) / 100;
  const takesCash = paymentType === "cash" || (paymentType === "due" && Number(advance) > 0) || (paymentType === "split" && cashPart > 0);

  // ── Save ──
  const canSave = (bike || isNewBike) && lines.length > 0;

  /** Ready for the next bike: keeps the people, and a back-dated day when entering old jobs. */
  const resetForNext = () => {
    setBike(null);
    setBikeQuery("");
    setNewBike({ ownerName: "", phone: "", model: "" });
    setLines([]);
    setDiscount("");
    setShowDiscount(false);
    setPaymentType("cash");
    setAdvance("");
    setSplitCash("");
    setSplitOnline(null);
    setStatus("in_progress");
    setNotes("");
    setShowNotes(false);
    setSaving(false);
    setTimeout(() => bikeInputRef.current?.focus(), 50);
  };

  const save = async (another = false) => {
    if (saving) return;
    if (!bike && !isNewBike) {
      toast("Enter the bike number first", "error");
      bikeSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      bikeInputRef.current?.focus();
      return;
    }
    if (lines.length === 0) {
      toast("Pick at least one service", "error");
      return;
    }
    const phoneDigits = newBike.phone.replace(/\D/g, "");
    if (isNewBike && phoneDigits && phoneDigits.length < 10) {
      toast("Phone number looks incomplete", "error");
      return;
    }

    if (paymentType === "split") {
      if (splitLeft < 0) return toast("Cash + online is more than the bill", "error");
      if (cashPart <= 0 || onlinePart <= 0) return toast("Enter both the cash and the online amount", "error");
    }

    setSaving(true);
    try {
      const job = await api<{ _id: string; jobNo: number; lowStock: { name: string }[] }>("/api/service-entry", {
        method: "POST",
        body: {
          bikeId: bike?._id,
          bike: bike ? undefined : { bikeNumber: bikeQuery, ...newBike },
          services: lines.map((l) => ({ serviceId: l.serviceId, price: Number(l.price) || 0 })),
          discount: Number(discount) || 0,
          discountType,
          paymentType,
          advance: paymentType === "due" ? Number(advance) || 0 : 0,
          ...(paymentType === "split" ? { cashAmount: cashPart, onlineAmount: onlinePart } : {}),
          status,
          assignedTo,
          notes,
          // only cash has a collector — online always goes to the online account
          collectedBy: takesCash ? collectedBy : undefined,
          date: canBackdate && dateTouched ? new Date(jobDate).toISOString() : undefined,
        },
      });
      if (job.lowStock?.length) {
        toast(`Low stock: ${job.lowStock.map((i) => i.name).join(", ")} — restock soon`, "error");
        lowStock.reload();
      }
      if (another) {
        toast(`Job #${job.jobNo} saved — next bike`);
        resetForNext();
      } else {
        toast(`Job #${job.jobNo} created`);
        router.replace(`/dashboard/service-entry/${job._id}`);
      }
    } catch (e) {
      toast((e as Error).message, "error");
      setSaving(false);
    }
  };

  // ── Keyboard shortcuts ──
  // the latest handler, so the one listener always sees current state
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  const handleKey = (e: KeyboardEvent) => {
    // save works everywhere, even while typing
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      save(e.shiftKey);
      return;
    }
    const el = e.target as HTMLElement;
    const typing = el.closest("input, textarea, select, [contenteditable=true]");
    if (e.key === "Escape") {
      if (showKeys) return setShowKeys(false);
      if (typing) (el as HTMLElement).blur();
      return;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;

    const k = e.key.toLowerCase();
    const service = [...keyOf.entries()].find(([, key]) => key === e.key)?.[0];
    if (service) {
      const s = services.data?.find((x) => x._id === service);
      if (s) {
        e.preventDefault();
        toggleService(s);
      }
      return;
    }
    const pay: Record<string, PaymentType | "split"> = { c: "cash", o: "online", b: "split", l: "due" };
    const stat: Record<string, JobStatus> = { w: "pending", p: "in_progress", r: "completed", d: "delivered" };
    if (pay[k]) {
      e.preventDefault();
      setPaymentType(pay[k]);
    } else if (stat[k]) {
      e.preventDefault();
      setStatus(stat[k]);
    } else if (e.key === "/") {
      e.preventDefault();
      if (bike) clearBike();
      else bikeInputRef.current?.focus();
    } else if (k === "n") {
      e.preventDefault();
      setShowNotes(true);
      setTimeout(() => notesRef.current?.focus(), 30);
    } else if (e.key === "?") {
      e.preventDefault();
      setShowKeys((v) => !v);
    }
  };
  useEffect(() => {
    onKey.current = handleKey;
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // Enter in the new-customer fields moves to the next one
  const nextOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const next = e.currentTarget.dataset.next;
    const target = next === "phone" ? phoneRef.current : next === "model" ? modelRef.current : null;
    if (target) target.focus();
    else (e.target as HTMLInputElement).blur();
  };

  const people = team.data || [{ _id: user.id, name: user.name }];
  const status4 = ["pending", "in_progress", "completed", "delivered"] as JobStatus[];

  return (
    <Page wide="full" title="New job" back="/dashboard/service-entry" className="pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-8">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* ═════════ Left: bike + services ═════════ */}
        <div className="min-w-0">
          <div ref={bikeSectionRef}>
            <SectionTitle
              action={
                <button type="button" onClick={() => setShowKeys((v) => !v)} className="hidden items-center gap-1 text-xs font-semibold text-brand-600 lg:flex">
                  <Keyboard className="size-3.5" /> Shortcuts <Kbd>?</Kbd>
                </button>
              }
            >
              1 · Bike
            </SectionTitle>
            {bike ? (
              <Card className="flex items-center gap-3 p-3">
                <Plate number={bike.bikeNumber} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800">{[bike.model, bike.ownerName].filter(Boolean).join(" · ") || "No details"}</p>
                  <p className="flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
                    {bike.phone && (
                      <span className="flex items-center gap-1">
                        <Phone className="size-3" /> {bike.phone}
                      </span>
                    )}
                    {bike.visits ? (
                      <span className="flex items-center gap-1">
                        <History className="size-3" /> {bike.visits} visit(s)
                        {bike.lastVisit && `, last ${fmtDate(bike.lastVisit)}`}
                      </span>
                    ) : (
                      // the number search doesn't count visits, so only say "first" when we know
                      bike.visits === 0 && <span>First visit</span>
                    )}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={clearBike}>
                  Change <Kbd className="ml-1 max-lg:hidden">/</Kbd>
                </Button>
              </Card>
            ) : (
              <Card className="p-3">
                <div className="flex gap-2">
                <Input
                  ref={bikeInputRef}
                  value={bikeQuery}
                  onChange={(e) => {
                    setBikeQuery(e.target.value.toUpperCase());
                    setHi(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown" && suggestions.length) {
                      e.preventDefault();
                      setHi((h) => Math.min(h + 1, suggestions.length - 1));
                    } else if (e.key === "ArrowUp" && suggestions.length) {
                      e.preventDefault();
                      setHi((h) => Math.max(h - 1, 0));
                    } else if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
                      e.preventDefault();
                      if (highlighted >= 0) selectBike(suggestions[highlighted]);
                      else if (exactMatch) selectBike(exactMatch);
                      else if (isNewBike) ownerRef.current?.focus();
                    } else if (e.key === "Escape" && bikeQuery) {
                      e.preventDefault();
                      e.stopPropagation();
                      setBikeQuery("");
                    }
                  }}
                  placeholder="Bike number, e.g. WB 02 AB 1234"
                  autoFocus={!preselect}
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  aria-autocomplete="list"
                  className="h-12 font-mono text-lg font-bold tracking-wider placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:tracking-normal"
                />
                {/* scan the plate with the phone camera or the counter PC's webcam */}
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 shrink-0 px-3"
                  onClick={() => setScanOpen(true)}
                  icon={<ScanLine className="size-5" />}
                  aria-label="Scan number plate"
                  title="Scan number plate"
                >
                  <span className="max-sm:hidden">Scan</span>
                </Button>
                </div>
                {!bikeQuery && (
                  <p className="mt-1.5 text-xs text-slate-500">
                    Type at least 6 characters of the number.<span className="max-lg:hidden"> ↑ ↓ to choose, Enter to pick.</span>
                  </p>
                )}

                {searching ? (
                  <div className="mt-2 space-y-2">
                    <Skeleton className="h-11" />
                  </div>
                ) : (
                  suggestions.length > 0 && (
                    <div className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-100" role="listbox">
                      {suggestions.map((b, i) => (
                        <button
                          key={b._id}
                          type="button"
                          role="option"
                          aria-selected={i === highlighted}
                          onClick={() => selectBike(b)}
                          onMouseEnter={() => setHi(i)}
                          className={cn("flex w-full items-center gap-3 px-3 py-2 text-left transition", i === highlighted ? "bg-brand-50" : "hover:bg-slate-50")}
                        >
                          <Plate number={b.bikeNumber} size="sm" />
                          <span className="min-w-0 flex-1 truncate text-sm text-slate-600">{[b.model, b.ownerName].filter(Boolean).join(" · ")}</span>
                          {i === highlighted ? <Kbd className="max-lg:hidden">Enter</Kbd> : <Plus className="size-4 shrink-0 text-brand-500" />}
                        </button>
                      ))}
                    </div>
                  )
                )}

                {isNewBike && (
                  <div className="mt-3 rounded-xl border border-dashed border-brand-300 bg-brand-50/50 p-3">
                    <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-brand-700">
                      <UserPlus className="size-4" /> New customer — {bikeQuery.trim()}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Input ref={ownerRef} value={newBike.ownerName} onChange={(e) => setNewBike({ ...newBike, ownerName: e.target.value })} onKeyDown={nextOnEnter} data-next="phone" placeholder="Owner name" autoCapitalize="words" aria-label="Owner name" />
                      <Input
                        ref={phoneRef}
                        value={newBike.phone}
                        onChange={(e) => setNewBike({ ...newBike, phone: e.target.value.replace(/[^\d+ ]/g, "") })}
                        onKeyDown={nextOnEnter} data-next="model"
                        placeholder="Mobile (10 digits)"
                        type="tel"
                        inputMode="tel"
                        maxLength={14}
                        aria-label="Mobile"
                      />
                      <Input ref={modelRef} value={newBike.model} onChange={(e) => setNewBike({ ...newBike, model: e.target.value })} onKeyDown={nextOnEnter} placeholder="Bike model" aria-label="Bike model" />
                    </div>
                  </div>
                )}
              </Card>
            )}
          </div>

          {/* services */}
          <SectionTitle>2 · Services</SectionTitle>
          {services.loading && !services.data ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-14" />
              ))}
            </div>
          ) : grouped.length === 0 ? (
            <Card className="p-5 text-center text-sm text-slate-500">No services set up yet. Ask the owner or a manager to add them under More → Services.</Card>
          ) : (
            <div className="space-y-3">
              {grouped.map((g) => (
                <div key={g.category}>
                  <p className="mb-1.5 px-1 text-xs font-medium text-slate-400">{CATEGORY_LABEL[g.category]}</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-4">
                    {g.items.map((s) => {
                      const on = lines.some((l) => l.serviceId === s._id);
                      const key = keyOf.get(s._id);
                      return (
                        <button
                          key={s._id}
                          type="button"
                          onClick={() => toggleService(s)}
                          aria-pressed={on}
                          aria-keyshortcuts={key}
                          className={cn(
                            "flex items-center gap-2 rounded-xl border-2 px-3 py-2 text-left transition active:scale-[0.98]",
                            on ? "border-brand-600 bg-brand-50" : "border-slate-200/80 bg-white hover:border-slate-300"
                          )}
                        >
                          <span className="min-w-0 flex-1">
                            <span className={cn("block truncate text-sm font-semibold", on ? "text-brand-800" : "text-slate-800")}>{s.name}</span>
                            <span className={cn("block text-xs font-bold tabular-nums", on ? "text-brand-600" : "text-slate-500")}>
                              {s.code && <span className="mr-1 font-mono tracking-wide text-slate-400">{s.code} ·</span>}
                              {inr(s.price)}
                              {hasCombo(s) && <span className="ml-1 font-semibold text-emerald-600">· {inr(s.comboPrice!)} combo</span>}
                            </span>
                          </span>
                          {on ? (
                            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white">
                              <Check className="size-3" strokeWidth={3} />
                            </span>
                          ) : key ? (
                            <Kbd className="shrink-0 max-lg:hidden">{key}</Kbd>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ═════════ Right: bill, payment, people, save (sticky on desktop) ═════════ */}
        <div className="lg:sticky lg:top-4">
          <SectionTitle>3 · Bill & payment</SectionTitle>
          <Card className="divide-y divide-slate-100">
            {/* bill */}
            {lines.length === 0 ? (
              <p className="px-4 py-3 text-sm text-slate-400">No services yet — pick them on the left{keyOf.size ? " or press 1–9" : ""}.</p>
            ) : (
              <div className="py-1">
                {lines.map((l, i) => (
                  <div key={l.serviceId} className="flex items-center gap-2 px-4 py-1.5">
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-700">
                      {l.name}
                      {!l.edited && lines.length > 1 && hasCombo({ price: l.basePrice, comboPrice: l.comboPrice }) && (
                        <span className="ml-1.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">combo</span>
                      )}
                    </span>
                    {!canSetPrice ? (
                      <span className="text-sm font-semibold tabular-nums text-slate-900">{inr(Number(l.price) || 0)}</span>
                    ) : (
                      <div className="relative w-24">
                        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">₹</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          value={l.price}
                          aria-label={`Price for ${l.name}`}
                          onChange={(e) => setLines((prev) => prev.map((x, j) => (j === i ? { ...x, price: e.target.value, edited: true } : x)))}
                          className="h-8 w-full rounded-lg border border-slate-200 pl-5 pr-2 text-right text-sm font-semibold tabular-nums outline-none focus:border-brand-500"
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      aria-label={`Remove ${l.name}`}
                      onClick={() => setLines((prev) => applyCombo(prev.filter((_, j) => j !== i)))}
                      className="flex size-7 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-500"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {canDiscount && lines.length > 0 && (
              <div className="px-4 py-2">
                {showDiscount || Number(discount) > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-slate-700">Discount</span>
                    <Segmented size="sm" className="w-20" value={discountType} onChange={setDiscountType} options={[{ value: "flat", label: "₹" }, { value: "percent", label: "%" }]} />
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      value={discount}
                      placeholder="0"
                      aria-label="Discount"
                      autoFocus={showDiscount && !discount}
                      onChange={(e) => setDiscount(e.target.value)}
                      className="h-8 w-20 rounded-lg border border-slate-200 px-2 text-right text-sm font-semibold tabular-nums outline-none focus:border-brand-500"
                    />
                    {(discountType === "flat" ? [50, 100] : [5, 10]).map((v) => (
                      <button key={v} type="button" onClick={() => setDiscount(String(v))} className="h-7 rounded-full border border-slate-200 px-2.5 text-xs font-semibold text-slate-600">
                        {discountType === "flat" ? `₹${v}` : `${v}%`}
                      </button>
                    ))}
                  </div>
                ) : (
                  <button type="button" onClick={() => setShowDiscount(true)} className="text-sm font-semibold text-brand-600">
                    + Discount
                  </button>
                )}
              </div>
            )}

            <div className="flex items-baseline justify-between bg-slate-50/70 px-4 py-2.5">
              <span className="text-sm text-slate-500">
                Total
                {totals.discountAmount > 0 && <span className="text-emerald-600"> · {inr(totals.discountAmount)} off {inr(totals.subtotal)}</span>}
              </span>
              <span className="text-2xl font-bold tabular-nums text-slate-900">{inr(totals.total)}</span>
            </div>

            {/* payment */}
            <div className="space-y-2.5 px-4 py-3">
              <Segmented
                value={paymentType}
                onChange={setPaymentType}
                size="sm"
                options={[
                  { value: "cash", label: <KeyLabel label="Cash" k="C" /> },
                  { value: "online", label: <KeyLabel label="Online" k="O" /> },
                  { value: "split", label: <KeyLabel label="Both" k="B" /> },
                  { value: "due", label: <KeyLabel label="Later" k="L" /> },
                ]}
              />
              {paymentType === "split" && (
                <div>
                  <div className="grid grid-cols-2 gap-2">
                    <MoneyInput value={splitCash} onChange={(e) => setSplitCash(e.target.value)} placeholder="Cash" aria-label="Cash" autoFocus className="h-10" />
                    <MoneyInput
                      value={splitOnline ?? (cashPart > 0 ? String(Math.max(0, totals.total - cashPart)) : "")}
                      onChange={(e) => setSplitOnline(e.target.value)}
                      placeholder="Online"
                      aria-label="Online"
                      className="h-10"
                    />
                  </div>
                  <p className={cn("mt-1.5 text-xs", splitLeft < 0 ? "font-medium text-red-600" : splitLeft > 0 ? "font-medium text-amber-700" : "text-slate-500")}>
                    {splitLeft < 0
                      ? `${inr(-splitLeft)} more than the bill of ${inr(totals.total)}`
                      : splitLeft > 0
                        ? `${inr(splitLeft)} left as due`
                        : `Cash ${inr(cashPart)} + Online ${inr(onlinePart)} = ${inr(totals.total)}`}
                  </p>
                </div>
              )}
              {paymentType === "due" && (
                <MoneyInput value={advance} onChange={(e) => setAdvance(e.target.value)} placeholder="Advance received in cash (optional)" aria-label="Advance received" className="h-10" />
              )}
              {(paymentType === "online" || paymentType === "split") && <OnlinePayeeNote />}
            </div>

            {/* status & people */}
            <div className="space-y-2.5 px-4 py-3">
              <Segmented
                value={status}
                onChange={setStatus}
                size="sm"
                options={status4.map((st, i) => ({ value: st, label: <KeyLabel label={STATUS_META[st].short} k={"WPRD"[i]} /> }))}
              />
              <div className={cn("grid gap-2", takesCash && "grid-cols-2")}>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-500">Done by</span>
                  <Select value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} className="h-10 text-sm">
                    {people.map((m) => (
                      <option key={m._id} value={m._id}>
                        {m.name}
                        {m._id === user.id ? " (me)" : ""}
                      </option>
                    ))}
                  </Select>
                </label>
                {takesCash && (
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-slate-500">Cash collected by</span>
                    <Select value={collectedBy} onChange={(e) => setCollectedBy(e.target.value)} className="h-10 text-sm">
                      {people.map((m) => (
                        <option key={m._id} value={m._id}>
                          {m.name}
                          {m._id === user.id ? " (me)" : ""}
                        </option>
                      ))}
                    </Select>
                  </label>
                )}
              </div>

              {/* back-date (Super Admin) and note, folded away until needed */}
              {canBackdate && (showDate || backdated) && (
                <div>
                  <Input
                    type="datetime-local"
                    value={jobDate}
                    max={toDateTimeInput(new Date())}
                    className="h-10 text-sm"
                    aria-label="Job date & time"
                    onChange={(e) => {
                      if (!e.target.value) return;
                      setJobDate(e.target.value);
                      setDateTouched(true);
                    }}
                  />
                  {backdated && (
                    <span className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800">
                      Back-dated: {fmtDateTime(new Date(jobDate))} — kept for the next job too
                      <button
                        type="button"
                        className="font-semibold text-brand-700"
                        onClick={() => {
                          setJobDate(toDateTimeInput(new Date()));
                          setDateTouched(false);
                          setShowDate(false);
                        }}
                      >
                        Use now
                      </button>
                    </span>
                  )}
                </div>
              )}
              {showNotes && (
                <Textarea ref={notesRef} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Scratches on tank, customer wants it by 5pm…" rows={2} autoFocus aria-label="Notes" />
              )}
              <div className="flex gap-4 text-sm font-semibold text-brand-600">
                {!showNotes && (
                  <button type="button" onClick={() => setShowNotes(true)} className="flex items-center gap-1">
                    + Note <Kbd className="max-lg:hidden">N</Kbd>
                  </button>
                )}
                {canBackdate && !showDate && !backdated && (
                  <button type="button" onClick={() => setShowDate(true)}>
                    + Older date
                  </button>
                )}
              </div>
            </div>

            {/* save — desktop */}
            <div className="hidden gap-2 p-4 lg:flex">
              <Button size="lg" className="flex-1" onClick={() => save(false)} loading={saving} disabled={!canSave} icon={!saving && <Sparkles className="size-5" />}>
                Save job
              </Button>
              <Button size="lg" variant="outline" onClick={() => save(true)} disabled={!canSave || saving} title="Save and start the next job (Ctrl + Shift + Enter)">
                Save & next
              </Button>
            </div>
            <p className="hidden px-4 pb-3 text-center text-[11px] text-slate-400 lg:block">
              <Kbd>Ctrl</Kbd> + <Kbd>Enter</Kbd> save · <Kbd>Ctrl</Kbd> + <Kbd>Shift</Kbd> + <Kbd>Enter</Kbd> save & next
            </p>
          </Card>
        </div>
      </div>

      {/* ─────────── Phone: sticky save bar ─────────── */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur-lg lg:hidden">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-500">
              {lines.length} service{lines.length === 1 ? "" : "s"}
              {paymentType === "due" ? " · pay later" : ""}
              {paymentType === "split" ? (splitLeft > 0 ? " · part paid" : " · cash + online") : ""}
              {backdated ? ` · ${fmtDate(new Date(jobDate))}` : ""}
            </p>
            <p className="text-xl font-bold tabular-nums text-slate-900">{inr(totals.total)}</p>
          </div>
          <Button size="lg" variant="outline" onClick={() => save(true)} disabled={!canSave || saving} aria-label="Save and start the next job">
            & next
          </Button>
          <Button size="lg" onClick={() => save(false)} loading={saving} disabled={!canSave} icon={!saving && <Sparkles className="size-5" />}>
            Save
          </Button>
        </div>
      </div>

      <PlateScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onResult={(plate) => {
          scannedRef.current = compact(plate);
          setBike(null);
          setBikeQuery(plate);
          setHi(0);
        }}
      />

      {/* ─────────── Shortcut help (?) ─────────── */}
      {showKeys && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setShowKeys(false)}>
          <Card className="w-full max-w-md p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-semibold text-slate-900">
                <Keyboard className="size-4" /> Keyboard shortcuts
              </h2>
              <button type="button" onClick={() => setShowKeys(false)} aria-label="Close" className="rounded-full p-1 text-slate-400 hover:bg-slate-100">
                <X className="size-4" />
              </button>
            </div>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
              {(
                [
                  [["Type number"], "Find the bike (6+ characters)"],
                  [["↑", "↓", "Enter"], "Pick a suggested bike"],
                  [["Enter"], "New customer: next field"],
                  [["1", "–", "9", "0"], "Add / remove a service"],
                  [["C", "O", "B", "L"], "Cash · Online · Both · Later"],
                  [["W", "P", "R", "D"], "Waiting · Working · Ready · Delivered"],
                  [["N"], "Add a note"],
                  [["/"], "Change the bike"],
                  [["Esc"], "Leave a box (shortcuts work again)"],
                  [["Ctrl", "Enter"], "Save job"],
                  [["Ctrl", "Shift", "Enter"], "Save & start the next job"],
                ] as [string[], string][]
              ).map(([keys, what]) => (
                <div key={what} className="contents">
                  <dt className="flex flex-wrap gap-1">
                    {keys.map((k) => (k === "–" || k === "Type number" ? <span key={k} className="text-xs text-slate-500">{k}</span> : <Kbd key={k}>{k}</Kbd>))}
                  </dt>
                  <dd className="text-slate-600">{what}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-slate-400">Letter and number keys work when you&apos;re not typing in a box.</p>
          </Card>
        </div>
      )}
    </Page>
  );
}

/** A keyboard key, e.g. <Kbd>Enter</Kbd>. */
function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd className={cn("inline-flex min-w-5 items-center justify-center rounded-md border border-slate-300 bg-slate-50 px-1 font-sans text-[10px] font-semibold leading-4 text-slate-500 shadow-[0_1px_0_rgb(0_0_0/0.08)]", className)}>
      {children}
    </kbd>
  );
}

/** Segment label with its shortcut letter (letter shown on desktop only). */
function KeyLabel({ label, k }: { label: string; k: string }) {
  return (
    <span className="flex items-center gap-1">
      {label}
      <span className="text-[10px] font-semibold opacity-50 max-lg:hidden">{k}</span>
    </span>
  );
}
