// Authenticator-app codes (TOTP, RFC 6238 — what Google / Microsoft Authenticator use):
// a shared secret + the current 30-second window → a 6-digit code. Node crypto only.
import crypto from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; // base32, as authenticator apps expect
export const STEP_SECONDS = 30;
const DIGITS = 6;

export function base32Encode(buf: Buffer) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string) {
  const clean = text.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new random secret (160 bits), base32. */
export function newTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

/** The time window a moment falls in. */
export function stepAt(ms = Date.now()) {
  return Math.floor(ms / 1000 / STEP_SECONDS);
}

/** The 6-digit code for one time window. */
export function totpCode(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const num = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(num).padStart(DIGITS, "0");
}

// A code is valid for its own 30 seconds. Only right at a change-over do the neighbouring codes
// count too, for this long — a code typed as it changed, or a phone clock a few seconds off.
export const GRACE_MS = 5_000;

/**
 * Checks a typed code. Returns the matching window (so it can't be used twice), or null.
 * `afterStep`: windows up to and including this one were already used.
 */
export function verifyTotp(secret: string, code: string, opts: { now?: number; afterStep?: number } = {}) {
  const typed = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(typed)) return null;
  const ms = opts.now ?? Date.now();
  const now = stepAt(ms);
  const intoWindow = ms - now * STEP_SECONDS * 1000;
  const steps = [now];
  if (intoWindow < GRACE_MS) steps.push(now - 1); // the code that just ended
  if (STEP_SECONDS * 1000 - intoWindow <= GRACE_MS) steps.push(now + 1); // phone clock slightly ahead
  for (const step of steps) {
    if (opts.afterStep !== undefined && step <= opts.afterStep) continue;
    const expected = totpCode(secret, step);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(typed))) return step;
  }
  return null;
}

/** otpauth:// link the authenticator app reads from the QR code. */
export function otpauthUrl(secret: string, account: string, issuer = "Quick Shine") {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: "SHA1", digits: String(DIGITS), period: String(STEP_SECONDS) });
  return `otpauth://totp/${label}?${params}`;
}

/* ───────────── Backup codes ───────────── */

const CODE_CHARS = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i look-alikes

/** Ten one-time codes like "k7m2-x9qp", for when the phone is lost. */
export function newBackupCodes(count = 10) {
  return Array.from({ length: count }, () => {
    const pick = () => Array.from(crypto.randomBytes(4), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
    return `${pick()}-${pick()}`;
  });
}

/** Stored form of a backup code (only the hash is kept). Typing is forgiving about case and dashes. */
export function hashBackupCode(code: string) {
  const clean = code.toLowerCase().replace(/[^a-z0-9]/g, "");
  return crypto.createHash("sha256").update(clean).digest("hex");
}
