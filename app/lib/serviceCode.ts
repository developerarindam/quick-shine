// Service short codes — "Chain Clean & Lube" → CCL. Every service has one, and no two share it.
// Shared by the services API (rules) and the service form (suggestions, instant checks).

export const CODE_MAX = 5;

/** Letters and digits only, upper-case: " ccl " → "CCL". */
export function normalizeCode(code: unknown) {
  return String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Problem with a code, or null when it's fine. `taken` = codes other services already use. */
export function codeProblem(code: string, taken: Iterable<string>) {
  if (!code) return "Give the service a short code, like CCL";
  if (code.length > CODE_MAX) return `Keep the code to ${CODE_MAX} letters or numbers`;
  if (new Set(taken).has(code)) return `${code} is already used by another service`;
  return null;
}

/**
 * A free code for a name: its initials (Chain Clean & Lube → CCL); if those are too short
 * or taken, the first letters of the name (Polish → POL), then a number (POL2).
 */
export function suggestCode(name: string, taken: Iterable<string>) {
  const used = new Set(taken);
  const words = name.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const initials = words.map((w) => w[0]).join("").slice(0, CODE_MAX);
  const letters = words.join("").slice(0, 3);
  for (const c of [initials.length >= 2 ? initials : "", letters, (words[0] || "").slice(0, CODE_MAX)]) {
    if (c && !used.has(c)) return c;
  }
  const base = (letters || "S").slice(0, CODE_MAX - 1);
  for (let n = 2; n < 100; n++) if (!used.has(`${base}${n}`)) return `${base}${n}`;
  return "";
}
