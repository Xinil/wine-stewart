import { describe, expect, it } from "vitest";
import {
  addBottles,
  bootstrapWithInventory,
  consumeBottle,
  createUnit,
  listWines,
  memberWithRole,
  moveBottle,
  wineDetail,
  winePayload,
} from "./helpers.js";

async function cellarWithGrid(rows = 3) {
  const admin = await bootstrapWithInventory();
  const unit = await createUnit(admin.token, admin.inventoryId, {
    name: "Cellar",
    unitType: "grid",
    gridColumns: [{ columnLabel: "K", rowCount: rows }],
  });
  if (unit.status !== 201) throw new Error(`unit setup failed: ${JSON.stringify(unit.body)}`);
  return admin;
}

describe("POST /api/inventories/:inventoryId/bottles/add", () => {
  it("creates a wine, a purchase and one bottle per slot code", async () => {
    const admin = await cellarWithGrid();

    const response = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 25,
      quantityBought: 2,
      slotDisplayCodes: ["K 1", "K 2"],
    });

    expect(response.status).toBe(201);
    expect(response.body.wine.inStockCount).toBe(2);
    expect(response.body.wine.avgPrice).toBe(25);
    expect(response.body.wine.slotBadges).toEqual(["K 1", "K 2"]);
    expect(response.body.bottles.map((bottle: { slotDisplayCode: string }) => bottle.slotDisplayCode)).toEqual([
      "K 1",
      "K 2",
    ]);
    expect(response.body.purchase.quantityBought).toBe(2);
    expect(response.body.purchase.pricePerBottle).toBe(25);
    expect(response.body.unplacedCount).toBe(0);
  });

  it("weights the average price across purchases", async () => {
    const admin = await cellarWithGrid();
    const first = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 25,
      quantityBought: 2,
      slotDisplayCodes: ["K 1", "K 2"],
    });
    const wineId = first.body.wine.id as string;

    const second = await addBottles(admin.token, admin.inventoryId, {
      wineId,
      pricePerBottle: 35,
      quantityBought: 2,
      slotDisplayCodes: ["K 3"],
    });

    expect(second.status).toBe(201);
    expect(second.body.wine.inStockCount).toBe(4);
    // (25*2 + 35*2) / 4 = 30
    expect(second.body.wine.avgPrice).toBe(30);
    expect(second.body.unplacedCount).toBe(1);
    expect(second.body.bottles[1].slotDisplayCode).toBeNull();
  });

  it("keeps ordered bottles out of slots and out of stock counts", async () => {
    const admin = await cellarWithGrid();

    const rejected = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 18,
      quantityBought: 1,
      status: "ordered",
      slotDisplayCodes: ["K 1"],
    });
    expect(rejected.status).toBe(400);
    expect(rejected.body.error.code).toBe("SLOT_CODE_NOT_ALLOWED");

    const response = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 18,
      quantityBought: 3,
      status: "ordered",
    });

    expect(response.status).toBe(201);
    expect(response.body.wine.inStockCount).toBe(0);
    expect(response.body.wine.orderedCount).toBe(3);
    expect(response.body.bottles.every((bottle: { slotDisplayCode: string | null }) => bottle.slotDisplayCode === null)).toBe(true);
  });

  it("enforces slot capacity and rolls the whole intake back", async () => {
    const admin = await cellarWithGrid();

    const response = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 12,
      quantityBought: 2,
      slotDisplayCodes: ["K 1", "K 1"],
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("SLOT_AT_CAPACITY");
    expect(response.body.error.details).toMatchObject({ displayCode: "K 1", capacity: 1, requested: 2 });

    const wines = await listWines(admin.token, admin.inventoryId);
    expect(wines.body).toHaveLength(0);
  });

  it("404s for an unknown slot code", async () => {
    const admin = await cellarWithGrid();

    const response = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 12,
      quantityBought: 1,
      slotDisplayCodes: ["Z 9"],
    });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("SLOT_NOT_FOUND");
  });

  it("accepts slot codes case-insensitively", async () => {
    const admin = await cellarWithGrid();

    const response = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 12,
      quantityBought: 1,
      slotDisplayCodes: ["k 3"],
    });

    expect(response.status).toBe(201);
    expect(response.body.bottles[0].slotDisplayCode).toBe("K 3");
  });

  it("rejects more slot codes than bottles", async () => {
    const admin = await cellarWithGrid();

    const response = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 12,
      quantityBought: 1,
      slotDisplayCodes: ["K 1", "K 2"],
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("SLOT_CODE_OVERFLOW");
  });

  it("blocks viewers from adding bottles", async () => {
    const admin = await cellarWithGrid();
    const viewer = await memberWithRole(admin, admin.inventoryId, "viewer-add@example.com", "viewer");

    const response = await addBottles(viewer.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 12,
      quantityBought: 1,
      slotDisplayCodes: ["K 1"],
    });

    expect(response.status).toBe(403);
  });
});

describe("PATCH /api/inventories/:inventoryId/bottles/:bottleId/move", () => {
  async function bottleInCellar() {
    const admin = await cellarWithGrid();
    const added = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 20,
      quantityBought: 1,
      slotDisplayCodes: ["K 1"],
    });
    return { admin, bottleId: added.body.bottles[0].id as string, wineId: added.body.wine.id as string };
  }

  it("moves a bottle to another slot, case-insensitively", async () => {
    const { admin, bottleId } = await bottleInCellar();

    const response = await moveBottle(admin.token, admin.inventoryId, bottleId, "k 2");
    expect(response.status).toBe(200);
    expect(response.body.bottle.slotDisplayCode).toBe("K 2");

    const wines = await listWines(admin.token, admin.inventoryId);
    expect(wines.body[0].slotBadges).toEqual(["K 2"]);
  });

  it("refuses a move into a full slot", async () => {
    const { admin, bottleId } = await bottleInCellar();
    await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload({ name: "Occupant" }),
      pricePerBottle: 15,
      quantityBought: 1,
      slotDisplayCodes: ["K 2"],
    });

    const response = await moveBottle(admin.token, admin.inventoryId, bottleId, "K 2");
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("SLOT_AT_CAPACITY");
  });

  it("404s for an unknown target slot", async () => {
    const { admin, bottleId } = await bottleInCellar();

    const response = await moveBottle(admin.token, admin.inventoryId, bottleId, "Z 9");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("SLOT_NOT_FOUND");
  });

  it("404s for a bottle outside the inventory", async () => {
    const { admin } = await bottleInCellar();

    const response = await moveBottle(
      admin.token,
      admin.inventoryId,
      "00000000-0000-4000-8000-000000000000",
      "K 2"
    );
    expect(response.status).toBe(404);
  });

  it("blocks viewers from moving bottles", async () => {
    const { admin, bottleId } = await bottleInCellar();
    const viewer = await memberWithRole(admin, admin.inventoryId, "viewer-move@example.com", "viewer");

    const response = await moveBottle(viewer.token, admin.inventoryId, bottleId, "K 2");
    expect(response.status).toBe(403);
  });
});

describe("POST /api/inventories/:inventoryId/bottles/consume", () => {
  async function bottleInCellar() {
    const admin = await cellarWithGrid();
    const added = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 40,
      quantityBought: 1,
      slotDisplayCodes: ["K 1"],
    });
    return {
      admin,
      bottleId: added.body.bottles[0].id as string,
      wineId: added.body.wine.id as string,
    };
  }

  it("consumes by bottleId and records the review in one transaction", async () => {
    const { admin, bottleId, wineId } = await bottleInCellar();

    const response = await consumeBottle(admin.token, admin.inventoryId, {
      bottleId,
      removalReason: "drank",
      occasionNote: "Anniversary dinner",
      review: { rating: 9, description: "Opening up nicely" },
    });

    expect(response.status).toBe(200);
    expect(response.body.bottle.status).toBe("consumed");
    expect(response.body.bottle.slotDisplayCode).toBeNull();
    expect(response.body.bottle.consumedAt).not.toBeNull();
    expect(response.body.bottle.removalReason).toBe("drank");
    expect(response.body.bottle.occasionNote).toBe("Anniversary dinner");
    expect(response.body.bottle.consumedByName).toBe("Cellar Admin");
    expect(response.body.review.rating).toBe(9);

    const detail = await wineDetail(admin.token, admin.inventoryId, wineId);
    expect(detail.body.wine.inStockCount).toBe(0);
    expect(detail.body.wine.consumedCount).toBe(1);
    expect(detail.body.wine.myRating).toBe(9);
    expect(detail.body.reviews.mine).toHaveLength(1);
    const consumedBottle = detail.body.bottles.find((bottle: { status: string }) => bottle.status === "consumed");
    expect(consumedBottle.consumedByName).toBe("Cellar Admin");
    expect(consumedBottle.consumedAt).not.toBeNull();
  });

  it("consumes a single bottle addressed by slot code", async () => {
    const { admin, bottleId } = await bottleInCellar();

    const response = await consumeBottle(admin.token, admin.inventoryId, {
      slotDisplayCode: "k 1",
      removalReason: "drank",
    });

    expect(response.status).toBe(200);
    expect(response.body.bottle.id).toBe(bottleId);
  });

  it("asks for disambiguation when a bulk shelf holds several bottles", async () => {
    const admin = await bootstrapWithInventory();
    await createUnit(admin.token, admin.inventoryId, {
      name: "Loose Bin",
      unitType: "unstructured",
      shelves: [{ shelfLabel: "Bin A", bulkCapacity: 6 }],
    });
    const added = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 15,
      quantityBought: 3,
      slotDisplayCodes: ["Bin A", "Bin A", "Bin A"],
    });
    expect(added.status).toBe(201);

    const ambiguous = await consumeBottle(admin.token, admin.inventoryId, {
      slotDisplayCode: "bin a",
    });

    expect(ambiguous.status).toBe(409);
    expect(ambiguous.body.error.code).toBe("AMBIGUOUS_SLOT");
    expect(ambiguous.body.error.details.candidates).toHaveLength(3);
    expect(ambiguous.body.error.details.displayCode).toBe("Bin A");

    const candidate = ambiguous.body.error.details.candidates[0];
    const resolved = await consumeBottle(admin.token, admin.inventoryId, {
      bottleId: candidate.bottleId,
      removalReason: "drank",
    });
    expect(resolved.status).toBe(200);
    expect(resolved.body.bottle.id).toBe(candidate.bottleId);
  });

  it("409s when the slot is empty or the bottle is already gone", async () => {
    const { admin, bottleId } = await bottleInCellar();

    const consumed = await consumeBottle(admin.token, admin.inventoryId, { bottleId });
    expect(consumed.status).toBe(200);

    const again = await consumeBottle(admin.token, admin.inventoryId, { bottleId });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("BOTTLE_NOT_IN_STOCK");

    const empty = await consumeBottle(admin.token, admin.inventoryId, {
      slotDisplayCode: "K 1",
    });
    expect(empty.status).toBe(409);
    expect(empty.body.error.code).toBe("SLOT_EMPTY");
  });

  it("rejects an out-of-range review rating", async () => {
    const { admin, bottleId } = await bottleInCellar();

    const response = await consumeBottle(admin.token, admin.inventoryId, {
      bottleId,
      review: { rating: 11, description: "Too generous" },
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("blocks viewers from consuming bottles", async () => {
    const { admin, bottleId } = await bottleInCellar();
    const viewer = await memberWithRole(admin, admin.inventoryId, "viewer-consume@example.com", "viewer");

    const response = await consumeBottle(viewer.token, admin.inventoryId, { bottleId });
    expect(response.status).toBe(403);
  });
});
