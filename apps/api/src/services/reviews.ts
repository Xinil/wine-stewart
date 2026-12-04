import { and, desc, eq, isNull } from "drizzle-orm";
import type { ReviewSummary, UpsertReviewInput } from "@wine-stewart/shared";
import { db } from "../db/index.js";
import { bottles, reviews, users, wines } from "../db/schema.js";
import { ApiError } from "../http/errors.js";
import { toReviewSummary } from "./mappers.js";

export interface UpsertReviewResult {
  review: ReviewSummary;
  created: boolean;
}

/**
 * One review per (wine, user) when no bottle is specified, or per (bottle, user) when it is.
 * The caller's id always comes from the JWT, never from the payload.
 */
export async function upsertReview(
  inventoryId: string,
  userId: string,
  input: UpsertReviewInput
): Promise<UpsertReviewResult> {
  return db.transaction(async (tx) => {
    const wineRows = await tx
      .select({ id: wines.id })
      .from(wines)
      .where(and(eq(wines.id, input.wineId), eq(wines.inventoryId, inventoryId)))
      .limit(1);
    if (!wineRows[0]) throw ApiError.notFound("Wine not found in this inventory", "WINE_NOT_FOUND");

    if (input.bottleId) {
      const bottleRows = await tx
        .select({ id: bottles.id, wineId: bottles.wineId })
        .from(bottles)
        .where(and(eq(bottles.id, input.bottleId), eq(bottles.inventoryId, inventoryId)))
        .limit(1);
      const bottle = bottleRows[0];
      if (!bottle) throw ApiError.notFound("Bottle not found in this inventory", "BOTTLE_NOT_FOUND");
      if (bottle.wineId !== input.wineId) {
        throw ApiError.badRequest("Bottle belongs to a different wine", "BOTTLE_WINE_MISMATCH");
      }
    }

    const reviewDate = input.reviewDate ?? new Date().toISOString().slice(0, 10);

    const existingRows = await tx
      .select()
      .from(reviews)
      .where(
        and(
          eq(reviews.inventoryId, inventoryId),
          eq(reviews.wineId, input.wineId),
          eq(reviews.userId, userId),
          input.bottleId ? eq(reviews.bottleId, input.bottleId) : isNull(reviews.bottleId)
        )
      )
      .orderBy(desc(reviews.createdAt))
      .limit(1);

    const existing = existingRows[0];

    const savedRows = existing
      ? await tx
          .update(reviews)
          .set({ rating: input.rating, description: input.description, reviewDate })
          .where(eq(reviews.id, existing.id))
          .returning()
      : await tx
          .insert(reviews)
          .values({
            inventoryId,
            wineId: input.wineId,
            bottleId: input.bottleId ?? null,
            userId,
            reviewDate,
            rating: input.rating,
            description: input.description,
          })
          .returning();

    const saved = savedRows[0];
    if (!saved) throw new Error("Failed to save review");

    const userRows = await tx
      .select({ displayName: users.displayName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return {
      review: toReviewSummary({ ...saved, displayName: userRows[0]?.displayName ?? "" }),
      created: !existing,
    };
  });
}
