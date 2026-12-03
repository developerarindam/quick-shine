import { describe, expect, it } from "vitest";
import { readPlate } from "@/app/lib/plate";

const read = (s: string) => readPlate(s)?.plate ?? null;

describe("reading a number plate from OCR text", () => {
  it("reads a clean plate", () => {
    expect(read("WB 02 AB 1234")).toBe("WB 02 AB 1234");
    expect(read("WB24BM3168")).toBe("WB 24 BM 3168");
  });
  it("joins a two-line bike plate", () => {
    expect(read("WB 02 AB\n1234")).toBe("WB 02 AB 1234");
    expect(read("OD 05\nXY 1001")).toBe("OD 05 XY 1001");
  });
  it("fixes look-alike characters by position", () => {
    expect(read("W8 O2 A8 1Z34")).toBe("WB 02 AB 1234"); // 8→B, O→0, 8→B, Z→2
    expect(read("WB 24 BM 3I68")).toBe("WB 24 BM 3168"); // I→1
    expect(read("MH12 5Q 0O01")).toBe("MH 12 SQ 0001");
  });
  it("ignores extra text around the plate", () => {
    expect(read("IND\nWB 23 P 1205")).toBe("WB 23 P 1205");
    expect(read("~ WB-02-AB-1234 ;")).toBe("WB 02 AB 1234");
  });
  it("reads BH-series plates", () => {
    expect(read("22 BH 1234 AA")).toBe("22 BH 1234 AA");
  });
  it("gives up on text that isn't a plate", () => {
    expect(read("")).toBeNull();
    expect(read("HELLO")).toBeNull();
    expect(read("12345")).toBeNull();
  });
  it("reports how many characters it had to fix", () => {
    expect(readPlate("WB02AB1234")?.fixes).toBe(0);
    expect(readPlate("W802AB1234")?.fixes).toBe(1);
  });
});
