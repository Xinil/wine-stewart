import { eq } from "drizzle-orm";
import type { ClearInventoryDataResponse } from "@wine-stewart/shared";
import { db } from "../db/index.js";
import { bottles, purchases, reviews, storageSlots, storageUnits, wines } from "../db/schema.js";

/**
 * Wipes a cellar's contents while keeping the inventory itself and its memberships.
 * Order matters: children first, then wines, then the physical layout.
 */
export async function clearInventoryData(
  inventoryId: string
): Promise<ClearInventoryDataResponse> {
  return db.transaction(async (tx) => {
    const reviewRows = await tx
      .delete(reviews)
      .where(eq(reviews.inventoryId, inventoryId))
      .returning({ id: reviews.id });
    const bottleRows = await tx
      .delete(bottles)
      .where(eq(bottles.inventoryId, inventoryId))
      .returning({ id: bottles.id });
    const purchaseRows = await tx
      .delete(purchases)
      .where(eq(purchases.inventoryId, inventoryId))
      .returning({ id: purchases.id });
    const wineRows = await tx
      .delete(wines)
      .where(eq(wines.inventoryId, inventoryId))
      .returning({ id: wines.id });
    const slotRows = await tx
      .delete(storageSlots)
      .where(eq(storageSlots.inventoryId, inventoryId))
      .returning({ id: storageSlots.id });
    const unitRows = await tx
      .delete(storageUnits)
      .where(eq(storageUnits.inventoryId, inventoryId))
      .returning({ id: storageUnits.id });

    return {
      cleared: {
        wines: wineRows.length,
        bottles: bottleRows.length,
        purchases: purchaseRows.length,
        reviews: reviewRows.length,
        storageUnits: unitRows.length,
        storageSlots: slotRows.length,
      },
    };
  });
}
