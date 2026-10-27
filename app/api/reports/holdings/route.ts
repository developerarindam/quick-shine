// Who is holding how much money right now (all time, not the report's date range).
// ?monthly=1 → the same, month by month (opening → money in / out → closing).
//   cash   = in hand from Cash & handover: collected + received − handed over − cash expenses
//   online = online payments received into their account − online expenses paid from it
//   total  = cash + online
import mongoose from "mongoose";
import ServiceEntry from "@/app/models/ServiceEntry";
import Expense from "@/app/models/Expense";
import { ok, withAuth } from "@/app/lib/auth";
import { cashPositions } from "@/app/lib/cash";
import { round2 } from "@/app/lib/jobs";
import { monthlyHoldings } from "@/app/lib/holdingsMonthly";

const sumBy = (rows: { _id: unknown; total: number }[]) => new Map(rows.map((r) => [String(r._id), r.total]));

export const GET = withAuth("viewReports", async (req) => {
  if (new URL(req.url).searchParams.get("monthly")) return ok({ months: await monthlyHoldings() });

  const [cash, onlineIn, onlineOut] = await Promise.all([
    cashPositions(),
    ServiceEntry.aggregate([
      { $unwind: "$payments" },
      { $match: { "payments.mode": "online", "payments.by": { $exists: true, $ne: null } } },
      { $group: { _id: "$payments.by", total: { $sum: "$payments.amount" } } },
    ]),
    Expense.aggregate([
      { $match: { mode: "online" } },
      { $addFields: { payer: { $ifNull: ["$paidBy", "$createdBy"] } } },
      { $match: { payer: { $ne: null } } },
      { $group: { _id: "$payer", total: { $sum: "$amount" } } },
    ]),
  ]);

  const received = sumBy(onlineIn);
  const spent = sumBy(onlineOut);
  // online money can sit with someone who never handled cash — make sure they're listed
  const ids = new Set([...cash.map((c) => c.userId), ...received.keys(), ...spent.keys()]);
  const missing = [...ids].filter((id) => !cash.some((c) => c.userId === id) && mongoose.isValidObjectId(id));
  const extra = missing.length
    ? await mongoose.model("User").find({ _id: { $in: missing } }).select("name role").lean<{ _id: unknown; name: string; role: string }[]>()
    : [];
  const names = new Map([...cash.map((c) => [c.userId, { name: c.name, role: c.role }] as const), ...extra.map((u) => [String(u._id), { name: u.name, role: u.role }] as const)]);

  const people = [...ids]
    .filter((id) => names.has(id))
    .map((id) => {
      const c = cash.find((x) => x.userId === id);
      const onlineReceived = round2(received.get(id) || 0);
      const onlineSpent = round2(spent.get(id) || 0);
      const online = round2(onlineReceived - onlineSpent);
      const cashInHand = c?.inHand || 0;
      return {
        userId: id,
        name: names.get(id)!.name,
        role: names.get(id)!.role,
        cash: {
          collected: c?.collected || 0,
          received: c?.received || 0,
          handedOver: c?.handedOver || 0,
          spent: c?.spent || 0,
          pending: c?.pending || 0,
          inHand: cashInHand,
        },
        online: { received: onlineReceived, spent: onlineSpent, balance: online },
        total: round2(cashInHand + online),
      };
    })
    .filter((p) => p.total !== 0 || p.cash.collected || p.online.received || p.cash.spent || p.online.spent)
    .sort((a, b) => b.total - a.total);

  const totals = people.reduce(
    (t, p) => ({ cash: round2(t.cash + p.cash.inHand), online: round2(t.online + p.online.balance), total: round2(t.total + p.total) }),
    { cash: 0, online: 0, total: 0 }
  );
  return ok({ people, totals });
});
