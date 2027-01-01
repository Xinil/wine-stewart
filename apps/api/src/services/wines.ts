import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type {
  AddBottlesResponse,
  AddPurchaseAndBottlesInput,
  PurchaseSummary,
  ReviewSummary,
  UpdatePurchaseInput,
  UpdateWineInput,
  WineDetailResponse,
  WineListItem,
} from "@wine-stewart/shared";
import { db } from "../db/index.js";
import { bottles, purchases, reviews, storageSlots, users, wines } from "../db/schema.js";
import { alias } from "drizzle-orm/pg-core";
import { ApiError } from "../http/errors.js";
import { toBottleSummary, toPurchaseSummary, toReviewSummary, toWineListItem } from "./mappers.js";
import { saveLabelImage } from "./label-images.js";
import { capacityError, countInStockInSlot } from "./slots.js";

// Correlated subqueries must qualify the outer column by hand: unqualified "id" is
// ambiguous with the inner bottles/storage_slots tables (Postgres 42702).
const wineIdColumn = sql.raw('"wines"."id"');

/** Separate alias so the consumer join never collides with a reviewer join. */
const consumers = alias(users, "consumers");

const wineFields = {
  id: wines.id,
  producer: wines.producer,
  name: wines.name,
  vintage: wines.vintage,
  color: wines.color,
  varietal: wines.varietal,
  country: wines.country,
  region: wines.region,
  appellation: wines.appellation,
  drinkFrom: wines.drinkFrom,
  drinkBy: wines.drinkBy,
  labelImagePath: wines.labelImagePath,
  labelImageMime: wines.labelImageMime,
  labelImageUpdatedAt: wines.labelImageUpdatedAt,
};

/** SPEC.md section 4 valuation math, plus per-user and shared ratings. */
function wineAggregates(userId: string) {
  return {
    inStockCount: sql<number>`(
      SELECT COUNT(*)::int FROM bottles b WHERE b.wine_id = ${wineIdColumn} AND b.status = 'in_stock'
    )`,
    orderedCount: sql<number>`(
      SELECT COUNT(*)::int FROM bottles b WHERE b.wine_id = ${wineIdColumn} AND b.status = 'ordered'
    )`,
    consumedCount: sql<number>`(
      SELECT COUNT(*)::int FROM bottles b WHERE b.wine_id = ${wineIdColumn} AND b.status = 'consumed'
    )`,
    avgPrice: sql<string | null>`(
      SELECT SUM(p.price_per_bottle * p.quantity_bought) / NULLIF(SUM(p.quantity_bought), 0)
      FROM purchases p WHERE p.wine_id = ${wineIdColumn}
    )`,
    slotBadges: sql<string[] | null>`(
      SELECT ARRAY_AGG(DISTINCT s.display_code ORDER BY s.display_code)
      FROM bottles b
      JOIN storage_slots s ON s.id = b.slot_id
      WHERE b.wine_id = ${wineIdColumn} AND b.status = 'in_stock'
    )`,
    myRating: sql<number | null>`(
      SELECT r.rating FROM reviews r
      WHERE r.wine_id = ${wineIdColumn} AND r.user_id = ${userId}
      ORDER BY r.review_date DESC, r.created_at DESC
      LIMIT 1
    )`,
    myReviewDate: sql<string | null>`(
      SELECT MAX(r.review_date) FROM reviews r
      WHERE r.wine_id = ${wineIdColumn} AND r.user_id = ${userId}
    )`,
    sharedAvgRating: sql<string | null>`(
      SELECT AVG(r.rating) FROM reviews r WHERE r.wine_id = ${wineIdColumn}
    )`,
  };
}

const wineSelection = (userId: string) => ({ ...wineFields, ...wineAggregates(userId) });

export async function listWines(inventoryId: string, userId: string): Promise<WineListItem[]> {
  const [rows, addedRows] = await Promise.all([
    db
      .select(wineSelection(userId))
      .from(wines)
      .where(eq(wines.inventoryId, inventoryId))
      .orderBy(asc(wines.producer), asc(wines.name), asc(sql`COALESCE(${wines.vintage}, 0)`)),
    // Newest bottle per wine in one grouped query; a correlated sub-select binds the wrong id here.
    db
      .select({ wineId: bottles.wineId, lastAddedAt: sql<Date>`max(${bottles.addedAt})` })
      .from(bottles)
      .where(eq(bottles.inventoryId, inventoryId))
      .groupBy(bottles.wineId),
  ]);

  const lastAdded = new Map(
    addedRows.map((row) => [row.wineId, new Date(row.lastAddedAt).toISOString()])
  );

  return rows.map((row) =>
    // Wines with no bottles yet sort as oldest rather than disappearing.
    toWineListItem(row, lastAdded.get(row.id) ?? "1970-01-01T00:00:00.000Z")
  );
}

export async function getWineDetail(
  inventoryId: string,
  wineId: string,
  userId: string
): Promise<WineDetailResponse> {
  const wineRows = await db
    .select(wineSelection(userId))
    .from(wines)
    .where(and(eq(wines.id, wineId), eq(wines.inventoryId, inventoryId)))
    .limit(1);

  const wineRow = wineRows[0];
  if (!wineRow) throw ApiError.notFound("Wine not found in this inventory", "WINE_NOT_FOUND");

  const purchaseRows = await db
    .select()
    .from(purchases)
    .where(and(eq(purchases.inventoryId, inventoryId), eq(purchases.wineId, wineId)))
    .orderBy(desc(purchases.purchaseDate), desc(purchases.createdAt));

  const bottleRows = await db
    .select({
      id: bottles.id,
      wineId: bottles.wineId,
      status: bottles.status,
      sizeMl: bottles.sizeMl,
      addedAt: bottles.addedAt,
      consumedAt: bottles.consumedAt,
      removalReason: bottles.removalReason,
      occasionNote: bottles.occasionNote,
      slotDisplayCode: storageSlots.displayCode,
      consumedByName: consumers.displayName,
    })
    .from(bottles)
    .leftJoin(storageSlots, eq(storageSlots.id, bottles.slotId))
    .leftJoin(consumers, eq(consumers.id, bottles.consumedByUserId))
    .where(and(eq(bottles.inventoryId, inventoryId), eq(bottles.wineId, wineId)))
    .orderBy(desc(bottles.addedAt));

  const reviewRows = await db
    .select({
      id: reviews.id,
      wineId: reviews.wineId,
      bottleId: reviews.bottleId,
      userId: reviews.userId,
      displayName: users.displayName,
      rating: reviews.rating,
      description: reviews.description,
      reviewDate: reviews.reviewDate,
      createdAt: reviews.createdAt,
    })
    .from(reviews)
    .innerJoin(users, eq(users.id, reviews.userId))
    .where(and(eq(reviews.inventoryId, inventoryId), eq(reviews.wineId, wineId)))
    .orderBy(desc(reviews.reviewDate), desc(reviews.createdAt));

  const summaries = reviewRows.map((row) => toReviewSummary(row));

  return {
    wine: toWineListItem(wineRow),
    purchases: purchaseRows.map((row) => toPurchaseSummary(row)),
    bottles: bottleRows.map((row) => toBottleSummary(row)),
    reviews: {
      mine: summaries.filter((review) => review.userId === userId),
      shared: summaries.filter((review) => review.userId !== userId),
    },
  };
}

export async function addBottles(
  inventoryId: string,
  userId: string,
  input: AddPurchaseAndBottlesInput
): Promise<AddBottlesResponse> {
  const result = await addBottlesInTransaction(inventoryId, userId, input);

  // The photo lives on disk, so it is written after the row exists and outside the transaction.
  if (input.labelImage) {
    const saved = await saveLabelImage(result.wine.id, input.labelImage.dataBase64, input.labelImage.mime);
    result.wine.hasLabelImage = true;
    result.wine.labelImageUpdatedAt = saved.updatedAt.toISOString();
  }

  return result;
}

async function addBottlesInTransaction(
  inventoryId: string,
  userId: string,
  input: AddPurchaseAndBottlesInput
): Promise<AddBottlesResponse> {
  return db.transaction(async (tx) => {
    let wineRow: typeof wines.$inferSelect | undefined;

    if (input.wineId) {
      const rows = await tx
        .select()
        .from(wines)
        .where(and(eq(wines.id, input.wineId), eq(wines.inventoryId, inventoryId)))
        .limit(1);
      wineRow = rows[0];
      if (!wineRow) throw ApiError.notFound("Wine not found in this inventory", "WINE_NOT_FOUND");
    } else if (input.newWine) {
      const rows = await tx
        .insert(wines)
        .values({
          inventoryId,
          producer: input.newWine.producer,
          name: input.newWine.name,
          vintage: input.newWine.vintage ?? null,
          color: input.newWine.color,
          varietal: input.newWine.varietal,
          country: input.newWine.country ?? null,
          region: input.newWine.region ?? null,
          appellation: input.newWine.appellation ?? null,
          drinkFrom: input.newWine.drinkFrom ?? null,
          drinkBy: input.newWine.drinkBy ?? null,
        })
        .returning();
      wineRow = rows[0];
    }

    if (!wineRow) throw ApiError.badRequest("Provide wineId or newWine", "WINE_REQUIRED");

    const purchaseRows = await tx
      .insert(purchases)
      .values({
        inventoryId,
        wineId: wineRow.id,
        purchaseDate: input.purchaseDate ?? new Date().toISOString().slice(0, 10),
        pricePerBottle: input.pricePerBottle.toFixed(2),
        quantityBought: input.quantityBought,
        purchaseLocation: input.purchaseLocation ?? null,
      })
      .returning();

    const purchase = purchaseRows[0];
    if (!purchase) throw new Error("Failed to record purchase");

    if (input.status === "ordered" && input.slotDisplayCodes.length > 0) {
      throw ApiError.badRequest(
        "Ordered bottles have no physical slot yet; omit slotDisplayCodes",
        "SLOT_CODE_NOT_ALLOWED"
      );
    }

    const codes =
      input.status === "in_stock"
        ? input.slotDisplayCodes.map((code) => code.trim()).filter(Boolean)
        : [];

    if (codes.length > input.quantityBought) {
      throw ApiError.badRequest(
        "More slot codes than bottles being added",
        "SLOT_CODE_OVERFLOW",
        { bottleCount: input.quantityBought, slotCodeCount: codes.length }
      );
    }

    const slotRows: { id: string; displayCode: string; capacity: number }[] = [];

    if (codes.length > 0) {
      const uniqueCodes = [...new Set(codes.map((code) => code.toLowerCase()))];
      const rows = await tx
        .select({
          id: storageSlots.id,
          displayCode: storageSlots.displayCode,
          capacity: storageSlots.capacity,
        })
        .from(storageSlots)
        .where(
          and(
            eq(storageSlots.inventoryId, inventoryId),
            inArray(sql`lower(${storageSlots.displayCode})`, uniqueCodes)
          )
        )
        .for("update");
      slotRows.push(...rows);

      const byCode = new Map(rows.map((row) => [row.displayCode.trim().toLowerCase(), row]));
      const requested = new Map<string, number>();

      for (const code of codes) {
        const slot = byCode.get(code.toLowerCase());
        if (!slot) {
          throw ApiError.notFound(
            `No slot with code "${code}" in this inventory`,
            "SLOT_NOT_FOUND",
            { displayCode: code }
          );
        }
        requested.set(slot.id, (requested.get(slot.id) ?? 0) + 1);
      }

      for (const slot of rows) {
        const wanted = requested.get(slot.id) ?? 0;
        if (wanted === 0) continue;
        const occupied = await countInStockInSlot(tx, slot.id);
        if (occupied + wanted > slot.capacity) {
          throw capacityError(slot, occupied, wanted);
        }
      }
    }

    const slotIdByCode = new Map(
      slotRows.map((row) => [row.displayCode.trim().toLowerCase(), row.id])
    );

    const consumedAt = input.consumeNow
      ? input.consumeNow.consumedAt
        ? new Date(input.consumeNow.consumedAt)
        : new Date()
      : null;

    const bottleValues = Array.from({ length: input.quantityBought }, (_, index) => {
      const code = codes[index];
      return {
        inventoryId,
        wineId: wineRow.id,
        purchaseId: purchase.id,
        slotId: input.consumeNow ? null : code ? slotIdByCode.get(code.toLowerCase()) ?? null : null,
        sizeMl: input.sizeMl,
        status: input.consumeNow ? ("consumed" as const) : input.status,
        ...(input.consumeNow
          ? {
              consumedAt,
              consumedByUserId: userId,
              removalReason: input.consumeNow.removalReason,
              occasionNote: input.consumeNow.occasionNote ?? null,
            }
          : {}),
      };
    });

    const insertedBottles = await tx.insert(bottles).values(bottleValues).returning();
    const slotCodeById = new Map(slotRows.map((row) => [row.id, row.displayCode]));

    let review: ReviewSummary | null = null;
    if (input.consumeNow?.review) {
      const reviewRows = await tx
        .insert(reviews)
        .values({
          inventoryId,
          wineId: wineRow.id,
          bottleId: insertedBottles[0]?.id ?? null,
          userId,
          reviewDate:
            input.consumeNow.review.reviewDate ?? new Date().toISOString().slice(0, 10),
          rating: input.consumeNow.review.rating,
          description: input.consumeNow.review.description,
        })
        .returning();
      const insertedReview = reviewRows[0];
      if (!insertedReview) throw new Error("Failed to insert review");
      const userRows = await tx
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      review = toReviewSummary({
        ...insertedReview,
        displayName: userRows[0]?.displayName ?? "",
      });
    }

    const bottleSummaries = insertedBottles.map((row) =>
      toBottleSummary({
        ...row,
        slotDisplayCode: row.slotId ? slotCodeById.get(row.slotId) ?? null : null,
      })
    );

    const refreshedRows = await tx
      .select(wineSelection(userId))
      .from(wines)
      .where(eq(wines.id, wineRow.id))
      .limit(1);

    const refreshed = refreshedRows[0];
    if (!refreshed) throw new Error("Wine disappeared during bottle intake");

    return {
      wine: toWineListItem(refreshed),
      purchase: toPurchaseSummary(purchase),
      bottles: bottleSummaries,
      review,
      unplacedCount: bottleSummaries.filter(
        (bottle) => bottle.status === "in_stock" && !bottle.slotDisplayCode
      ).length,
    };
  });
}

/** Edits the wine's identity. Price and purchase metadata live on purchases. */
export async function updateWine(
  inventoryId: string,
  wineId: string,
  userId: string,
  input: UpdateWineInput
): Promise<WineListItem> {
  const rows = await db
    .update(wines)
    .set({
      producer: input.producer.trim(),
      name: input.name.trim(),
      vintage: input.vintage ?? null,
      color: input.color,
      varietal: input.varietal.trim(),
      country: input.country ?? null,
      region: input.region ?? null,
      appellation: input.appellation ?? null,
      drinkFrom: input.drinkFrom ?? null,
      drinkBy: input.drinkBy ?? null,
    })
    .where(and(eq(wines.id, wineId), eq(wines.inventoryId, inventoryId)))
    .returning({ id: wines.id });

  if (rows.length === 0) {
    throw ApiError.notFound("Wine not found in this inventory", "WINE_NOT_FOUND");
  }

  const refreshed = await db
    .select(wineSelection(userId))
    .from(wines)
    .where(eq(wines.id, wineId))
    .limit(1);

  const row = refreshed[0];
  if (!row) throw new Error("Wine disappeared during update");
  return toWineListItem(row);
}

/** Fixes a purchase's price/date/quantity — this is how bottle prices get corrected. */
export async function updatePurchase(
  inventoryId: string,
  wineId: string,
  purchaseId: string,
  input: UpdatePurchaseInput
): Promise<PurchaseSummary> {
  const rows = await db
    .update(purchases)
    .set({
      purchaseDate: input.purchaseDate,
      pricePerBottle: input.pricePerBottle.toFixed(2),
      quantityBought: input.quantityBought,
      purchaseLocation: input.purchaseLocation ?? null,
      notes: input.notes ?? null,
    })
    .where(
      and(
        eq(purchases.id, purchaseId),
        eq(purchases.wineId, wineId),
        eq(purchases.inventoryId, inventoryId)
      )
    )
    .returning();

  const updated = rows[0];
  if (!updated) {
    throw ApiError.notFound("Purchase not found for this wine", "PURCHASE_NOT_FOUND");
  }
  return toPurchaseSummary(updated);
}
