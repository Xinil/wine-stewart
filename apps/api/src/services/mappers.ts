import type {
  BottleStatus,
  BottleSummary,
  PurchaseSummary,
  RemovalReason,
  ReviewSummary,
  WineColor,
  WineListItem,
} from "@wine-stewart/shared";

export function toMoney(value: string | number | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.round(parsed * 100) / 100;
}

export function toWineListItem(row: {
  id: string;
  producer: string;
  name: string;
  vintage: number | null;
  color: WineColor;
  varietal: string;
  country: string | null;
  region: string | null;
  appellation: string | null;
  drinkFrom: string | null;
  drinkBy: string | null;
  inStockCount: number | string;
  orderedCount: number | string;
  consumedCount: number | string;
  avgPrice: string | number | null;
  slotBadges: string[] | null;
  myRating: number | string | null;
  myReviewDate?: string | Date | null;
  sharedAvgRating: string | number | null;
  labelImagePath?: string | null;
  labelImageUpdatedAt?: Date | string | null;
}, lastAddedAt = "1970-01-01T00:00:00.000Z"): WineListItem {
  return {
    id: row.id,
    producer: row.producer,
    name: row.name,
    vintage: row.vintage,
    color: row.color,
    varietal: row.varietal,
    country: row.country,
    region: row.region,
    appellation: row.appellation,
    drinkFrom: row.drinkFrom,
    drinkBy: row.drinkBy,
    inStockCount: Number(row.inStockCount),
    orderedCount: Number(row.orderedCount),
    consumedCount: Number(row.consumedCount),
    avgPrice: toMoney(row.avgPrice),
    slotBadges: row.slotBadges ?? [],
    myRating: row.myRating === null ? null : Number(row.myRating),
    myReviewDate: row.myReviewDate ? new Date(row.myReviewDate).toISOString() : null,
    sharedAvgRating: toMoney(row.sharedAvgRating),
    lastAddedAt,
    hasLabelImage: Boolean(row.labelImagePath),
    labelImageUpdatedAt: row.labelImageUpdatedAt
      ? new Date(row.labelImageUpdatedAt).toISOString()
      : null,
  };
}

export function toPurchaseSummary(row: {
  id: string;
  purchaseDate: string;
  pricePerBottle: string;
  quantityBought: number;
  purchaseLocation: string | null;
  notes: string | null;
}): PurchaseSummary {
  return {
    id: row.id,
    purchaseDate: row.purchaseDate,
    pricePerBottle: Number(row.pricePerBottle),
    quantityBought: row.quantityBought,
    purchaseLocation: row.purchaseLocation,
    notes: row.notes,
  };
}

export function toBottleSummary(row: {
  id: string;
  wineId: string;
  status: BottleStatus;
  sizeMl: number;
  addedAt: Date;
  consumedAt: Date | null;
  removalReason: RemovalReason | null;
  occasionNote: string | null;
  slotDisplayCode: string | null;
  consumedByName?: string | null;
}): BottleSummary {
  return {
    id: row.id,
    wineId: row.wineId,
    status: row.status,
    sizeMl: row.sizeMl,
    slotDisplayCode: row.slotDisplayCode,
    addedAt: row.addedAt.toISOString(),
    consumedAt: row.consumedAt ? row.consumedAt.toISOString() : null,
    consumedByName: row.consumedByName ?? null,
    removalReason: row.removalReason,
    occasionNote: row.occasionNote,
  };
}

export function toReviewSummary(row: {
  id: string;
  wineId: string;
  bottleId: string | null;
  userId: string;
  displayName: string;
  rating: number;
  description: string;
  reviewDate: string;
  createdAt: Date;
}): ReviewSummary {
  return {
    id: row.id,
    wineId: row.wineId,
    bottleId: row.bottleId,
    userId: row.userId,
    displayName: row.displayName,
    rating: row.rating,
    description: row.description,
    reviewDate: row.reviewDate,
    createdAt: row.createdAt.toISOString(),
  };
}
