import { describe, expect, it } from "vitest";
import { findHeaderRow, parseServices } from "@/app/lib/sheet";

describe("services cell", () => {
  it("reads codes", () => {
    expect(parseServices("FW+CCL")).toEqual({ codes: ["FW", "CCL"], count: 1 });
    expect(parseServices("FW")).toEqual({ codes: ["FW"], count: 1 });
  });
  it("reads several vehicles: FWX4, FW x 4, FW×4", () => {
    expect(parseServices("FWX4")).toEqual({ codes: ["FW"], count: 4 });
    expect(parseServices("FW x 4")).toEqual({ codes: ["FW"], count: 4 });
    expect(parseServices("FW+CCL×2")).toEqual({ codes: ["FW", "CCL"], count: 2 });
  });
  it("doesn't mistake a code ending in X for a count", () => {
    expect(parseServices("WAX")).toEqual({ codes: ["WAX"], count: 1 });
  });
});

describe("header row", () => {
  it("finds a header with no Date column (one-day sheets)", () => {
    expect(findHeaderRow([["Quick Shine — 2 Dec"], ["Vehicle No", "Services", "Cash", "Online"], ["WB24AB1234", "FW", 120, 0]])).toBe(1);
  });
  it("still finds a dated header", () => {
    expect(findHeaderRow([["Date", "Vehicle No", "Services"], ["17-Sep-26", "WB1", "FW"]])).toBe(0);
  });
});
