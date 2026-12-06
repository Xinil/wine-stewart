import { describe, expect, it } from "vitest";
import request from "supertest";
import {
  addBottles,
  app,
  auth,
  bootstrapWithInventory,
  consumeBottle,
  createUnit,
  listWines,
  memberWithRole,
  wineDetail,
  winePayload,
} from "./helpers.js";

async function stockedCellar() {
  const admin = await bootstrapWithInventory();
  await createUnit(admin.token, admin.inventoryId, {
    name: "Cellar",
    unitType: "grid",
    gridColumns: [{ columnLabel: "A", rowCount: 5 }],
  });
  const added = await addBottles(admin.token, admin.inventoryId, {
    newWine: winePayload(),
    pricePerBottle: 20,
    quantityBought: 2,
    slotDisplayCodes: ["A 1", "A 2"],
  });
  return { admin, wine: added.body.wine, purchase: added.body.purchase, bottles: added.body.bottles };
}

function patchWine(token: string, inventoryId: string, wineId: string, body: Record<string, unknown>) {
  return request(app)
    .patch(`/api/inventories/${inventoryId}/wines/${wineId}`)
    .set(auth(token))
    .send(body);
}

function patchPurchase(
  token: string,
  inventoryId: string,
  wineId: string,
  purchaseId: string,
  body: Record<string, unknown>
) {
  return request(app)
    .patch(`/api/inventories/${inventoryId}/wines/${wineId}/purchases/${purchaseId}`)
    .set(auth(token))
    .send(body);
}

describe("PATCH /api/inventories/:inventoryId/wines/:wineId", () => {
  it("edits the wine details", async () => {
    const { admin, wine } = await stockedCellar();

    const response = await patchWine(admin.token, admin.inventoryId, wine.id, {
      producer: "New Producer",
      name: "Renamed Reserve",
      vintage: 2020,
      color: "white",
      varietal: "Chardonnay",
      country: "USA",
      region: "Willamette Valley",
      appellation: "Dundee Hills",
      drinkFrom: "2025-03-01",
      drinkBy: "2035-09-30",
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      producer: "New Producer",
      name: "Renamed Reserve",
      vintage: 2020,
      color: "white",
      varietal: "Chardonnay",
      country: "USA",
      region: "Willamette Valley",
      appellation: "Dundee Hills",
      drinkFrom: "2025-03-01",
      drinkBy: "2035-09-30",
      inStockCount: 2,
      avgPrice: 20,
    });

    const detail = await wineDetail(admin.token, admin.inventoryId, wine.id);
    expect(detail.body.wine.name).toBe("Renamed Reserve");
  });

  it("404s for an unknown wine", async () => {
    const { admin } = await stockedCellar();

    const response = await patchWine(admin.token, admin.inventoryId, "00000000-0000-4000-8000-000000000000", {
      producer: "Nobody",
      name: "Nothing",
      color: "red",
      varietal: "Syrah",
    });
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("WINE_NOT_FOUND");
  });

  it("blocks viewers", async () => {
    const { admin, wine } = await stockedCellar();
    const viewer = await memberWithRole(admin, admin.inventoryId, "viewer-wine-edit@example.com", "viewer");

    const response = await patchWine(viewer.token, admin.inventoryId, wine.id, {
      producer: "Nope",
      name: "Nope",
      color: "red",
      varietal: "Syrah",
    });
    expect(response.status).toBe(403);
  });
});

describe("PATCH /api/inventories/:inventoryId/wines/:wineId/purchases/:purchaseId", () => {
  it("corrects the price and recalculates the weighted average", async () => {
    const { admin, wine, purchase } = await stockedCellar();

    const response = await patchPurchase(admin.token, admin.inventoryId, wine.id, purchase.id, {
      purchaseDate: "2025-11-01",
      pricePerBottle: 34.5,
      quantityBought: 2,
      purchaseLocation: "Corner shop",
      notes: "Bought on sale",
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      pricePerBottle: 34.5,
      purchaseDate: "2025-11-01",
      purchaseLocation: "Corner shop",
      notes: "Bought on sale",
    });

    const wines = await listWines(admin.token, admin.inventoryId);
    expect(wines.body[0].avgPrice).toBe(34.5);
  });

  it("404s when the purchase does not belong to the wine", async () => {
    const { admin, wine } = await stockedCellar();

    const response = await patchPurchase(
      admin.token,
      admin.inventoryId,
      wine.id,
      "00000000-0000-4000-8000-000000000000",
      { purchaseDate: "2025-01-01", pricePerBottle: 10, quantityBought: 1 }
    );
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("PURCHASE_NOT_FOUND");
  });
});

describe("consuming with an explicit date/time", () => {
  it("stores the supplied consumedAt and dates the review from it", async () => {
    const { admin, bottles } = await stockedCellar();

    const response = await consumeBottle(admin.token, admin.inventoryId, {
      bottleId: bottles[0].id,
      removalReason: "drank",
      occasionNote: "Saturday dinner",
      consumedAt: "2026-01-02T18:30:00",
      review: { rating: 8, description: "Lovely with duck" },
    });

    expect(response.status).toBe(200);
    expect(new Date(response.body.bottle.consumedAt).getTime()).toBe(
      new Date("2026-01-02T18:30:00").getTime()
    );
    expect(response.body.review).toMatchObject({ rating: 8, reviewDate: "2026-01-02" });
  });

  it("defaults to now when no date is sent", async () => {
    const { admin, bottles } = await stockedCellar();

    const before = Date.now();
    const response = await consumeBottle(admin.token, admin.inventoryId, {
      bottleId: bottles[0].id,
      removalReason: "drank",
    });

    expect(response.status).toBe(200);
    const consumedAt = new Date(response.body.bottle.consumedAt).getTime();
    expect(consumedAt).toBeGreaterThanOrEqual(before - 5_000);
    expect(consumedAt).toBeLessThanOrEqual(Date.now() + 5_000);
  });

  it("rejects a malformed timestamp", async () => {
    const { admin, bottles } = await stockedCellar();

    const response = await consumeBottle(admin.token, admin.inventoryId, {
      bottleId: bottles[0].id,
      removalReason: "drank",
      consumedAt: "last tuesday",
    });

    expect(response.status).toBe(400);
  });
});
