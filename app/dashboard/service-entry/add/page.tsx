"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, History, Phone, Plus, Sparkles, UserPlus, X } from "lucide-react";
import { useLowStock, useSession } from "@/app/components/AppShell";
import { useToast } from "@/app/components/overlays";
import {
  Button,
  Card,
  Field,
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
  useEffect(() => {
    if (q.length < MIN_SEARCH) return;
    let live = true;
    const timer = setTimeout(() => {
      api<Bike[]>(`/api/bikes/search?vehicleNo=${encodeURIComponent(q)}`)
        .then((results) => live && setSearch({ q, results }))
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

  const selectBike = (b: Bike) => {
    setBike(b);
    setBikeQuery("");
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

  const save = async () => {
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
          collectedBy,
          date: canBackdate && dateTouched ? new Date(jobDate).toISOString() : undefined,
        },
      });
      toast(`Job #${job.jobNo} created`);
      if (job.lowStock?.length) {
        toast(`Low stock: ${job.lowStock.map((i) => i.name).join(", ")} — restock soon`, "error");
        lowStock.reload();
      }
      router.replace(`/dashboard/service-entry/${job._id}`);
    } catch (e) {
      toast((e as Error).message, "error");
      setSaving(false);
    }
  };

  return (
    <Page title="New job" back="/dashboard/service-entry" className="pb-[calc(8rem+env(safe-area-inset-bottom))] lg:pb-32">
      {/* ─────────── 1. Bike ─────────── */}
      <div ref={bikeSectionRef}>
        <SectionTitle>1 · Bike</SectionTitle>
        {bike ? (
          <Card className="flex items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <Plate number={bike.bikeNumber} size="lg" />
              <p className="mt-2 truncate text-sm font-medium text-slate-800">
                {[bike.model, bike.ownerName].filter(Boolean).join(" · ") || "No details"}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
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
              Change
            </Button>
          </Card>
        ) : (
          <Card className="p-4">
            <Input
              ref={bikeInputRef}
              value={bikeQuery}
              onChange={(e) => setBikeQuery(e.target.value.toUpperCase())}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (exactMatch) selectBike(exactMatch);
                  else if (suggestions.length === 1 && bikeQuery) selectBike(suggestions[0]);
                }
              }}
              placeholder="Bike number, e.g. WB 02 AB 1234"
              autoFocus={!preselect}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className="h-14 font-mono text-lg font-bold tracking-wider placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:tracking-normal"
            />
            <p className="mt-2 text-xs text-slate-500">You can also search by owner name or phone.</p>

            {searching ? (
              <div className="mt-3 space-y-2">
                <Skeleton className="h-12" />
                <Skeleton className="h-12" />
              </div>
            ) : (
              suggestions.length > 0 && (
                <div className="mt-3">
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
                    Matching bikes
                  </p>
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-100">
                    {suggestions.map((b) => (
                      <button
                        key={b._id}
                        type="button"
                        onClick={() => selectBike(b)}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-slate-50 active:bg-brand-50"
                      >
                        <Plate number={b.bikeNumber} size="sm" />
                        <span className="min-w-0 flex-1 truncate text-sm text-slate-600">
                          {[b.model, b.ownerName].filter(Boolean).join(" · ")}
                        </span>
                        <Plus className="size-4 shrink-0 text-brand-500" />
                      </button>
                    ))}
                  </div>
                </div>
              )
            )}

            {isNewBike && (
              <div className="mt-4 rounded-2xl border border-dashed border-brand-300 bg-brand-50/50 p-4">
                <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-brand-700">
                  <UserPlus className="size-4" /> New customer — {bikeQuery.trim()}
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Owner name">
                    <Input
                      value={newBike.ownerName}
                      onChange={(e) => setNewBike({ ...newBike, ownerName: e.target.value })}
                      placeholder="Customer name"
                      autoCapitalize="words"
                    />
                  </Field>
                  <Field label="Mobile">
                    <Input
                      value={newBike.phone}
                      onChange={(e) => setNewBike({ ...newBike, phone: e.target.value.replace(/[^\d+ ]/g, "") })}
                      placeholder="10-digit number"
                      type="tel"
                      inputMode="tel"
                      maxLength={14}
                    />
                  </Field>
                  <Field label="Bike model" className="sm:col-span-2">
                    <Input
                      value={newBike.model}
                      onChange={(e) => setNewBike({ ...newBike, model: e.target.value })}
                      placeholder="e.g. Royal Enfield Classic 350"
                    />
                  </Field>
                </div>
              </div>
            )}
          </Card>
        )}
      </div>

      {/* ─────────── 2. Services ─────────── */}
      <SectionTitle>2 · Services</SectionTitle>
      {services.loading && !services.data ? (
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : grouped.length === 0 ? (
        <Card className="p-5 text-center text-sm text-slate-500">
          No services set up yet. Ask the owner or a manager to add them under More → Services.
        </Card>
      ) : (
        <div className="space-y-4">
          {grouped.map((g) => (
            <div key={g.category}>
              <p className="mb-2 px-1 text-xs font-medium text-slate-400">{CATEGORY_LABEL[g.category]}</p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {g.items.map((s) => {
                  const on = lines.some((l) => l.serviceId === s._id);
                  return (
                    <button
                      key={s._id}
                      type="button"
                      onClick={() => toggleService(s)}
                      aria-pressed={on}
                      className={cn(
                        "relative flex min-h-20 flex-col justify-between rounded-2xl border-2 p-3 text-left transition active:scale-[0.97]",
                        on ? "border-brand-600 bg-brand-50" : "border-slate-200/80 bg-white"
                      )}
                    >
                      <span className={cn("pr-6 text-sm font-semibold leading-snug", on ? "text-brand-800" : "text-slate-800")}>
                        {s.name}
                      </span>
                      <span className={cn("mt-1 text-sm font-bold tabular-nums", on ? "text-brand-600" : "text-slate-500")}>
                        {inr(s.price)}
                        {hasCombo(s) && <span className="ml-1 text-[11px] font-semibold text-emerald-600">· {inr(s.comboPrice!)} combo</span>}
                      </span>
                      <span
                        className={cn(
                          "absolute right-2.5 top-2.5 flex size-5 items-center justify-center rounded-full border-2 transition",
                          on ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300"
                        )}
                      >
                        {on && <Check className="size-3" strokeWidth={3} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ─────────── 3. Bill ─────────── */}
      {lines.length > 0 && (
        <>
          <SectionTitle>3 · Bill</SectionTitle>
          <Card className="divide-y divide-slate-100">
            {lines.map((l, i) => (
              <div key={l.serviceId} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700">
                  {l.name}
                  {!l.edited && lines.length > 1 && hasCombo({ price: l.basePrice, comboPrice: l.comboPrice }) && (
                    <span className="ml-1.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">combo price</span>
                  )}
                </span>
                {!canSetPrice ? (
                  <span className="text-base font-semibold tabular-nums text-slate-900">{inr(Number(l.price) || 0)}</span>
                ) : (
                  <div className="relative w-28">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">₹</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      value={l.price}
                      aria-label={`Price for ${l.name}`}
                      onChange={(e) => setLines((prev) => prev.map((x, j) => (j === i ? { ...x, price: e.target.value, edited: true } : x)))}
                      className="h-10 w-full rounded-lg border border-slate-200 pl-6 pr-2 text-right text-base font-semibold tabular-nums outline-none focus:border-brand-500"
                    />
                  </div>
                )}
                <button
                  type="button"
                  aria-label={`Remove ${l.name}`}
                  onClick={() => setLines((prev) => applyCombo(prev.filter((_, j) => j !== i)))}
                  className="flex size-8 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-500"
                >
                  <X className="size-4" />
                </button>
              </div>
            ))}

            {canDiscount && (
              <div className="space-y-3 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="flex-1 text-sm font-medium text-slate-700">Discount</span>
                  <Segmented
                    size="sm"
                    className="w-24"
                    value={discountType}
                    onChange={setDiscountType}
                    options={[
                      { value: "flat", label: "₹" },
                      { value: "percent", label: "%" },
                    ]}
                  />
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={discount}
                    placeholder="0"
                    aria-label="Discount"
                    onChange={(e) => setDiscount(e.target.value)}
                    className="h-10 w-24 rounded-lg border border-slate-200 px-2 text-right text-base font-semibold tabular-nums outline-none focus:border-brand-500"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {(discountType === "flat" ? [0, 50, 100, 200] : [0, 5, 10, 15]).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setDiscount(v ? String(v) : "")}
                      className={cn(
                        "h-8 rounded-full border px-3 text-xs font-semibold",
                        (Number(discount) || 0) === v ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 text-slate-600"
                      )}
                    >
                      {v === 0 ? "None" : discountType === "flat" ? `₹${v}` : `${v}%`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1 bg-slate-50/70 px-4 py-3 text-sm">
              <Row label="Subtotal" value={inr(totals.subtotal)} />
              {totals.discountAmount > 0 && <Row label="Discount" value={`− ${inr(totals.discountAmount)}`} className="text-emerald-600" />}
              <Row label="Total" value={inr(totals.total)} className="pt-1 text-base font-bold text-slate-900" />
            </div>
          </Card>
        </>
      )}

      {/* ─────────── 4. Payment & status ─────────── */}
      <SectionTitle>{lines.length > 0 ? "4" : "3"} · Payment & status</SectionTitle>
      <Card className="space-y-4 p-4">
        {canBackdate && (
          <Field
            label="Job date & time"
            hint={backdated ? undefined : "Defaults to now — change it only to enter an older job"}
          >
            <Input
              type="datetime-local"
              value={jobDate}
              max={toDateTimeInput(new Date())}
              onChange={(e) => {
                if (!e.target.value) return;
                setJobDate(e.target.value);
                setDateTouched(true);
              }}
            />
            {backdated && (
              <span className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                Back-dated entry: {fmtDateTime(new Date(jobDate))}
                <button
                  type="button"
                  className="font-semibold text-brand-700"
                  onClick={() => {
                    setJobDate(toDateTimeInput(new Date()));
                    setDateTouched(false);
                  }}
                >
                  Use now
                </button>
              </span>
            )}
          </Field>
        )}
        <Field label="Payment">
          <Segmented
            value={paymentType}
            onChange={setPaymentType}
            options={[
              { value: "cash", label: "Cash" },
              { value: "online", label: "Online" },
              { value: "split", label: <span className="leading-tight">Cash + Online</span> },
              { value: "due", label: "Pay later" },
            ]}
          />
        </Field>
        {paymentType === "split" && (
          <div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Cash">
                <MoneyInput value={splitCash} onChange={(e) => setSplitCash(e.target.value)} placeholder="0" autoFocus />
              </Field>
              <Field label="Online">
                <MoneyInput
                  value={splitOnline ?? (cashPart > 0 ? String(Math.max(0, totals.total - cashPart)) : "")}
                  onChange={(e) => setSplitOnline(e.target.value)}
                  placeholder="0"
                />
              </Field>
            </div>
            <p className={cn("mt-2 text-xs", splitLeft < 0 ? "font-medium text-red-600" : splitLeft > 0 ? "font-medium text-amber-700" : "text-slate-500")}>
              {splitLeft < 0
                ? `${inr(-splitLeft)} more than the bill of ${inr(totals.total)}`
                : splitLeft > 0
                  ? `${inr(splitLeft)} left as due`
                  : `Cash ${inr(cashPart)} + Online ${inr(onlinePart)} = ${inr(totals.total)}`}
            </p>
          </div>
        )}
        {paymentType === "due" && (
          <Field label="Advance received (cash)" hint="Leave empty if nothing was paid yet">
            <MoneyInput value={advance} onChange={(e) => setAdvance(e.target.value)} placeholder="0" />
          </Field>
        )}
        {(paymentType === "online" || paymentType === "split") && <OnlinePayeeNote />}
        {takesCash && (
          <Field label="Cash collected by" hint="This person holds the cash until they hand it over">
            <Select value={collectedBy} onChange={(e) => setCollectedBy(e.target.value)}>
              {(team.data || [{ _id: user.id, name: user.name }]).map((m) => (
                <option key={m._id} value={m._id}>
                  {m.name}
                  {m._id === user.id ? " (me)" : ""}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <Field label="Job status">
          <Segmented
            value={status}
            onChange={setStatus}
            size="sm"
            options={(["pending", "in_progress", "completed", "delivered"] as JobStatus[]).map((s) => ({
              value: s,
              label: STATUS_META[s].short,
            }))}
          />
        </Field>

        <Field label="Assigned to">
          <Select value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
            {(team.data || [{ _id: user.id, name: user.name }]).map((m) => (
              <option key={m._id} value={m._id}>
                {m.name}
                {m._id === user.id ? " (me)" : ""}
              </option>
            ))}
          </Select>
        </Field>

        {showNotes ? (
          <Field label="Notes">
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Scratches on tank, customer wants it by 5pm…"
              autoFocus
            />
          </Field>
        ) : (
          <button type="button" onClick={() => setShowNotes(true)} className="flex items-center gap-1 text-sm font-semibold text-brand-600">
            <ChevronDown className="size-4" /> Add a note
          </button>
        )}
      </Card>

      {/* ─────────── Sticky save bar ─────────── */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur-lg lg:left-64">
        <div className="mx-auto flex max-w-4xl items-center gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-500">
              {lines.length} service{lines.length === 1 ? "" : "s"}
              {paymentType === "due" ? " · pay later" : ""}
              {paymentType === "split" ? (splitLeft > 0 ? " · part paid" : " · cash + online") : ""}
              {backdated ? ` · ${fmtDate(new Date(jobDate))}` : ""}
            </p>
            <p className="text-xl font-bold tabular-nums text-slate-900">{inr(totals.total)}</p>
          </div>
          <Button size="lg" onClick={save} loading={saving} disabled={!canSave} icon={!saving && <Sparkles className="size-5" />} className="min-w-40">
            Save job
          </Button>
        </div>
      </div>
    </Page>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("flex justify-between tabular-nums text-slate-600", className)}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
