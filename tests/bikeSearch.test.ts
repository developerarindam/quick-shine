import { describe, expect, it } from "vitest";
import { vehicleNumberPattern, vehicleSearchKey } from "@/app/lib/bikeSearch";

describe("vehicleSearchKey", () => {
  it("keeps only letters and digits, upper-case", () => {
    expect(vehicleSearchKey("wb 02-ab 1234")).toBe("WB02AB1234");
    expect(vehicleSearchKey("  WB02AB  ")).toBe("WB02AB");
  });

  it("is empty for missing or symbol-only input", () => {
    expect(vehicleSearchKey(null)).toBe("");
    expect(vehicleSearchKey(undefined)).toBe("");
    expect(vehicleSearchKey("  - . ( )  ")).toBe("");
  });

  it("drops regex characters, so they can't change the search", () => {
    expect(vehicleSearchKey("(a+)+$")).toBe("A");
    expect(vehicleSearchKey("WB.*02")).toBe("WB02");
  });
});

describe("vehicleNumberPattern", () => {
  const saved = ["WB 02 AB 1234", "WB-02-AB-5678", "WB02CD4321", "wb 02 ab 9999", "OD 05 XY 1000"];
  const search = (typed: string) => saved.filter((n) => vehicleNumberPattern(vehicleSearchKey(typed)).test(n));

  it("finds numbers saved with spaces, dashes or neither", () => {
    expect(search("WB02AB")).toEqual(["WB 02 AB 1234", "WB-02-AB-5678", "wb 02 ab 9999"]);
  });

  it("finds the full number however it is typed", () => {
    for (const typed of ["WB02AB1234", "wb 02 ab 1234", "WB-02-AB-1234"]) {
      expect(search(typed)).toEqual(["WB 02 AB 1234"]);
    }
  });

  it("matches anywhere in the number (e.g. the last digits)", () => {
    expect(search("1234")).toEqual(["WB 02 AB 1234"]);
    expect(search("AB56")).toEqual(["WB-02-AB-5678"]);
  });

  it("finds nothing for a number that isn't saved", () => {
    expect(search("WB99ZZ9999")).toEqual([]);
  });

  it("treats every typed character literally", () => {
    const p = vehicleNumberPattern("A.B");
    expect(p.test("A.B")).toBe(true);
    expect(p.test("AXB")).toBe(false);
  });
});
