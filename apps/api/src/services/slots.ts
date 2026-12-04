import { and, eq, ne, sql } from "drizzle-orm";
import { bottles, storageSlots } from "../db/schema.js";
import type { DbTransaction } from "../db/index.js";
import { ApiError } from "../http/errors.js";

export type SlotRow = typeof storageSlots.$inferSelect;

/** SPEC.md section 4: slot lookups are case-insensitive ("k 3" finds "K 3"). */
export async function findSlotByDisplayCode(
  tx: DbTransaction,
  inventoryId: string,
  displayCode: string,
  options: { lock?: boolean } = {}
): Promise<SlotRow | null> {
  const query = tx
    .select()
    .from(storageSlots)
    .where(
      and(
        eq(storageSlots.inventoryId, inventoryId),
        sql`lower(${storageSlots.displayCode}) = lower(${displayCode.trim()})`
      )
    )
    .limit(1);

  const rows = options.lock ? await query.for("update") : await query;
  return rows[0] ?? null;
}

export async function requireSlotByDisplayCode(
  tx: DbTransaction,
  inventoryId: string,
  displayCode: string,
  options: { lock?: boolean } = {}
): Promise<SlotRow> {
  const slot = await findSlotByDisplayCode(tx, inventoryId, displayCode, options);
  if (!slot) {
    throw ApiError.notFound(
      `No slot with code "${displayCode}" in this inventory`,
      "SLOT_NOT_FOUND",
      { displayCode }
    );
  }
  return slot;
}

export async function countInStockInSlot(
  tx: DbTransaction,
  slotId: string,
  excludeBottleId?: string
): Promise<number> {
  const rows = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(bottles)
    .where(
      and(
        eq(bottles.slotId, slotId),
        eq(bottles.status, "in_stock"),
        excludeBottleId ? ne(bottles.id, excludeBottleId) : undefined
      )
    );
  return Number(rows[0]?.total ?? 0);
}

export function capacityError(
  slot: { displayCode: string; capacity: number },
  occupied: number,
  requested: number
): ApiError {
  return new ApiError(
    409,
    "SLOT_AT_CAPACITY",
    `Slot "${slot.displayCode}" holds ${occupied}/${slot.capacity} bottles; cannot place ${requested} more`,
    {
      displayCode: slot.displayCode,
      capacity: slot.capacity,
      occupied,
      requested,
    }
  );
}
