import { describe, expect, it } from "vitest";
import { codeProblem, normalizeCode, suggestCode } from "@/app/lib/serviceCode";

describe("service codes", () => {
  it("suggests initials, like CCL", () => {
    expect(suggestCode("Chain Clean & Lube", [])).toBe("CCL");
    expect(suggestCode("Foam Wash", [])).toBe("FW");
    expect(suggestCode("Self Wash By Garaj", [])).toBe("SWBG");
  });
  it("avoids codes already in use", () => {
    expect(suggestCode("Ceramic Coating", ["CC"])).toBe("CER");
    expect(suggestCode("Polish", [])).toBe("POL"); // one word: initials would be just "P"
    expect(suggestCode("Polish", ["POL"])).toBe("POLIS");
    expect(suggestCode("Polish", ["POL", "POLIS"])).toBe("POL2");
  });
  it("normalizes what's typed", () => {
    expect(normalizeCode(" c-cl ")).toBe("CCL");
    expect(normalizeCode(undefined)).toBe("");
  });
  it("requires a short, unique code", () => {
    expect(codeProblem("", [])).toMatch(/short code/);
    expect(codeProblem("ABCDEF", [])).toMatch(/5 letters/);
    expect(codeProblem("CCL", ["FW", "CCL"])).toBe("CCL is already used by another service");
    expect(codeProblem("CCL", ["FW"])).toBeNull();
  });
});
