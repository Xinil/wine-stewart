import { asc, eq, sql } from "drizzle-orm";
import { planStorageSlots } from "@wine-stewart/shared";
import type {
  CreateStorageUnitInput,
  StorageSlotSummary,
  StorageUnitListResponse,
  StorageUnitSummary,
} from "@wine-stewart/shared";
import { db } from "../db/index.js";
import { storageSlots, storageUnits } from "../db/schema.js";
import { ApiError } from "../http/errors.js";

const slotIdColumn = sql.raw('"storage_slots"."id"');

const slotSelection = {
  id: storageSlots.id,
  storageUnitId: storageSlots.storageUnitId,
  displayCode: storageSlots.displayCode,
  coordPrimary: storageSlots.coordPrimary,
  coordSecondary: storageSlots.coordSecondary,
  depthPosition: storageSlots.depthPosition,
  capacity: storageSlots.capacity,
  inStockCount: sql<number>`(
    SELECT COUNT(*)::int FROM bottles b WHERE b.slot_id = ${slotIdColumn} AND b.status = 'in_stock'
  )`,
};

type SlotSelectionRow = {
  id: string;
  storageUnitId: string;
  displayCode: string;
  coordPrimary: string;
  coordSecondary: number | null;
  depthPosition: number | null;
  capacity: number;
  inStockCount: number | string;
};

function toSlotSummary(row: SlotSelectionRow): StorageSlotSummary {
  return {
    id: row.id,
    displayCode: row.displayCode,
    coordPrimary: row.coordPrimary,
    coordSecondary: row.coordSecondary,
    depthPosition: row.depthPosition,
    capacity: row.capacity,
    inStockCount: Number(row.inStockCount),
  };
}

export async function listStorageUnits(inventoryId: string): Promise<StorageUnitListResponse> {
  const unitRows = await db
    .select()
    .from(storageUnits)
    .where(eq(storageUnits.inventoryId, inventoryId))
    .orderBy(asc(storageUnits.createdAt));

  const slotRows = await db
    .select(slotSelection)
    .from(storageSlots)
    .where(eq(storageSlots.inventoryId, inventoryId))
    .orderBy(asc(storageSlots.displayCode));

  return unitRows.map((unit) => ({
    id: unit.id,
    name: unit.name,
    shortPrefix: unit.shortPrefix,
    unitType: unit.unitType,
    slots: slotRows
      .filter((slot) => slot.storageUnitId === unit.id)
      .map((slot) => toSlotSummary(slot)),
  }));
}

export async function createStorageUnit(
  inventoryId: string,
  input: CreateStorageUnitInput
): Promise<StorageUnitSummary> {
  return db.transaction(async (tx) => {
    const existingRows = await tx
      .select({ displayCode: storageSlots.displayCode })
      .from(storageSlots)
      .where(eq(storageSlots.inventoryId, inventoryId));
    const existingCodes = existingRows.map((row) => row.displayCode);

    const plan = planStorageSlots(input, existingCodes);

    const taken = new Set(existingCodes.map((code) => code.trim().toLowerCase()));
    const seen = new Set<string>();
    for (const slot of plan) {
      const key = slot.displayCode.trim().toLowerCase();
      if (taken.has(key) || seen.has(key)) {
        throw ApiError.conflict(
          `Slot code "${slot.displayCode}" already exists in this inventory`,
          "SLOT_CODE_CONFLICT",
          { displayCode: slot.displayCode }
        );
      }
      seen.add(key);
    }

    const layoutConfig =
      input.unitType === "grid"
        ? { gridColumns: input.gridColumns ?? [], shelves: [] }
        : { gridColumns: [], shelves: input.shelves ?? [] };

    const insertedUnits = await tx
      .insert(storageUnits)
      .values({
        inventoryId,
        name: input.name.trim(),
        shortPrefix: input.shortPrefix.trim(),
        unitType: input.unitType,
        layoutConfig,
      })
      .returning();

    const unit = insertedUnits[0];
    if (!unit) throw new Error("Failed to create storage unit");

    if (plan.length > 0) {
      try {
        await tx.insert(storageSlots).values(
          plan.map((slot) => ({
            inventoryId,
            storageUnitId: unit.id,
            displayCode: slot.displayCode,
            coordPrimary: slot.coordPrimary,
            coordSecondary: slot.coordSecondary,
            depthPosition: slot.depthPosition,
            capacity: slot.capacity,
          }))
        );
      } catch (err) {
        if ((err as { code?: string }).code === "23505") {
          throw ApiError.conflict(
            "Slot codes must be unique across the inventory",
            "SLOT_CODE_CONFLICT"
          );
        }
        throw err;
      }
    }

    const slotRows = await tx
      .select(slotSelection)
      .from(storageSlots)
      .where(eq(storageSlots.storageUnitId, unit.id))
      .orderBy(asc(storageSlots.displayCode));

    return {
      id: unit.id,
      name: unit.name,
      shortPrefix: unit.shortPrefix,
      unitType: unit.unitType,
      slots: slotRows.map((slot) => toSlotSummary(slot)),
    };
  });
}
