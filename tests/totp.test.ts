import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, hashBackupCode, newBackupCodes, newTotpSecret, otpauthUrl, stepAt, totpCode, verifyTotp } from "@/app/lib/totp";

// RFC 6238 test secret ("12345678901234567890") and the published SHA-1 codes (last 6 digits)
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP codes match the standard (RFC 6238)", () => {
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ])("at %i s → %s", (seconds, code) => {
    expect(totpCode(RFC_SECRET, stepAt(seconds * 1000))).toBe(code);
  });
});

describe("base32", () => {
  it("round-trips", () => {
    const buf = Buffer.from("any bytes \u0000ÿ here");
    expect(base32Decode(base32Encode(buf))).toEqual(buf);
  });
  it("new secrets are 32 base32 characters (160 bits)", () => {
    expect(newTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });
});

describe("verifyTotp", () => {
  const secret = newTotpSecret();
  const now = Date.UTC(2026, 9, 26, 10, 0, 15);
  const step = stepAt(now);

  it("accepts the current code, with or without a space", () => {
    const code = totpCode(secret, step);
    expect(verifyTotp(secret, code, { now })).toBe(step);
    expect(verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, { now })).toBe(step);
  });

  it("the previous code stops working once its 30 seconds are over", () => {
    // `now` is 15 s into its window — well past the change-over
    expect(verifyTotp(secret, totpCode(secret, step - 1), { now })).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step + 1), { now })).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step - 3), { now })).toBeNull();
  });

  it("only right at the change-over, the neighbouring code still counts (5 s)", () => {
    const windowStart = step * 30_000;
    // 3 s after the change: the code that just ended is still accepted…
    expect(verifyTotp(secret, totpCode(secret, step - 1), { now: windowStart + 3_000 })).toBe(step - 1);
    // …6 s after, it isn't
    expect(verifyTotp(secret, totpCode(secret, step - 1), { now: windowStart + 6_000 })).toBeNull();
    // 3 s before the next change: a phone clock slightly ahead can already show the next code
    expect(verifyTotp(secret, totpCode(secret, step + 1), { now: windowStart + 27_000 })).toBe(step + 1);
    expect(verifyTotp(secret, totpCode(secret, step + 1), { now: windowStart + 20_000 })).toBeNull();
  });

  it("refuses a code that was already used", () => {
    const code = totpCode(secret, step);
    expect(verifyTotp(secret, code, { now, afterStep: step })).toBeNull();
  });

  it("refuses wrong or malformed codes", () => {
    const right = totpCode(secret, step);
    const wrong = String((Number(right) + 1) % 1_000_000).padStart(6, "0");
    expect(verifyTotp(secret, wrong, { now })).toBeNull();
    expect(verifyTotp(secret, "12345", { now })).toBeNull();
    expect(verifyTotp(secret, "abcdef", { now })).toBeNull();
    expect(verifyTotp(secret, "", { now })).toBeNull();
  });
});

describe("QR link", () => {
  it("is a standard otpauth link with the studio name and email", () => {
    const url = otpauthUrl("ABC234", "boss@quickshine.test");
    expect(url).toBe("otpauth://totp/Quick%20Shine%3Aboss%40quickshine.test?secret=ABC234&issuer=Quick+Shine&algorithm=SHA1&digits=6&period=30");
  });
});

describe("backup codes", () => {
  it("are ten distinct easy-to-read codes", () => {
    const codes = newBackupCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-hj-km-np-z2-9]{4}-[a-hj-km-np-z2-9]{4}$/);
  });
  it("match however they're typed", () => {
    expect(hashBackupCode("K7M2-X9QP")).toBe(hashBackupCode("k7m2x9qp"));
    expect(hashBackupCode("k7m2 x9qp")).toBe(hashBackupCode("k7m2-x9qp"));
    expect(hashBackupCode("k7m2-x9qq")).not.toBe(hashBackupCode("k7m2-x9qp"));
  });
});
