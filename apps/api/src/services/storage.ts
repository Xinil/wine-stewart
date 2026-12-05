import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { planStorageSlots } from "@wine-stewart/shared";
import type {
  CreateStorageUnitInput,
  GridColumnConfig,
  ShelfConfig,
  StorageSlotSummary,
  StorageUnitListResponse,
  StorageUnitSummary,
  StorageUnitUpdateResponse,
  UpdateStorageUnitInput,
} from "@wine-stewart/shared";
import { db } from "../db/index.js";
import { bottles, storageSlots, storageUnits } from "../db/schema.js";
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

function slotKey(value: {
  coordPrimary: string;
  coordSecondary: number | null;
  depthPosition: number | null;
}): string {
  return `${value.coordPrimary}|${value.coordSecondary ?? ""}|${value.depthPosition ?? ""}`;
}

function readLayout(
  layoutConfig: unknown,
  unitType: "grid" | "shelf_depth" | "unstructured"
): { gridColumns: GridColumnConfig[]; shelves: ShelfConfig[] } {
  const raw = (layoutConfig ?? {}) as { gridColumns?: unknown; shelves?: unknown };
  const gridColumns = Array.isArray(raw.gridColumns) ? (raw.gridColumns as GridColumnConfig[]) : [];
  const shelves = Array.isArray(raw.shelves) ? (raw.shelves as ShelfConfig[]) : [];
  return unitType === "grid" ? { gridColumns, shelves: [] } : { gridColumns: [], shelves };
}

function toUnitSummary(
  unit: typeof storageUnits.$inferSelect,
  slots: SlotSelectionRow[]
): StorageUnitSummary {
  const layout = readLayout(unit.layoutConfig, unit.unitType);
  return {
    id: unit.id,
    name: unit.name,
    shortPrefix: unit.shortPrefix,
    unitType: unit.unitType,
    gridColumns: layout.gridColumns,
    shelves: layout.shelves,
    slots: slots.map((slot) => toSlotSummary(slot)),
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

  return unitRows.map((unit) =>
    toUnitSummary(
      unit,
      slotRows.filter((slot) => slot.storageUnitId === unit.id)
    )
  );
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

    return toUnitSummary(unit, slotRows);
  });
}

/**
 * Renames/reshapes a unit. Slots are matched on their coordinates, so changing the prefix or the
 * unit name just re-labels them. Slots that disappear, or shrink below their occupancy, unplace
 * bottles: that is destructive, so it requires `confirmDestructive` on the request.
 */
export async function updateStorageUnit(
  inventoryId: string,
  unitId: string,
  input: UpdateStorageUnitInput
): Promise<StorageUnitUpdateResponse> {
  return db.transaction(async (tx) => {
    const unitRows = await tx
      .select()
      .from(storageUnits)
      .where(and(eq(storageUnits.id, unitId), eq(storageUnits.inventoryId, inventoryId)))
      .limit(1);
    const unit = unitRows[0];
    if (!unit) throw ApiError.notFound("Storage unit not found", "STORAGE_UNIT_NOT_FOUND");

    const gridColumns = input.gridColumns ?? [];
    const shelves = input.shelves ?? [];
    if (unit.unitType === "grid" && gridColumns.length === 0) {
      throw ApiError.badRequest("A grid unit needs at least one column", "VALIDATION_ERROR");
    }
    if (unit.unitType !== "grid" && shelves.length === 0) {
      throw ApiError.badRequest("A shelf unit needs at least one shelf", "VALIDATION_ERROR");
    }

    await tx
      .select({ id: storageSlots.id })
      .from(storageSlots)
      .where(eq(storageSlots.storageUnitId, unitId))
      .for("update");

    const currentRows = await tx
      .select(slotSelection)
      .from(storageSlots)
      .where(eq(storageSlots.storageUnitId, unitId))
      .orderBy(asc(storageSlots.displayCode));

    const otherRows = await tx
      .select({ displayCode: storageSlots.displayCode })
      .from(storageSlots)
      .where(
        and(eq(storageSlots.inventoryId, inventoryId), ne(storageSlots.storageUnitId, unitId))
      );
    const otherCodes = otherRows.map((row) => row.displayCode);

    const plan = planStorageSlots(
      {
        name: input.name.trim(),
        shortPrefix: input.shortPrefix.trim(),
        unitType: unit.unitType,
        gridColumns: unit.unitType === "grid" ? gridColumns : undefined,
        shelves: unit.unitType === "grid" ? undefined : shelves,
      },
      otherCodes
    );

    const taken = new Set(otherCodes.map((code) => code.trim().toLowerCase()));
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

    const currentByKey = new Map(currentRows.map((row) => [slotKey(row), row]));
    const desiredByKey = new Map(plan.map((slot) => [slotKey(slot), slot]));

    const toRemove = currentRows.filter((row) => !desiredByKey.has(slotKey(row)));
    const toAdd = plan.filter((slot) => !currentByKey.has(slotKey(slot)));
    const toUpdate = plan
      .filter((slot) => currentByKey.has(slotKey(slot)))
      .map((slot) => ({ desired: slot, current: currentByKey.get(slotKey(slot)) as SlotSelectionRow }));

    const shrunk = toUpdate.filter(
      ({ desired, current }) => desired.capacity < Number(current.inStockCount)
    );

    const destructive = [
      ...toRemove
        .filter((row) => Number(row.inStockCount) > 0)
        .map((row) => ({
          displayCode: row.displayCode,
          reason: "removed" as const,
          bottles: Number(row.inStockCount),
        })),
      ...shrunk.map(({ current, desired }) => ({
        displayCode: current.displayCode,
        reason: "capacity" as const,
        bottles: Number(current.inStockCount) - desired.capacity,
      })),
    ];

    if (destructive.length > 0 && !input.confirmDestructive) {
      throw new ApiError(
        409,
        "SLOT_REMOVAL_UNPLACES_BOTTLES",
        "Saving this layout would unplace bottles. Confirm to continue.",
        {
          slots: destructive,
          bottles: destructive.reduce((total, entry) => total + entry.bottles, 0),
        }
      );
    }

    let unplacedBottles = 0;

    if (toRemove.length > 0) {
      const removedIds = toRemove.map((row) => row.id);
      const unplaced = await tx
        .update(bottles)
        .set({ slotId: null })
        .where(and(inArray(bottles.slotId, removedIds), eq(bottles.status, "in_stock")))
        .returning({ id: bottles.id });
      unplacedBottles += unplaced.length;
      await tx.delete(storageSlots).where(inArray(storageSlots.id, removedIds));
    }

    for (const { current, desired } of shrunk) {
      const overflow = Number(current.inStockCount) - desired.capacity;
      if (overflow <= 0) continue;
      const candidates = await tx
        .select({ id: bottles.id })
        .from(bottles)
        .where(and(eq(bottles.slotId, current.id), eq(bottles.status, "in_stock")))
        .orderBy(desc(bottles.addedAt))
        .limit(overflow)
        .for("update");
      if (candidates.length > 0) {
        await tx
          .update(bottles)
          .set({ slotId: null })
          .where(
            inArray(
              bottles.id,
              candidates.map((row) => row.id)
            )
          );
        unplacedBottles += candidates.length;
      }
    }

    for (const { current, desired } of toUpdate) {
      if (current.displayCode !== desired.displayCode || current.capacity !== desired.capacity) {
        await tx
          .update(storageSlots)
          .set({ displayCode: desired.displayCode, capacity: desired.capacity })
          .where(eq(storageSlots.id, current.id));
      }
    }

    if (toAdd.length > 0) {
      try {
        await tx.insert(storageSlots).values(
          toAdd.map((slot) => ({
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

    const layoutConfig =
      unit.unitType === "grid"
        ? { gridColumns, shelves: [] }
        : { gridColumns: [], shelves };

    const updatedUnits = await tx
      .update(storageUnits)
      .set({
        name: input.name.trim(),
        shortPrefix: input.shortPrefix.trim(),
        layoutConfig,
      })
      .where(eq(storageUnits.id, unit.id))
      .returning();

    const updatedUnit = updatedUnits[0];
    if (!updatedUnit) throw new Error("Failed to update storage unit");

    const slotRows = await tx
      .select(slotSelection)
      .from(storageSlots)
      .where(eq(storageSlots.storageUnitId, unit.id))
      .orderBy(asc(storageSlots.displayCode));

    return {
      unit: toUnitSummary(updatedUnit, slotRows),
      changes: {
        added: toAdd.length,
        removed: toRemove.length,
        updated: toUpdate.length,
        unplacedBottles,
      },
    };
  });
}
