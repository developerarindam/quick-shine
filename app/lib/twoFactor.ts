// Server side: two-step sign-in (authenticator app + backup codes).
import jwt from "jsonwebtoken";
import QRCode from "qrcode";
import { getSetting, setSetting } from "@/app/models/Setting";
import { JWT_ALGORITHM } from "@/app/lib/session";
import { hashBackupCode, newBackupCodes, otpauthUrl, verifyTotp } from "@/app/lib/totp";
import { ROLES, type Role } from "@/app/lib/roles";

const JWT_SECRET = process.env.JWT_SECRET as string;
const POLICY_KEY = "twoFactorRequired";
const CHALLENGE_MINUTES = 5;

/* ───────────── Who must use it (set by the Super Admin) ───────────── */

export async function requiredRoles(): Promise<Role[]> {
  const saved = await getSetting<Role[]>(POLICY_KEY);
  return (saved || []).filter((r) => ROLES.includes(r));
}

export async function setRequiredRoles(roles: unknown): Promise<Role[]> {
  const clean = Array.isArray(roles) ? ROLES.filter((r) => roles.includes(r)) : [];
  await setSetting(POLICY_KEY, clean);
  return clean;
}

/* ───────────── Sign-in challenge: password was right, the code is still to come ───────────── */

export type Challenge = { id: string; v: number; client: "web" | "app"; mode: "verify" | "setup" };

export function signChallenge(c: Challenge) {
  return jwt.sign({ ...c, purpose: "2fa" }, JWT_SECRET, { algorithm: JWT_ALGORITHM, expiresIn: `${CHALLENGE_MINUTES}m` });
}

export function verifyChallenge(token: unknown): Challenge | null {
  if (typeof token !== "string") return null;
  try {
    const d = jwt.verify(token, JWT_SECRET, { algorithms: [JWT_ALGORITHM] }) as Challenge & { purpose?: string };
    return d.purpose === "2fa" && d.id ? { id: d.id, v: d.v || 0, client: d.client === "app" ? "app" : "web", mode: d.mode === "setup" ? "setup" : "verify" } : null;
  } catch {
    return null;
  }
}

/* ───────────── Setting up / checking codes ───────────── */

type TwoFactorDoc = {
  email: string;
  twoFactorEnabled: boolean;
  twoFactor?: { secret?: string; pendingSecret?: string; backupCodes: string[]; lastStep?: number; enabledAt?: Date } | null;
  set: (path: string, value: unknown) => void;
  save: () => Promise<unknown>;
};

/** Starts (or restarts) setup: a new secret waiting for its first code. Returns what the user scans. */
export async function beginSetup(user: TwoFactorDoc, newSecret: string) {
  user.set("twoFactor.pendingSecret", newSecret);
  if (!user.twoFactor?.backupCodes) user.set("twoFactor.backupCodes", user.twoFactor?.backupCodes || []);
  await user.save();
  const url = otpauthUrl(newSecret, user.email);
  return { secret: newSecret, qr: await QRCode.toDataURL(url, { margin: 1, width: 240 }), url };
}

/** Confirms setup with the first code from the app. Returns the backup codes (shown once) or null. */
export async function finishSetup(user: TwoFactorDoc, code: string) {
  const pending = user.twoFactor?.pendingSecret;
  const step = pending ? verifyTotp(pending, code) : null;
  if (step === null || !pending) return null;
  const codes = newBackupCodes();
  user.set("twoFactor", { secret: pending, backupCodes: codes.map(hashBackupCode), lastStep: step, enabledAt: new Date() });
  user.set("twoFactorEnabled", true);
  await user.save();
  return codes;
}

/** Checks a code from the app, or a backup code (used up). */
export async function checkCode(user: TwoFactorDoc, code: string): Promise<"app" | "backup" | null> {
  const tf = user.twoFactor;
  if (!user.twoFactorEnabled || !tf?.secret) return null;
  const typed = String(code || "").trim();

  const step = verifyTotp(tf.secret, typed, { afterStep: tf.lastStep });
  if (step !== null) {
    user.set("twoFactor.lastStep", step);
    await user.save();
    return "app";
  }

  const h = hashBackupCode(typed);
  if (typed.replace(/[^a-z0-9]/gi, "").length === 8 && tf.backupCodes.includes(h)) {
    user.set("twoFactor.backupCodes", tf.backupCodes.filter((c) => c !== h));
    await user.save();
    return "backup";
  }
  return null;
}

/** New backup codes (the old ones stop working). */
export async function replaceBackupCodes(user: TwoFactorDoc) {
  const codes = newBackupCodes();
  user.set("twoFactor.backupCodes", codes.map(hashBackupCode));
  await user.save();
  return codes;
}

export function turnOff(user: TwoFactorDoc) {
  user.set("twoFactor", undefined);
  user.set("twoFactorEnabled", false);
  return user.save();
}
