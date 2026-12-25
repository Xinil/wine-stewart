import { and, asc, eq, inArray } from "drizzle-orm";
import type {
  ConsumeBottleInput,
  ConsumeBottleResponse,
  ConsumeCandidate,
  MoveBottleInput,
  MoveBottleResponse,
  ReviewSummary,
  UpdateConsumedBottleInput,
  BottleSummary,
} from "@wine-stewart/shared";
import { db } from "../db/index.js";
import { bottles, reviews, users, wines } from "../db/schema.js";
import type { DbTransaction } from "../db/index.js";
import { ApiError } from "../http/errors.js";
import { toBottleSummary, toReviewSummary } from "./mappers.js";
import {
  capacityError,
  countInStockInSlot,
  requireSlotByDisplayCode,
} from "./slots.js";

type BottleRow = typeof bottles.$inferSelect;

async function lockBottle(
  tx: DbTransaction,
  inventoryId: string,
  bottleId: string
): Promise<BottleRow> {
  const rows = await tx
    .select()
    .from(bottles)
    .where(and(eq(bottles.id, bottleId), eq(bottles.inventoryId, inventoryId)))
    .limit(1)
    .for("update");

  const bottle = rows[0];
  if (!bottle) throw ApiError.notFound("Bottle not found in this inventory", "BOTTLE_NOT_FOUND");
  return bottle;
}

export async function moveBottle(
  inventoryId: string,
  bottleId: string,
  input: MoveBottleInput
): Promise<MoveBottleResponse> {
  return db.transaction(async (tx) => {
    // Slot first, then bottle: same order as consume-by-slot, so concurrent moves cannot deadlock.
    const target = await requireSlotByDisplayCode(tx, inventoryId, input.targetSlotDisplayCode, {
      lock: true,
    });

    const bottle = await lockBottle(tx, inventoryId, bottleId);
    if (bottle.status !== "in_stock") {
      throw ApiError.conflict(
        `Bottle is "${bottle.status}" and cannot be moved`,
        "BOTTLE_NOT_IN_STOCK",
        { status: bottle.status }
      );
    }

    if (bottle.slotId !== target.id) {
      const occupied = await countInStockInSlot(tx, target.id, bottle.id);
      if (occupied + 1 > target.capacity) throw capacityError(target, occupied, 1);
    }

    const rows = await tx
      .update(bottles)
      .set({ slotId: target.id })
      .where(eq(bottles.id, bottle.id))
      .returning();

    const updated = rows[0];
    if (!updated) throw new Error("Failed to move bottle");

    return { bottle: toBottleSummary({ ...updated, slotDisplayCode: target.displayCode }) };
  });
}

export async function consumeBottle(
  inventoryId: string,
  userId: string,
  input: ConsumeBottleInput
): Promise<ConsumeBottleResponse> {
  return db.transaction(async (tx) => {
    let bottle: BottleRow;
    if (input.bottleId) {
      bottle = await lockBottle(tx, inventoryId, input.bottleId);
    } else {
      const slot = await requireSlotByDisplayCode(tx, inventoryId, input.slotDisplayCode ?? "", {
        lock: true,
      });

      const bottleRows = await tx
        .select()
        .from(bottles)
        .where(and(eq(bottles.slotId, slot.id), eq(bottles.status, "in_stock")))
        .orderBy(asc(bottles.addedAt))
        .for("update");

      if (bottleRows.length === 0) {
        throw ApiError.conflict(
          `Slot "${slot.displayCode}" has no bottles in stock`,
          "SLOT_EMPTY",
          { displayCode: slot.displayCode }
        );
      }

      if (bottleRows.length > 1) {
        // SPEC.md section 4: a bulk shelf needs disambiguation before consuming.
        const wineIds = [...new Set(bottleRows.map((row) => row.wineId))];
        const wineRows = await tx
          .select({ id: wines.id, producer: wines.producer, name: wines.name, vintage: wines.vintage })
          .from(wines)
          .where(inArray(wines.id, wineIds));
        const wineById = new Map(wineRows.map((row) => [row.id, row]));

        const candidates: ConsumeCandidate[] = bottleRows.map((row) => ({
          bottleId: row.id,
          wineId: row.wineId,
          producer: wineById.get(row.wineId)?.producer ?? "",
          name: wineById.get(row.wineId)?.name ?? "",
          vintage: wineById.get(row.wineId)?.vintage ?? null,
          addedAt: row.addedAt.toISOString(),
        }));

        throw new ApiError(
          409,
          "AMBIGUOUS_SLOT",
          `Slot "${slot.displayCode}" holds ${bottleRows.length} bottles; send bottleId to choose one`,
          { displayCode: slot.displayCode, candidates }
        );
      }

      bottle = bottleRows[0];
    }

    if (bottle.status !== "in_stock") {
      throw ApiError.conflict(
        `Bottle is "${bottle.status}" and cannot be consumed`,
        "BOTTLE_NOT_IN_STOCK",
        { status: bottle.status }
      );
    }

    const consumedAt = input.consumedAt ? new Date(input.consumedAt) : new Date();
    // Keep the review on the calendar day the user picked, not the UTC day it maps to.
    const consumedDate = input.consumedAt
      ? input.consumedAt.slice(0, 10)
      : new Date().toLocaleDateString("en-CA");

    const rows = await tx
      .update(bottles)
      .set({
        status: "consumed",
        slotId: null,
        consumedAt,
        consumedByUserId: userId,
        removalReason: input.removalReason,
        occasionNote: input.occasionNote ?? null,
      })
      .where(eq(bottles.id, bottle.id))
      .returning();

    const consumed = rows[0];
    if (!consumed) throw new Error("Failed to consume bottle");

    const consumerRows = await tx
      .select({ displayName: users.displayName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const consumedByName = consumerRows[0]?.displayName ?? null;

    let review: ReviewSummary | null = null;

    if (input.review) {
      const reviewRows = await tx
        .insert(reviews)
        .values({
          inventoryId,
          wineId: bottle.wineId,
          bottleId: bottle.id,
          userId,
          reviewDate: input.review.reviewDate ?? consumedDate,
          rating: input.review.rating,
          description: input.review.description,
        })
        .returning();

      const inserted = reviewRows[0];
      if (!inserted) throw new Error("Failed to insert review");

      review = toReviewSummary({ ...inserted, displayName: consumedByName ?? "" });
    }

    return {
      bottle: toBottleSummary({ ...consumed, slotDisplayCode: null, consumedByName }),
      review,
    };
  });
}

/**
 * Re-date a consumed bottle (and optionally its reason). History sorts by consumedAt, so a wrong
 * date would otherwise sit in the wrong place forever.
 */
export async function updateConsumedBottle(
  inventoryId: string,
  bottleId: string,
  input: UpdateConsumedBottleInput
): Promise<BottleSummary> {
  const rows = await db
    .select()
    .from(bottles)
    .where(and(eq(bottles.id, bottleId), eq(bottles.inventoryId, inventoryId)))
    .limit(1);

  const bottle = rows[0];
  if (!bottle) throw ApiError.notFound("Bottle not found in this inventory", "BOTTLE_NOT_FOUND");
  if (bottle.status !== "consumed") {
    throw ApiError.conflict(
      `Bottle is "${bottle.status}"; only consumed bottles can be re-dated`,
      "BOTTLE_NOT_CONSUMED"
    );
  }

  const consumedAt = new Date(input.consumedAt);
  if (Number.isNaN(consumedAt.getTime())) {
    throw ApiError.badRequest("consumedAt is not a valid date", "INVALID_DATE");
  }

  const [updated] = await db
    .update(bottles)
    .set({
      consumedAt,
      ...(input.removalReason ? { removalReason: input.removalReason } : {}),
    })
    .where(eq(bottles.id, bottleId))
    .returning();

  const consumer = updated.consumedByUserId
    ? await db
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, updated.consumedByUserId))
        .limit(1)
    : [];

  return toBottleSummary({
    ...updated,
    slotDisplayCode: null,
    consumedByName: consumer[0]?.displayName ?? null,
  });
}
