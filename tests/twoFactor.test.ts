import { beforeEach, describe, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/app/models/Setting", () => ({
  getSetting: async (k: string) => settings.get(k) ?? null,
  setSetting: async (k: string, v: unknown) => void settings.set(k, v),
}));
process.env.JWT_SECRET = "test-secret-for-unit-tests-only-0123456789";

const tf = await import("@/app/lib/twoFactor");
const { totpCode, stepAt } = await import("@/app/lib/totp");

/** A stand-in for a User document: just the fields two-step sign-in touches. */
function fakeUser() {
  const doc = {
    email: "boss@quickshine.test",
    twoFactorEnabled: false,
    twoFactor: undefined as undefined | { secret?: string; pendingSecret?: string; backupCodes: string[]; lastStep?: number; enabledAt?: Date },
    saves: 0,
    set(path: string, value: unknown) {
      if (path === "twoFactor") doc.twoFactor = value as typeof doc.twoFactor;
      else if (path === "twoFactorEnabled") doc.twoFactorEnabled = value as boolean;
      else {
        doc.twoFactor ||= { backupCodes: [] };
        (doc.twoFactor as Record<string, unknown>)[path.replace("twoFactor.", "")] = value;
      }
    },
    async save() {
      doc.saves++;
    },
  };
  return doc;
}

const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const codeNow = (offset = 0) => totpCode(SECRET, stepAt() + offset);

beforeEach(() => settings.clear());

describe("required roles", () => {
  it("is nobody by default, and only keeps real roles", async () => {
    expect(await tf.requiredRoles()).toEqual([]);
    expect(await tf.setRequiredRoles(["MANAGER", "ADMIN", "HACKER"])).toEqual(["ADMIN", "MANAGER"]);
    expect(await tf.requiredRoles()).toEqual(["ADMIN", "MANAGER"]);
    expect(await tf.setRequiredRoles("ADMIN")).toEqual([]);
  });
});

describe("sign-in challenge", () => {
  it("round-trips and can't be swapped for an access token", async () => {
    const t = tf.signChallenge({ id: "u1", v: 2, client: "app", mode: "setup" });
    expect(tf.verifyChallenge(t)).toEqual({ id: "u1", v: 2, client: "app", mode: "setup" });
    const { signAccess } = await import("@/app/lib/session");
    expect(tf.verifyChallenge(signAccess({ _id: "u1", role: "ADMIN" }, "s1"))).toBeNull();
    expect(tf.verifyChallenge("garbage")).toBeNull();
    expect(tf.verifyChallenge(undefined)).toBeNull();
  });

  it("lasts 5 minutes", () => {
    const t = tf.signChallenge({ id: "u1", v: 0, client: "web", mode: "verify" });
    const { exp, iat } = JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString());
    expect(exp - iat).toBe(300);
  });
});

describe("setup", () => {
  it("shows a QR code and only turns on after a correct first code", async () => {
    const user = fakeUser();
    const shown = await tf.beginSetup(user, SECRET);
    expect(shown.qr).toMatch(/^data:image\/png;base64,/);
    expect(shown.url).toContain("secret=" + SECRET);
    expect(user.twoFactorEnabled).toBe(false);

    expect(await tf.finishSetup(user, "000000")).toBeNull();
    expect(user.twoFactorEnabled).toBe(false);

    const codes = await tf.finishSetup(user, codeNow());
    expect(codes).toHaveLength(10);
    expect(user.twoFactorEnabled).toBe(true);
    expect(user.twoFactor?.secret).toBe(SECRET);
    expect(user.twoFactor?.pendingSecret).toBeUndefined();
    expect(user.twoFactor?.backupCodes).not.toContain(codes![0]); // stored hashed
  });
});

describe("checking codes at sign-in", () => {
  async function enabledUser() {
    const user = fakeUser();
    await tf.beginSetup(user, SECRET);
    const codes = (await tf.finishSetup(user, codeNow()))!;
    // as if it was set up a while ago, so the current code hasn't been used yet
    user.twoFactor!.lastStep = stepAt() - 10;
    return { user, codes };
  }

  it("accepts the app code once — the same code can't be replayed", async () => {
    const { user } = await enabledUser();
    expect(await tf.checkCode(user, codeNow())).toBe("app");
    expect(await tf.checkCode(user, codeNow())).toBeNull();
  });

  it("refuses a wrong code", async () => {
    const { user } = await enabledUser();
    expect(await tf.checkCode(user, "123456")).toBeNull();
  });

  it("accepts each backup code once, however it's typed", async () => {
    const { user, codes } = await enabledUser();
    expect(await tf.checkCode(user, codes[0].toUpperCase())).toBe("backup");
    expect(user.twoFactor?.backupCodes).toHaveLength(9);
    expect(await tf.checkCode(user, codes[0])).toBeNull();
    expect(await tf.checkCode(user, codes[1].replace("-", " "))).toBe("backup");
  });

  it("new backup codes replace the old ones", async () => {
    const { user, codes } = await enabledUser();
    const fresh = await tf.replaceBackupCodes(user);
    expect(await tf.checkCode(user, codes[2])).toBeNull();
    expect(await tf.checkCode(user, fresh[0])).toBe("backup");
  });

  it("nothing passes once it's turned off (reset)", async () => {
    const { user, codes } = await enabledUser();
    await tf.turnOff(user);
    expect(user.twoFactorEnabled).toBe(false);
    expect(await tf.checkCode(user, codeNow())).toBeNull();
    expect(await tf.checkCode(user, codes[3])).toBeNull();
  });
});
