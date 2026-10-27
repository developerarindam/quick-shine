// Slows down guessing: failed attempts per key (email, IP, or a user's 2-step codes) inside a window.
import LoginAttempt from "@/app/models/LoginAttempt";

export const WINDOW_MS = 15 * 60 * 1000;

export type LimitKey = { id: string; max: number };

/** Minutes left on a lock-out, or 0 when trying is allowed. */
export async function lockedFor(keys: LimitKey[]) {
  const docs = await LoginAttempt.find({ _id: { $in: keys.map((k) => k.id) } }).lean<{ _id: string; count: number; expiresAt: Date }[]>();
  const hit = docs.find((d) => d.count >= (keys.find((k) => k.id === d._id)?.max ?? Infinity) && d.expiresAt > new Date());
  return hit ? Math.max(1, Math.ceil((hit.expiresAt.getTime() - Date.now()) / 60_000)) : 0;
}

export async function recordFailure(ids: string[]) {
  const expiresAt = new Date(Date.now() + WINDOW_MS);
  await Promise.all(ids.map((id) => LoginAttempt.updateOne({ _id: id }, { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true })));
}

export async function clearFailures(id: string) {
  await LoginAttempt.deleteOne({ _id: id });
}

export function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}
