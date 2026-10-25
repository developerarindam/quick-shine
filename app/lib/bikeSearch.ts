// Bike-number search helpers (shared by /api/bikes/search and its tests). No server imports.

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What the user typed → letters and digits only, upper-case: "wb 02-ab" → "WB02AB". */
export function vehicleSearchKey(raw?: string | null) {
  return (raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Matches saved numbers that contain the key, ignoring spaces and dashes: "WB02AB" ~ "WB 02 AB 1234". */
export function vehicleNumberPattern(key: string) {
  return new RegExp(key.split("").map(escapeRegex).join("[\\s-]*"), "i");
}
