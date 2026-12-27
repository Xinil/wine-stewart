import type { WineColor, WineListItem } from "@wine-stewart/shared";

export type StatusFilter = "in_stock" | "consumed" | "ordered" | "all";
export type SortKey = "name" | "vintage" | "qty" | "avgPrice" | "rating";
export type SortDirection = "asc" | "desc";

export const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "in_stock", label: "In Stock" },
  { value: "consumed", label: "Consumed" },
  { value: "ordered", label: "Ordered" },
  { value: "all", label: "All" },
];

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "name", label: "Producer / Name" },
  { value: "vintage", label: "Vintage" },
  { value: "qty", label: "Qty" },
  { value: "avgPrice", label: "Cost" },
  { value: "rating", label: "Rating" },
];

export const COLOR_OPTIONS: { value: WineColor; label: string }[] = [
  { value: "red", label: "Red" },
  { value: "white", label: "White" },
  { value: "rose", label: "Rosé" },
  { value: "sparkling", label: "Sparkling" },
  { value: "dessert_fortified", label: "Dessert" },
  { value: "orange", label: "Orange" },
];

/** Bottles that matter for the active status segment (drives the Qty column and sort). */
export function quantityFor(wine: WineListItem, status: StatusFilter): number {
  if (status === "consumed") return wine.consumedCount;
  if (status === "ordered") return wine.orderedCount;
  if (status === "all") return wine.inStockCount + wine.orderedCount + wine.consumedCount;
  return wine.inStockCount;
}

export function matchesStatus(wine: WineListItem, status: StatusFilter): boolean {
  if (status === "all") return true;
  if (status === "ordered") return wine.orderedCount > 0;
  if (status === "consumed") return wine.consumedCount > 0;
  return wine.inStockCount > 0;
}

const compact = (value: string) => value.toLowerCase().replace(/\s+/g, "");

/**
 * Space-insensitive search: "H8" also finds "H 8", and "pinotnoir" finds "Pinot Noir".
 * Both sides are compared twice — verbatim and with whitespace removed — so normal word searches
 * keep working while slot codes can be typed without the spaces.
 */
export function matchesSearch(wine: WineListItem, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;

  const fields = [
    wine.producer,
    wine.name,
    wine.varietal,
    wine.region ?? "",
    wine.country ?? "",
    wine.appellation ?? "",
    ...wine.slotBadges,
  ];
  const compactQuery = compact(query);
  return fields.some((field) => {
    const lower = field.toLowerCase();
    return lower.includes(query) || (compactQuery.length > 0 && compact(lower).includes(compactQuery));
  });
}

/**
 * A wine with no drinking window counts as ready: nothing on record says it is
 * too young or past its peak.
 */
export function isReadyToDrink(wine: WineListItem, currentYear: number): boolean {
  const today = new Date().toISOString().slice(0, 10);
  const started = wine.drinkFrom === null || wine.drinkFrom.slice(0, 10) <= today;
  const notOver = wine.drinkBy === null || wine.drinkBy.slice(0, 10) >= today;
  return started && notOver;
}

export interface WineFilterState {
  query: string;
  status: StatusFilter;
  colors: WineColor[];
  /** Slot codes belonging to the selected storage unit, or null when no unit filter is active. */
  unitSlotCodes: string[] | null;
  readyOnly: boolean;
  currentYear: number;
}

export function filterWines(wines: WineListItem[], filter: WineFilterState): WineListItem[] {
  const unitCodes = filter.unitSlotCodes
    ? new Set(filter.unitSlotCodes.map((code) => code.toLowerCase()))
    : null;
  const colors = new Set<WineColor>(filter.colors);

  return wines.filter((wine) => {
    if (!matchesStatus(wine, filter.status)) return false;
    if (!matchesSearch(wine, filter.query)) return false;
    if (colors.size > 0 && !colors.has(wine.color)) return false;
    if (filter.readyOnly && !isReadyToDrink(wine, filter.currentYear)) return false;
    if (unitCodes) {
      const inUnit = wine.slotBadges.some((code) => unitCodes.has(code.toLowerCase()));
      if (!inUnit) return false;
    }
    return true;
  });
}

function sortValue(wine: WineListItem, key: SortKey, status: StatusFilter): number | string | null {
  switch (key) {
    case "name":
      return `${wine.producer} ${wine.name}`.toLowerCase();
    case "vintage":
      return wine.vintage;
    case "qty":
      return quantityFor(wine, status);
    case "avgPrice":
      return wine.avgPrice;
    case "rating":
      return wine.sharedAvgRating;
    default:
      return null;
  }
}

/** Comparison with a stable Producer/Name fallback so equal values keep a predictable order. */
export function compareWines(
  left: WineListItem,
  right: WineListItem,
  key: SortKey,
  direction: SortDirection,
  status: StatusFilter
): number {
  const multiplier = direction === "asc" ? 1 : -1;
  const a = sortValue(left, key, status);
  const b = sortValue(right, key, status);
  const fallback = `${left.producer} ${left.name}`.localeCompare(`${right.producer} ${right.name}`);

  if (a === null && b === null) return fallback;
  if (a === null) return 1;
  if (b === null) return -1;

  if (typeof a === "string" || typeof b === "string") {
    const text = String(a).localeCompare(String(b));
    return text === 0 ? fallback : text * multiplier;
  }
  if (a === b) return fallback;
  return (a < b ? -1 : 1) * multiplier;
}

export function sortWines(
  wines: WineListItem[],
  key: SortKey,
  direction: SortDirection,
  status: StatusFilter
): WineListItem[] {
  return [...wines].sort((left, right) => compareWines(left, right, key, direction, status));
}

export function toggleDirection(direction: SortDirection): SortDirection {
  return direction === "asc" ? "desc" : "asc";
}

/**
 * Cheap fuzzy match for the Quick Add search: exact > prefix > substring > subsequence.
 * Subsequence matching only kicks in for queries of 3+ characters so short queries stay useful.
 */
export function fuzzyScore(text: string, rawQuery: string): number {
  const haystack = text.toLowerCase();
  const query = rawQuery.trim().toLowerCase();
  if (!query) return 1;
  if (haystack === query) return 100;
  if (haystack.startsWith(query)) return 80;
  if (haystack.includes(query)) return 60;
  if (query.length < 3) return 0;

  let cursor = 0;
  for (const character of haystack) {
    if (character === query[cursor]) cursor += 1;
    if (cursor === query.length) return 20;
  }
  return 0;
}

/** Newest bottles first — the "recently added" list used before the user types. */
export function recentWines(wines: WineListItem[], limit = 3): WineListItem[] {
  return [...wines]
    .sort((left, right) => right.lastAddedAt.localeCompare(left.lastAddedAt))
    .slice(0, limit);
}

export function searchWines(wines: WineListItem[], query: string, limit = 8): WineListItem[] {
  return wines
    .map((wine) => ({
      wine,
      score: Math.max(
        fuzzyScore(wine.producer, query),
        fuzzyScore(wine.name, query),
        fuzzyScore(`${wine.producer} ${wine.name}`, query),
        fuzzyScore(wine.varietal, query),
        fuzzyScore(wine.region ?? "", query)
      ),
    }))
    .filter((entry) => entry.score > 0)
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.wine.producer.localeCompare(right.wine.producer) ||
        left.wine.name.localeCompare(right.wine.name)
    )
    .slice(0, limit)
    .map((entry) => entry.wine);
}
