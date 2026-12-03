// Turns what OCR read off a number plate into a proper Indian registration number.
// OCR mixes up look-alike characters (0/O, 8/B, 5/S …); a plate's layout says which kind
// belongs where — state (2 letters) · district (1–2 digits) · series (0–3 letters) · number
// (1–4 digits), or BH series: yy · BH · 4 digits · 1–2 letters — so each character is fixed
// for its position. Two-line bike plates are joined first.

const STATES = new Set([
  "AN", "AP", "AR", "AS", "BR", "CG", "CH", "DD", "DL", "DN", "GA", "GJ", "HP", "HR", "JH", "JK", "KA", "KL", "LA", "LD",
  "MH", "ML", "MN", "MP", "MZ", "NL", "OD", "OR", "PB", "PY", "RJ", "SK", "TN", "TR", "TS", "TG", "UK", "UA", "UP", "WB",
]);

const TO_LETTER: Record<string, string> = { "0": "O", "1": "I", "2": "Z", "4": "A", "5": "S", "6": "G", "7": "T", "8": "B" };
const TO_DIGIT: Record<string, string> = { O: "0", Q: "0", D: "0", U: "0", I: "1", L: "1", J: "1", Z: "2", S: "5", B: "8", G: "6", A: "4", T: "7" };

type Kind = "L" | "D";
/** One character as the kind the plate needs there; `cost` counts the fixes. */
function coerce(ch: string, kind: Kind): { ch: string; cost: number } | null {
  const isLetter = ch >= "A" && ch <= "Z";
  const isDigit = ch >= "0" && ch <= "9";
  if (kind === "L") return isLetter ? { ch, cost: 0 } : TO_LETTER[ch] ? { ch: TO_LETTER[ch], cost: 1 } : null;
  return isDigit ? { ch, cost: 0 } : TO_DIGIT[ch] ? { ch: TO_DIGIT[ch], cost: 1 } : null;
}

// layouts: [group sizes, group kinds]
const LAYOUTS: { sizes: number[]; kinds: Kind[]; bh?: boolean }[] = [];
for (const d of [2, 1]) for (const s of [2, 1, 3, 0]) for (const n of [4, 3, 2, 1]) LAYOUTS.push({ sizes: [2, d, s, n], kinds: ["L", "D", "L", "D"] });
for (const s of [2, 1]) LAYOUTS.push({ sizes: [2, 2, 4, s], kinds: ["D", "L", "D", "L"], bh: true });

export type PlateRead = { plate: string; compact: string; fixes: number };

/** Best Indian plate in an OCR reading, or null. */
export function readPlate(ocr: string): PlateRead | null {
  // join lines; keep letters and digits only
  const text = ocr.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (text.length < 4) return null;

  let best: (PlateRead & { score: number }) | null = null;
  for (const layout of LAYOUTS) {
    const len = layout.sizes.reduce((a, b) => a + b, 0);
    for (let start = 0; start + len <= text.length; start++) {
      const groups: string[] = [];
      let fixes = 0;
      let pos = start;
      let ok = true;
      layout.sizes.forEach((size, g) => {
        let out = "";
        for (let k = 0; k < size && ok; k++) {
          const c = coerce(text[pos + k], layout.kinds[g]);
          if (!c) ok = false;
          else {
            out += c.ch;
            fixes += c.cost;
          }
        }
        groups.push(out);
        pos += size;
      });
      if (!ok) continue;
      if (layout.bh && groups[1] !== "BH") continue;
      const stateOk = layout.bh || STATES.has(groups[0]);
      if (!stateOk) continue;
      // prefer: using all of the text (a dropped character costs more than a fixed one),
      // fewer fixes, the full 4-digit number, a 2-digit district
      const unused = text.length - len;
      const score = unused * 4 + fixes * 3 - (layout.sizes[3] === 4 || layout.bh ? 3 : 0) - (layout.sizes[1] === 2 ? 0.5 : 0);
      if (!best || score < best.score) {
        best = { plate: groups.filter(Boolean).join(" "), compact: groups.join(""), fixes, score };
      }
    }
  }
  if (!best) return null;
  return { plate: best.plate, compact: best.compact, fixes: best.fixes };
}
