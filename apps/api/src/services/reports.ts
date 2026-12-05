import { and, asc, desc, eq, sql } from "drizzle-orm";
import type {
  ActivityItem,
  InventorySummaryResponse,
  WineColor,
} from "@wine-stewart/shared";
import { db } from "../db/index.js";
import { bottles, purchases, reviews, storageSlots, storageUnits, users, wines } from "../db/schema.js";
import { listWines } from "./wines.js";

function csvValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

async function recentActivity(inventoryId: string, limit = 15): Promise<ActivityItem[]> {
  const addedRows = await db
    .select({
      at: bottles.addedAt,
      wineId: wines.id,
      producer: wines.producer,
      name: wines.name,
      vintage: wines.vintage,
      slotCode: storageSlots.displayCode,
    })
    .from(bottles)
    .innerJoin(wines, eq(wines.id, bottles.wineId))
    .leftJoin(storageSlots, eq(storageSlots.id, bottles.slotId))
    .where(eq(bottles.inventoryId, inventoryId))
    .orderBy(desc(bottles.addedAt))
    .limit(limit);

  const consumedRows = await db
    .select({
      at: bottles.consumedAt,
      wineId: wines.id,
      producer: wines.producer,
      name: wines.name,
      vintage: wines.vintage,
      userId: bottles.consumedByUserId,
      displayName: users.displayName,
      removalReason: bottles.removalReason,
    })
    .from(bottles)
    .innerJoin(wines, eq(wines.id, bottles.wineId))
    .leftJoin(users, eq(users.id, bottles.consumedByUserId))
    .where(and(eq(bottles.inventoryId, inventoryId), eq(bottles.status, "consumed")))
    .orderBy(desc(bottles.consumedAt))
    .limit(limit);

  const reviewRows = await db
    .select({
      at: reviews.createdAt,
      wineId: wines.id,
      producer: wines.producer,
      name: wines.name,
      vintage: wines.vintage,
      userId: reviews.userId,
      displayName: users.displayName,
      rating: reviews.rating,
    })
    .from(reviews)
    .innerJoin(wines, eq(wines.id, reviews.wineId))
    .innerJoin(users, eq(users.id, reviews.userId))
    .where(eq(reviews.inventoryId, inventoryId))
    .orderBy(desc(reviews.createdAt))
    .limit(limit);

  const items: ActivityItem[] = [
    ...addedRows.map((row) => ({
      type: "bottle_added" as const,
      at: row.at.toISOString(),
      wineId: row.wineId,
      producer: row.producer,
      name: row.name,
      vintage: row.vintage,
      userId: null,
      displayName: null,
      detail: row.slotCode ? `Placed in ${row.slotCode}` : "Unplaced",
    })),
    ...consumedRows.map((row) => ({
      type: "bottle_consumed" as const,
      at: (row.at ?? new Date()).toISOString(),
      wineId: row.wineId,
      producer: row.producer,
      name: row.name,
      vintage: row.vintage,
      userId: row.userId,
      displayName: row.displayName,
      detail: row.removalReason,
    })),
    ...reviewRows.map((row) => ({
      type: "review" as const,
      at: row.at.toISOString(),
      wineId: row.wineId,
      producer: row.producer,
      name: row.name,
      vintage: row.vintage,
      userId: row.userId,
      displayName: row.displayName,
      detail: `${row.rating}/10`,
    })),
  ];

  return items
    .sort((left, right) => (left.at < right.at ? 1 : left.at > right.at ? -1 : 0))
    .slice(0, limit);
}

export async function getInventorySummary(
  inventoryId: string,
  userId: string
): Promise<InventorySummaryResponse> {
  const currentYear = new Date().getFullYear();
  const wineList = await listWines(inventoryId, userId);

  let totalValuation = 0;
  let inStock = 0;
  let ordered = 0;
  let consumed = 0;
  const colorCounts = new Map<WineColor, number>();
  // `unknown` is kept in the response for compatibility; untimed wines now count as ready.
  const drinkingWindow = { ready: 0, tooYoung: 0, pastPeak: 0, unknown: 0, currentYear };

  for (const wine of wineList) {
    ordered += wine.orderedCount;
    consumed += wine.consumedCount;
    if (wine.inStockCount === 0) continue;

    inStock += wine.inStockCount;
    if (wine.avgPrice !== null) totalValuation += wine.avgPrice * wine.inStockCount;

    colorCounts.set(wine.color, (colorCounts.get(wine.color) ?? 0) + wine.inStockCount);

    // No drinking window on record means nothing rules it out, so it counts as ready.
    if (wine.drinkFrom !== null && wine.drinkFrom > currentYear) {
      drinkingWindow.tooYoung += wine.inStockCount;
    } else if (wine.drinkBy !== null && wine.drinkBy < currentYear) {
      drinkingWindow.pastPeak += wine.inStockCount;
    } else {
      drinkingWindow.ready += wine.inStockCount;
    }
  }

  const unitRows = await db
    .select({
      storageUnitId: storageUnits.id,
      unitName: storageUnits.name,
      count: sql<number>`count(*)::int`,
    })
    .from(bottles)
    .leftJoin(storageSlots, eq(storageSlots.id, bottles.slotId))
    .leftJoin(storageUnits, eq(storageUnits.id, storageSlots.storageUnitId))
    .where(and(eq(bottles.inventoryId, inventoryId), eq(bottles.status, "in_stock")))
    .groupBy(storageUnits.id, storageUnits.name);

  const byUnit = unitRows
    .map((row) => ({
      storageUnitId: row.storageUnitId,
      unitName: row.unitName ?? "Unplaced",
      count: Number(row.count),
    }))
    .sort((left, right) => right.count - left.count);

  return {
    valuation: {
      total: Math.round(totalValuation * 100) / 100,
      bottleCount: inStock,
    },
    counts: { inStock, ordered, consumed },
    byColor: [...colorCounts.entries()]
      .map(([color, count]) => ({ color, count }))
      .sort((left, right) => right.count - left.count),
    byUnit,
    drinkingWindow,
    recentActivity: await recentActivity(inventoryId),
  };
}

export async function exportBottlesCsv(inventoryId: string): Promise<string> {
  const rows = await db
    .select({
      bottleId: bottles.id,
      status: bottles.status,
      sizeMl: bottles.sizeMl,
      slotCode: storageSlots.displayCode,
      producer: wines.producer,
      wineName: wines.name,
      vintage: wines.vintage,
      color: wines.color,
      varietal: wines.varietal,
      country: wines.country,
      region: wines.region,
      appellation: wines.appellation,
      drinkFrom: wines.drinkFrom,
      drinkBy: wines.drinkBy,
      purchaseDate: purchases.purchaseDate,
      pricePerBottle: purchases.pricePerBottle,
      purchaseLocation: purchases.purchaseLocation,
      addedAt: bottles.addedAt,
      consumedAt: bottles.consumedAt,
      consumedBy: users.displayName,
      removalReason: bottles.removalReason,
      occasionNote: bottles.occasionNote,
    })
    .from(bottles)
    .innerJoin(wines, eq(wines.id, bottles.wineId))
    .leftJoin(storageSlots, eq(storageSlots.id, bottles.slotId))
    .leftJoin(purchases, eq(purchases.id, bottles.purchaseId))
    .leftJoin(users, eq(users.id, bottles.consumedByUserId))
    .where(eq(bottles.inventoryId, inventoryId))
    .orderBy(asc(wines.producer), asc(wines.name), asc(bottles.addedAt));

  const header = [
    "bottle_id",
    "status",
    "size_ml",
    "slot_code",
    "producer",
    "wine_name",
    "vintage",
    "color",
    "varietal",
    "country",
    "region",
    "appellation",
    "drink_from",
    "drink_by",
    "purchase_date",
    "price_per_bottle",
    "purchase_location",
    "added_at",
    "consumed_at",
    "consumed_by",
    "removal_reason",
    "occasion_note",
  ];

  const lines = [header.join(",")];

  for (const row of rows) {
    lines.push(
      [
        row.bottleId,
        row.status,
        row.sizeMl,
        row.slotCode,
        row.producer,
        row.wineName,
        row.vintage,
        row.color,
        row.varietal,
        row.country,
        row.region,
        row.appellation,
        row.drinkFrom,
        row.drinkBy,
        row.purchaseDate,
        row.pricePerBottle,
        row.purchaseLocation,
        row.addedAt.toISOString(),
        row.consumedAt ? row.consumedAt.toISOString() : null,
        row.consumedBy,
        row.removalReason,
        row.occasionNote,
      ]
        .map(csvValue)
        .join(",")
    );
  }

  return `${lines.join("\n")}\n`;
}
