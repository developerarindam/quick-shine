import { beforeEach, describe, expect, it, vi } from "vitest";

// ── Fake database: a few saved bikes, and a Bike.find() that filters them like MongoDB ──
type SavedBike = { _id: string; bikeNumber: string; updatedAt: number };
const db = vi.hoisted(() => ({ bikes: [] as SavedBike[], lastFilter: null as unknown }));

vi.mock("@/app/lib/dbConnect", () => ({ default: vi.fn() }));
vi.mock("@/app/models/Bike", () => ({
  default: {
    find: (filter: { bikeNumber: RegExp }) => {
      db.lastFilter = filter;
      let rows = db.bikes.filter((b) => filter.bikeNumber.test(b.bikeNumber));
      const chain = {
        sort: () => {
          rows = [...rows].sort((a, b) => b.updatedAt - a.updatedAt);
          return chain;
        },
        limit: (n: number) => {
          rows = rows.slice(0, n);
          return chain;
        },
        lean: async () => rows,
      };
      return chain;
    },
  },
}));
// Sign-in is tested elsewhere — here every request comes from a signed-in Super Admin
vi.mock("@/app/lib/auth", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/app/lib/auth")>();
  const user = { id: "u1", name: "Test", email: "t@x.test", role: "ADMIN", perms: {} };
  return {
    ...real,
    withAuth: (_access: unknown, handler: (req: Request, ctx: unknown, u: typeof user) => Promise<Response>) => (req: Request, ctx: unknown) =>
      handler(req, ctx, user),
  };
});

const { GET } = await import("@/app/api/bikes/search/route");

async function search(vehicleNo?: string) {
  const url = new URL("http://localhost/api/bikes/search");
  if (vehicleNo !== undefined) url.searchParams.set("vehicleNo", vehicleNo);
  const res = await GET(new Request(url), {});
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  db.bikes = [
    { _id: "1", bikeNumber: "WB 02 AB 1234", updatedAt: 3 },
    { _id: "2", bikeNumber: "WB-02-AB-5678", updatedAt: 5 },
    { _id: "3", bikeNumber: "WB02CD4321", updatedAt: 1 },
  ];
  db.lastFilter = null;
});

describe("GET /api/bikes/search", () => {
  it("asks for a vehicle number when none is given", async () => {
    expect(await search()).toEqual({ status: 400, body: { success: false, message: "vehicleNo is required" } });
    expect((await search(" - ")).status).toBe(400);
    expect(db.lastFilter).toBeNull(); // never reached the database
  });

  it("finds bikes whose number contains what was typed, newest first", async () => {
    const { status, body } = await search("wb02ab");
    expect(status).toBe(200);
    expect(body.data.map((b: SavedBike) => b.bikeNumber)).toEqual(["WB-02-AB-5678", "WB 02 AB 1234"]);
  });

  it("finds one bike for its full number, typed any way", async () => {
    for (const typed of ["WB02AB1234", "wb 02 ab 1234", "WB-02-AB-1234"]) {
      const { body } = await search(typed);
      expect(body.data.map((b: SavedBike) => b._id)).toEqual(["1"]);
    }
  });

  it("returns an empty list for a new number (→ New customer)", async () => {
    const { status, body } = await search("WB99ZZ9999");
    expect(status).toBe(200);
    expect(body.data).toEqual([]);
  });

  it("returns at most 6 bikes", async () => {
    db.bikes = Array.from({ length: 20 }, (_, i) => ({ _id: String(i), bikeNumber: `OD 05 XY ${1000 + i}`, updatedAt: i }));
    const { body } = await search("OD05");
    expect(body.data).toHaveLength(6);
    expect(body.data[0].bikeNumber).toBe("OD 05 XY 1019"); // most recently updated
  });

  it("doesn't let regex characters change the search", async () => {
    // ".*" would match everything if it reached the database as a pattern
    const { body } = await search("(z+)+$.*");
    expect(body.data).toEqual([]); // searched for "Z" only — no saved number contains a Z
    expect(String((db.lastFilter as { bikeNumber: RegExp }).bikeNumber)).toBe("/Z/i");
  });
});
