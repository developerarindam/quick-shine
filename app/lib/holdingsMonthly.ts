// Who held how much money, month by month (studio time). For each person and month:
//   cash:   opening + collected + received (handovers in) − handed over − cash expenses = closing
//   online: opening + received − online expenses = closing
// Opening is the previous month's closing, so the last month's closing matches "right now".
// Same rules as cashPositions(); payments recorded before payment tracking aren't counted there either.
import mongoose from "mongoose";
import ServiceEntry from "@/app/models/ServiceEntry";
import CashHandover from "@/app/models/CashHandover";
import Expense from "@/app/models/Expense";
import User from "@/app/models/User";
import { dayKey } from "@/app/lib/attendance";
import { round2 } from "@/app/lib/jobs";

type Flow = { collected: number; received: number; handedOver: number; spent: number; onlineIn: number; onlineOut: number };
const empty = (): Flow => ({ collected: 0, received: 0, handedOver: 0, spent: 0, onlineIn: 0, onlineOut: 0 });

export type MonthRow = {
  userId: string;
  name: string;
  role: string;
  cash: { opening: number; collected: number; received: number; handedOver: number; spent: number; closing: number };
  online: { opening: number; received: number; spent: number; closing: number };
  closing: number;
};
export type Month = { key: string; people: MonthRow[]; totals: { cash: number; online: number; total: number; spent: number } };

export async function monthlyHoldings(): Promise<Month[]> {
  const [payments, handovers, expenses] = await Promise.all([
    ServiceEntry.aggregate([
      { $unwind: "$payments" },
      { $match: { "payments.by": { $exists: true, $ne: null } } },
      { $project: { _id: 0, by: "$payments.by", mode: "$payments.mode", amount: "$payments.amount", at: "$payments.at" } },
    ]),
    CashHandover.find({ status: "approved" }).select("from to amount decidedAt createdAt").lean<{ from: unknown; to?: unknown; amount: number; decidedAt?: Date; createdAt: Date }[]>(),
    Expense.find().select("amount mode date paidBy createdBy").lean<{ amount: number; mode: string; date: Date; paidBy?: unknown; createdBy?: unknown }[]>(),
  ]);

  // month → person → money in / out that month
  const flows = new Map<string, Map<string, Flow>>();
  const add = (when: Date | undefined, who: unknown, key: keyof Flow, amount: number) => {
    if (!when || !who || !amount) return;
    const month = dayKey(new Date(when)).slice(0, 7);
    const people = flows.get(month) ?? flows.set(month, new Map()).get(month)!;
    const f = people.get(String(who)) ?? people.set(String(who), empty()).get(String(who))!;
    f[key] += amount;
  };
  for (const p of payments) add(p.at, p.by, p.mode === "online" ? "onlineIn" : "collected", p.amount);
  for (const h of handovers) {
    const when = h.decidedAt || h.createdAt; // counts when it was approved
    add(when, h.to, "received", h.amount);
    add(when, h.from, "handedOver", h.amount);
  }
  for (const e of expenses) add(e.date, e.paidBy ?? e.createdBy, e.mode === "online" ? "onlineOut" : "spent", e.amount);

  const ids = new Set([...flows.values()].flatMap((m) => [...m.keys()]));
  const users = await User.find({ _id: { $in: [...ids].filter((id) => mongoose.isValidObjectId(id)) } })
    .select("name role")
    .lean<{ _id: unknown; name: string; role: string }[]>();
  const who = new Map(users.map((u) => [String(u._id), u]));

  // every month from the first one with money up to this month, oldest first
  const keys = [...flows.keys()].sort();
  if (!keys.length) return [];
  const months: string[] = [];
  const last = dayKey().slice(0, 7);
  for (let k = keys[0]; k <= last; ) {
    months.push(k);
    const [y, m] = k.split("-").map(Number);
    k = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  }

  const balance = new Map<string, { cash: number; online: number }>();
  const out: Month[] = [];
  for (const key of months) {
    const people: MonthRow[] = [];
    for (const id of ids) {
      const u = who.get(id);
      if (!u) continue;
      const f = flows.get(key)?.get(id) ?? empty();
      const before = balance.get(id) ?? { cash: 0, online: 0 };
      const cashClose = round2(before.cash + f.collected + f.received - f.handedOver - f.spent);
      const onlineClose = round2(before.online + f.onlineIn - f.onlineOut);
      balance.set(id, { cash: cashClose, online: onlineClose });
      const moved = f.collected || f.received || f.handedOver || f.spent || f.onlineIn || f.onlineOut;
      if (!moved && !cashClose && !onlineClose) continue; // nothing to show for this person yet
      people.push({
        userId: id,
        name: u.name,
        role: u.role,
        cash: { opening: round2(before.cash), collected: round2(f.collected), received: round2(f.received), handedOver: round2(f.handedOver), spent: round2(f.spent), closing: cashClose },
        online: { opening: round2(before.online), received: round2(f.onlineIn), spent: round2(f.onlineOut), closing: onlineClose },
        closing: round2(cashClose + onlineClose),
      });
    }
    people.sort((a, b) => b.closing - a.closing);
    const totals = people.reduce(
      (t, p) => ({ cash: round2(t.cash + p.cash.closing), online: round2(t.online + p.online.closing), total: round2(t.total + p.closing), spent: round2(t.spent + p.cash.spent + p.online.spent) }),
      { cash: 0, online: 0, total: 0, spent: 0 }
    );
    out.push({ key, people, totals });
  }
  return out.reverse(); // newest first
}
