export const normalizeVendorName = (name: string | null | undefined) =>
  (name || "").trim().replace(/\s+/g, " ").toLowerCase();

export type VendorHistoryRow = { vendor_name: string | null; category_id: string };

/** Vendor list plus past expense names, each once, A to Z. The vendor list's spelling wins. */
export function mergeVendorNames(vendorList: string[], history: VendorHistoryRow[]): string[] {
  const byKey = new Map<string, string>();
  for (const name of [...vendorList, ...history.map((r) => r.vendor_name || "")]) {
    const key = normalizeVendorName(name);
    if (key && !byKey.has(key)) byKey.set(key, name.trim());
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
}

/** Names containing the text: exact match first, then names that start with it, then the rest. */
export function filterVendorNames(names: string[], text: string): string[] {
  const q = normalizeVendorName(text);
  const rank = (name: string) => {
    const n = normalizeVendorName(name);
    return n === q ? 0 : n.startsWith(q) ? 1 : 2;
  };
  return names
    .filter((n) => normalizeVendorName(n).includes(q))
    .sort((a, b) => rank(a) - rank(b));
}

/** Category on this vendor's most recent expense. History must be newest first. */
export function lastCategoryFor(name: string, history: VendorHistoryRow[]): string {
  const key = normalizeVendorName(name);
  return history.find((r) => normalizeVendorName(r.vendor_name) === key)?.category_id || "";
}
