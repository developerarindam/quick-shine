// Server side: access + refresh tokens and the signed-in devices behind them.
//
//  • access token  — JWT, 15 minutes, sent on every request (cookie "token" or Bearer header)
//  • refresh token — random, 7 days from sign-in, swapped for a new one on every refresh
//                    (cookie "rt", or kept by the mobile app); only its hash is stored
//
// Each sign-in is one AuthSession (a device). Signing a device out revokes its session, so
// both its tokens stop working.
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import type { NextResponse } from "next/server";
import AuthSession from "@/app/models/AuthSession";
import { requestMeta } from "@/app/lib/activity";

const JWT_SECRET = process.env.JWT_SECRET as string;
export const JWT_ALGORITHM = "HS256" as const;
export const ACCESS_MINUTES = 15;
export const SESSION_DAYS = 7;
// a refresh token that was just replaced is still accepted this long (two tabs refreshing at once)
const ROTATE_GRACE_MS = 30_000;

export const ACCESS_COOKIE = "token";
export const REFRESH_COOKIE = "rt";

const hash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
const newRefreshToken = () => crypto.randomBytes(32).toString("base64url");

type TokenUser = { _id: unknown; role: string; tokenVersion?: number };

export function signAccess(user: TokenUser, sid: string) {
  return jwt.sign({ id: String(user._id), role: user.role, v: user.tokenVersion || 0, sid }, JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    expiresIn: `${ACCESS_MINUTES}m`,
  });
}

export function verifyAccess(token: string): { id?: string; v?: number; sid?: string } | null {
  try {
    return jwt.verify(token, JWT_SECRET, { algorithms: [JWT_ALGORITHM] }) as { id?: string; v?: number; sid?: string };
  } catch {
    return null;
  }
}

export type Tokens = { accessToken: string; refreshToken?: string; sid: string };

/** Signs a device in: a new session plus its first access + refresh tokens. */
export async function startSession(user: TokenUser, req: Request, client: "web" | "app"): Promise<Tokens> {
  const refreshToken = newRefreshToken();
  const { ip, device } = requestMeta(req);
  const session = await AuthSession.create({
    user: user._id,
    refreshHash: hash(refreshToken),
    tokenVersion: user.tokenVersion || 0,
    client,
    ip,
    device,
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000),
  });
  const sid = String(session._id);
  return { accessToken: signAccess(user, sid), refreshToken, sid };
}

export type RefreshResult = { ok: true; tokens: Tokens; userId: string } | { ok: false; reason: string };

/**
 * Swaps a refresh token for a new access token (and a new refresh token).
 * `loadUser` returns the account if it may still sign in.
 */
export async function refreshSession(
  refreshToken: string,
  req: Request,
  loadUser: (id: string) => Promise<(TokenUser & { status?: string }) | null>
): Promise<RefreshResult> {
  const h = hash(refreshToken);
  const now = new Date();
  const session = await AuthSession.findOne({ $or: [{ refreshHash: h }, { prevHash: h }] });
  if (!session || session.revokedAt || session.expiresAt <= now) return { ok: false, reason: "expired" };

  const usingOld = session.prevHash === h && session.refreshHash !== h;
  if (usingOld && (!session.rotatedAt || now.getTime() - session.rotatedAt.getTime() > ROTATE_GRACE_MS)) {
    // an old refresh token came back long after it was replaced → it was copied; stop this device
    session.revokedAt = now;
    session.revokedReason = "refresh token reused";
    await session.save();
    return { ok: false, reason: "reused" };
  }

  const user = await loadUser(String(session.user));
  if (!user || user.status !== "Active" || (user.tokenVersion || 0) !== (session.tokenVersion || 0)) {
    session.revokedAt = now;
    session.revokedReason = !user || user.status !== "Active" ? "account disabled" : "password or role changed";
    await session.save();
    return { ok: false, reason: "signed out" };
  }

  const sid = String(session._id);
  const { ip, device } = requestMeta(req);
  session.lastUsedAt = now;
  if (ip) session.ip = ip;
  if (device) session.device = device;

  if (usingOld) {
    // the other tab already rotated it — just hand out an access token
    await session.save();
    return { ok: true, tokens: { accessToken: signAccess(user, sid), sid }, userId: String(session.user) };
  }

  const next = newRefreshToken();
  session.prevHash = h;
  session.refreshHash = hash(next);
  session.rotatedAt = now;
  await session.save();
  return { ok: true, tokens: { accessToken: signAccess(user, sid), refreshToken: next, sid }, userId: String(session.user) };
}

export async function revokeSession(sid: string, userId: string, reason: string) {
  await AuthSession.updateOne({ _id: sid, user: userId, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: reason } });
}

export async function revokeOtherSessions(userId: string, keepSid: string | undefined, reason: string) {
  const res = await AuthSession.updateMany(
    { user: userId, revokedAt: null, ...(keepSid ? { _id: { $ne: keepSid } } : {}) },
    { $set: { revokedAt: new Date(), revokedReason: reason } }
  );
  return res.modifiedCount;
}

/** Whether a device's session still allows access (checked on every request, cached briefly). */
export async function sessionActive(sid: string) {
  const s = await AuthSession.findById(sid).select("revokedAt expiresAt").lean<{ revokedAt?: Date; expiresAt: Date }>();
  return !!s && !s.revokedAt && s.expiresAt > new Date();
}

const cookieBase = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  // lax so links opened from WhatsApp/SMS keep the session
  sameSite: "lax" as const,
  path: "/",
};

export function setAuthCookies(res: NextResponse, tokens: Pick<Tokens, "accessToken" | "refreshToken">) {
  res.cookies.set(ACCESS_COOKIE, tokens.accessToken, { ...cookieBase, maxAge: ACCESS_MINUTES * 60 });
  if (tokens.refreshToken) res.cookies.set(REFRESH_COOKIE, tokens.refreshToken, { ...cookieBase, maxAge: SESSION_DAYS * 86_400 });
  return res;
}

export function clearAuthCookies(res: NextResponse) {
  res.cookies.set(ACCESS_COOKIE, "", { ...cookieBase, expires: new Date(0) });
  res.cookies.set(REFRESH_COOKIE, "", { ...cookieBase, expires: new Date(0) });
  return res;
}

/** Signs out the device holding this refresh token (used by sign-out, even after the access token expired). */
export async function revokeByRefreshToken(refreshToken: string, reason: string) {
  const h = hash(refreshToken);
  await AuthSession.updateOne({ $or: [{ refreshHash: h }, { prevHash: h }], revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: reason } });
}
