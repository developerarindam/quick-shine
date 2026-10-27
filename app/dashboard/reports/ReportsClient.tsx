"use client";

import { useMemo, useState } from "react";
import { AlertCircle, Banknote, ClipboardList, Receipt, Smartphone, TrendingUp, Wallet } from "lucide-react";
import Link from "next/link";
import { Avatar, Card, Chips, ErrorState, Input, Page, SectionTitle, Segmented, Skeleton, Stat, cn } from "@/app/components/ui";
import { RankList, RevenueChart, type Report } from "@/app/components/charts";
import { useApi } from "@/app/lib/api";
import { ROLE_LABEL, type Role } from "@/app/lib/roles";
import {
  RANGE_LABEL,
  capitalize,
  endOfDay,
  fromDateInput,
  inr,
  rangeFor,
  rangeQuery,
  toDateInput,
  type RangePreset,
} from "@/app/lib/format";

export default function ReportsClient() {
  const [preset, setPreset] = useState<RangePreset>("month");
  const [custom, setCustom] = useState(() => ({ from: toDateInput(new Date(Date.now() - 29 * 86400000)), to: toDateInput(new Date()) }));

  const range = useMemo(
    () => (preset === "custom" ? { from: fromDateInput(custom.from), to: endOfDay(fromDateInput(custom.to)) } : rangeFor(preset)),
    [preset, custom]
  );
  const tz = new Date().getTimezoneOffset();
  const { data, loading, error, reload } = useApi<Report>(`/api/reports?${rangeQuery(range)}&tz=${tz}`);
  const s = data?.summary;

  return (
    <Page title="Reports" back="/dashboard/more" wide>
      <Chips
        value={preset}
        onChange={setPreset}
        options={(["today", "week", "month", "lastMonth", "custom"] as RangePreset[]).map((p) => ({ value: p, label: RANGE_LABEL[p] }))}
      />
      {preset === "custom" && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Input type="date" aria-label="From" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} />
          <Input type="date" aria-label="To" value={custom.to} min={custom.from} max={toDateInput(new Date())} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} />
        </div>
      )}

      {error ? (
        <div className="mt-4">
          <ErrorState message={error} onRetry={reload} />
        </div>
      ) : !s ? (
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <div className={cn("transition-opacity", loading && "opacity-60")}>
          {/* Headline */}
          <div className="mt-4 rounded-3xl bg-linear-to-br from-brand-600 to-brand-900 p-5 text-white">
            <p className="text-sm text-white/70">Profit · billed minus expenses</p>
            <p className={cn("mt-1 text-4xl font-bold tracking-tight tabular-nums", s.profit < 0 && "text-red-200")}>{inr(s.profit)}</p>
            <p className="mt-2 text-sm text-white/80">
              Cash in hand after expenses: <span className="font-semibold tabular-nums">{inr(s.cashflow)}</span>
            </p>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Billed" value={inr(s.billed)} sub={s.discounts ? `${inr(s.discounts)} discounts given` : undefined} icon={<TrendingUp className="size-4" />} />
            <Stat label="Collected" value={inr(s.collected.total)} icon={<Wallet className="size-4" />} tone="green" />
            <Stat label="Expenses" value={inr(s.expenses)} icon={<Receipt className="size-4" />} tone="amber" href="/dashboard/expenses" />
            <Stat label="Jobs" value={s.jobs} sub={`Avg ${inr(Math.round(s.avgTicket))} / job`} icon={<ClipboardList className="size-4" />} tone="violet" />
            <Stat label="Cash" value={inr(s.collected.cash)} icon={<Banknote className="size-4" />} tone="gray" />
            <Stat label="UPI / Online" value={inr(s.collected.online)} icon={<Smartphone className="size-4" />} tone="blue" />
            <Stat
              label="Outstanding dues"
              value={inr(s.dues.amount)}
              sub={`${s.dues.count} job(s) · all time`}
              icon={<AlertCircle className="size-4" />}
              tone="red"
              href="/dashboard/service-entry?tab=due"
            />
          </div>

          <Holdings />

          <SectionTitle>Revenue by {data.series.unit}</SectionTitle>
          <RevenueChart points={data.series.points} unit={data.series.unit} />

          <div className="grid gap-x-6 lg:grid-cols-2">
            <div>
              <SectionTitle>Top services</SectionTitle>
              <RankList
                empty="No services sold in this period"
                rows={data.services.slice(0, 10).map((x) => ({ label: x.name, value: x.revenue, detail: `${x.count}×` }))}
              />
            </div>
            <div>
              <SectionTitle>Team performance</SectionTitle>
              <RankList empty="No jobs in this period" rows={data.staff.map((x) => ({ label: x.name, value: x.billed, detail: `${x.jobs} job(s)` }))} />
            </div>
            <div>
              <SectionTitle>Expenses by category</SectionTitle>
              <RankList
                empty="No expenses in this period"
                tone="amber"
                rows={data.expenseCategories.map((x) => ({ label: capitalize(x.category), value: x.amount }))}
              />
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}

/* ───────────── Who is holding the money (right now) ───────────── */

type Holding = {
  userId: string;
  name: string;
  role: Role;
  cash: { collected: number; received: number; handedOver: number; spent: number; pending: number; inHand: number };
  online: { received: number; spent: number; balance: number };
  total: number;
};

function Holdings() {
  const [view, setView] = useState<"now" | "month">("now");
  return (
    <>
      <SectionTitle
        action={
          <Link href="/dashboard/cash" className="text-xs font-semibold text-brand-600">
            Cash &amp; handover →
          </Link>
        }
      >
        Who is holding the money
      </SectionTitle>
      <Segmented
        className="mb-3"
        size="sm"
        value={view}
        onChange={setView}
        options={[
          { value: "now", label: "Right now" },
          { value: "month", label: "Month wise" },
        ]}
      />
      {view === "now" ? <HoldingsNow /> : <HoldingsByMonth />}
    </>
  );
}

function HoldingsNow() {
  const { data, error, reload } = useApi<{ people: Holding[]; totals: { cash: number; online: number; total: number } }>("/api/reports/holdings");

  return (
    <>
      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="h-40" />
      ) : (
        <Card className="divide-y divide-slate-100">
          <div className="grid grid-cols-3 gap-2 px-4 py-3 text-center">
            <div>
              <p className="font-bold tabular-nums text-slate-900">{inr(data.totals.cash)}</p>
              <p className="text-xs text-slate-500">Cash held</p>
            </div>
            <div>
              <p className="font-bold tabular-nums text-slate-900">{inr(data.totals.online)}</p>
              <p className="text-xs text-slate-500">Online held</p>
            </div>
            <div>
              <p className="font-bold tabular-nums text-brand-700">{inr(data.totals.total)}</p>
              <p className="text-xs text-slate-500">Total</p>
            </div>
          </div>
          {data.people.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">Nobody is holding studio money</p>
          ) : (
            data.people.map((p) => (
              <div key={p.userId} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <Avatar name={p.name} className="size-9 text-xs" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-slate-900">{p.name}</p>
                    <p className="text-xs text-slate-500">{ROLE_LABEL[p.role] || p.role}</p>
                  </div>
                  <div className="text-right">
                    <p className={cn("text-lg font-bold tabular-nums", p.total < 0 ? "text-red-600" : "text-slate-900")}>{inr(p.total)}</p>
                    <p className="text-[11px] text-slate-500">holding now</p>
                  </div>
                </div>
                <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                  <div className="rounded-xl bg-emerald-50 px-3 py-2">
                    <p className="flex justify-between font-semibold text-emerald-800">
                      <span>Cash in hand</span>
                      <span className="tabular-nums">{inr(p.cash.inHand)}</span>
                    </p>
                    <p className="mt-0.5 text-emerald-700/80">
                      collected {inr(p.cash.collected)}
                      {p.cash.received ? ` + received ${inr(p.cash.received)}` : ""}
                      {p.cash.handedOver ? ` − handed over ${inr(p.cash.handedOver)}` : ""}
                      {p.cash.spent ? ` − spent ${inr(p.cash.spent)}` : ""}
                    </p>
                    {p.cash.pending > 0 && <p className="mt-0.5 font-medium text-amber-700">{inr(p.cash.pending)} handover waiting for approval</p>}
                  </div>
                  {(p.online.received !== 0 || p.online.spent !== 0) && (
                  <div className="rounded-xl bg-sky-50 px-3 py-2">
                    <p className="flex justify-between font-semibold text-sky-800">
                      <span>Online account</span>
                      <span className="tabular-nums">{inr(p.online.balance)}</span>
                    </p>
                    <p className="mt-0.5 text-sky-700/80">
                      received {inr(p.online.received)}
                      {p.online.spent ? ` − spent ${inr(p.online.spent)}` : ""}
                    </p>
                  </div>
                  )}
                </div>
              </div>
            ))
          )}
          <p className="px-4 py-2.5 text-[11px] text-slate-500">
            Right now, all time — not limited to the dates above. Expenses include salaries paid. A negative amount means they spent more than they took in.
          </p>
        </Card>
      )}
    </>
  );
}

/* ───────────── Month wise: opening → in / out → closing ───────────── */

type MonthRow = {
  userId: string;
  name: string;
  role: Role;
  cash: { opening: number; collected: number; received: number; handedOver: number; spent: number; closing: number };
  online: { opening: number; received: number; spent: number; closing: number };
  closing: number;
};
type Month = { key: string; people: MonthRow[]; totals: { cash: number; online: number; total: number; spent: number } };

const monthLabel = (key: string) => new Date(`${key}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

function Line({ label, value, sign, strong, always }: { label: string; value: number; sign?: "+" | "−"; strong?: boolean; always?: boolean }) {
  if (!strong && !always && !value) return null;
  return (
    <p className={cn("flex justify-between tabular-nums", strong && "mt-0.5 border-t border-black/5 pt-0.5 font-semibold")}>
      <span>{label}</span>
      <span>
        {sign && value ? `${sign} ` : ""}
        {inr(value)}
      </span>
    </p>
  );
}

function HoldingsByMonth() {
  const { data, error, reload } = useApi<{ months: Month[] }>("/api/reports/holdings?monthly=1");
  const [picked, setPicked] = useState("");
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <Skeleton className="h-40" />;
  if (!data.months.length) return <Card className="p-6 text-center text-sm text-slate-500">No money recorded yet</Card>;

  const month = data.months.find((m) => m.key === picked) || data.months[0];
  return (
    <>
      <Chips value={month.key} onChange={setPicked} options={data.months.map((m) => ({ value: m.key, label: monthLabel(m.key) }))} />
      <Card className="mt-3 divide-y divide-slate-100">
        <div className="grid grid-cols-3 gap-2 px-4 py-3 text-center">
          <div>
            <p className="font-bold tabular-nums text-slate-900">{inr(month.totals.cash)}</p>
            <p className="text-xs text-slate-500">Cash at month end</p>
          </div>
          <div>
            <p className="font-bold tabular-nums text-slate-900">{inr(month.totals.online)}</p>
            <p className="text-xs text-slate-500">Online at month end</p>
          </div>
          <div>
            <p className="font-bold tabular-nums text-brand-700">{inr(month.totals.total)}</p>
            <p className="text-xs text-slate-500">Total · {inr(month.totals.spent)} spent</p>
          </div>
        </div>
        {month.people.map((p) => {
          const hasOnline = p.online.opening || p.online.received || p.online.spent || p.online.closing;
          const hasCash = p.cash.opening || p.cash.collected || p.cash.received || p.cash.handedOver || p.cash.spent || p.cash.closing;
          return (
            <div key={p.userId} className="px-4 py-3">
              <div className="flex items-center gap-3">
                <Avatar name={p.name} className="size-9 text-xs" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900">{p.name}</p>
                  <p className="text-xs text-slate-500">{ROLE_LABEL[p.role] || p.role}</p>
                </div>
                <div className="text-right">
                  <p className={cn("text-lg font-bold tabular-nums", p.closing < 0 ? "text-red-600" : "text-slate-900")}>{inr(p.closing)}</p>
                  <p className="text-[11px] text-slate-500">at month end</p>
                </div>
              </div>
              <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                {!!hasCash && (
                <div className="rounded-xl bg-emerald-50 px-3 py-2 text-emerald-800">
                  <p className="mb-0.5 font-semibold">Cash</p>
                  <Line label="Start of month" value={p.cash.opening} always />
                  <Line label="Collected from customers" value={p.cash.collected} sign="+" />
                  <Line label="Received in handovers" value={p.cash.received} sign="+" />
                  <Line label="Handed over" value={p.cash.handedOver} sign="−" />
                  <Line label="Expenses" value={p.cash.spent} sign="−" />
                  <Line label="End of month" value={p.cash.closing} strong />
                </div>
                )}
                {!!hasOnline && (
                  <div className="rounded-xl bg-sky-50 px-3 py-2 text-sky-800">
                    <p className="mb-0.5 font-semibold">Online account</p>
                    <Line label="Start of month" value={p.online.opening} always />
                    <Line label="Received" value={p.online.received} sign="+" />
                    <Line label="Expenses" value={p.online.spent} sign="−" />
                    <Line label="End of month" value={p.online.closing} strong />
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <p className="px-4 py-2.5 text-[11px] text-slate-500">
          Each month starts with what the person held at the end of the month before. Handovers count in the month they were approved. Expenses include salaries.
        </p>
      </Card>
    </>
  );
}
