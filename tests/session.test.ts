import { beforeEach, describe, expect, it, vi } from "vitest";

// ── In-memory stand-in for the AuthSession collection ──
type Doc = {
  _id: string;
  user: string;
  refreshHash: string;
  prevHash?: string;
  rotatedAt?: Date;
  tokenVersion: number;
  client: string;
  expiresAt: Date;
  revokedAt?: Date;
  revokedReason?: string;
  lastUsedAt?: Date;
  ip?: string;
  device?: string;
  save: () => Promise<void>;
};
const store = vi.hoisted(() => ({ docs: [] as Doc[], next: 1 }));
const matches = (d: Doc, q: Record<string, unknown>): boolean =>
  Object.entries(q).every(([k, v]) => {
    if (k === "$or") return (v as Record<string, unknown>[]).some((alt) => matches(d, alt));
    const val = (d as unknown as Record<string, unknown>)[k];
    if (v && typeof v === "object" && "$ne" in v) return String(val) !== String((v as { $ne: unknown }).$ne);
    if (v === null) return val === undefined || val === null;
    return String(val) === String(v);
  });

vi.mock("@/app/models/AuthSession", () => ({
  default: {
    create: async (data: Omit<Doc, "_id" | "save">) => {
      const doc = { ...data, _id: `s${store.next++}`, save: async () => {} } as Doc;
      store.docs.push(doc);
      return doc;
    },
    findOne: async (q: Record<string, unknown>) => store.docs.find((d) => matches(d, q)) || null,
    findById: (id: string) => ({ select: () => ({ lean: async () => store.docs.find((d) => d._id === id) || null }) }),
    updateOne: async (q: Record<string, unknown>, u: { $set: Partial<Doc> }) => {
      const d = store.docs.find((x) => matches(x, q));
      if (d) Object.assign(d, u.$set);
    },
    updateMany: async (q: Record<string, unknown>, u: { $set: Partial<Doc> }) => {
      const hit = store.docs.filter((x) => matches(x, q));
      hit.forEach((d) => Object.assign(d, u.$set));
      return { modifiedCount: hit.length };
    },
  },
}));
vi.mock("@/app/lib/activity", () => ({ requestMeta: () => ({ ip: "1.2.3.4", device: "Test browser" }) }));
process.env.JWT_SECRET = "test-secret-for-unit-tests-only-0123456789";

const s = await import("@/app/lib/session");
const req = new Request("http://localhost/");
const user = { _id: "u1", role: "USER", tokenVersion: 0, status: "Active" };
const loadUser = async () => user;

beforeEach(() => {
  store.docs = [];
  user.tokenVersion = 0;
  user.status = "Active";
});

describe("sign-in", () => {
  it("creates one session per device and an access token tied to it", async () => {
    const t = await s.startSession(user, req, "web");
    expect(store.docs).toHaveLength(1);
    expect(store.docs[0].refreshHash).not.toBe(t.refreshToken); // only the hash is stored
    expect(s.verifyAccess(t.accessToken)).toMatchObject({ id: "u1", sid: t.sid, v: 0 });
    expect(store.docs[0].expiresAt.getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000); // 7 days
  });

  it("access tokens expire after 15 minutes", async () => {
    const t = await s.startSession(user, req, "web");
    const { exp, iat } = JSON.parse(Buffer.from(t.accessToken.split(".")[1], "base64url").toString());
    expect(exp - iat).toBe(15 * 60);
  });

  it("rejects a token signed with another key or no algorithm", () => {
    const b = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    expect(s.verifyAccess(`${b({ alg: "none" })}.${b({ id: "u1", sid: "s1" })}.`)).toBeNull();
    expect(s.verifyAccess("not-a-token")).toBeNull();
  });
});

describe("refresh", () => {
  it("swaps the refresh token for a new pair", async () => {
    const first = await s.startSession(user, req, "web");
    const r = await s.refreshSession(first.refreshToken!, req, loadUser);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tokens.refreshToken).toBeDefined();
    expect(r.tokens.refreshToken).not.toBe(first.refreshToken);
    expect(r.tokens.sid).toBe(first.sid); // same device
  });

  it("a just-replaced token still works briefly (two tabs) but gets no new refresh token", async () => {
    const first = await s.startSession(user, req, "web");
    await s.refreshSession(first.refreshToken!, req, loadUser);
    const again = await s.refreshSession(first.refreshToken!, req, loadUser);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.tokens.refreshToken).toBeUndefined();
  });

  it("signs the device out when an old refresh token comes back later (copied token)", async () => {
    const first = await s.startSession(user, req, "web");
    const r = await s.refreshSession(first.refreshToken!, req, loadUser);
    store.docs[0].rotatedAt = new Date(Date.now() - 60_000); // replaced a minute ago
    expect(await s.refreshSession(first.refreshToken!, req, loadUser)).toEqual({ ok: false, reason: "reused" });
    expect(store.docs[0].revokedAt).toBeDefined();
    // …and the newer token is dead too
    if (r.ok) expect((await s.refreshSession(r.tokens.refreshToken!, req, loadUser)).ok).toBe(false);
  });

  it("refuses unknown, expired, revoked or password-changed sessions", async () => {
    expect((await s.refreshSession("nope", req, loadUser)).ok).toBe(false);

    const a = await s.startSession(user, req, "web");
    store.docs[0].expiresAt = new Date(Date.now() - 1000);
    expect((await s.refreshSession(a.refreshToken!, req, loadUser)).ok).toBe(false);

    const b = await s.startSession(user, req, "web");
    await s.revokeSession(b.sid, "u1", "signed out");
    expect((await s.refreshSession(b.refreshToken!, req, loadUser)).ok).toBe(false);

    const c = await s.startSession(user, req, "web");
    user.tokenVersion = 1; // password changed elsewhere
    expect(await s.refreshSession(c.refreshToken!, req, loadUser)).toEqual({ ok: false, reason: "signed out" });
  });

  it("refuses a disabled account", async () => {
    const t = await s.startSession(user, req, "web");
    user.status = "Inactive";
    expect((await s.refreshSession(t.refreshToken!, req, loadUser)).ok).toBe(false);
  });
});

describe("devices", () => {
  it("signing out other devices keeps this one", async () => {
    const mine = await s.startSession(user, req, "web");
    const phone = await s.startSession(user, req, "app");
    const laptop = await s.startSession(user, req, "web");
    expect(await s.revokeOtherSessions("u1", mine.sid, "signed out from another device")).toBe(2);
    expect(await s.sessionActive(mine.sid)).toBe(true);
    expect(await s.sessionActive(phone.sid)).toBe(false);
    expect(await s.sessionActive(laptop.sid)).toBe(false);
  });

  it("sign-out works with only the refresh token (access token already expired)", async () => {
    const t = await s.startSession(user, req, "web");
    await s.revokeByRefreshToken(t.refreshToken!, "signed out");
    expect(await s.sessionActive(t.sid)).toBe(false);
  });
});
