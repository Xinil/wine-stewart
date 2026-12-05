import { describe, expect, it } from "vitest";
import {
  addBottles,
  bootstrapWithInventory,
  memberWithRole,
  wineDetail,
  winePayload,
} from "./helpers.js";

describe("add bottles with consumeNow", () => {
  it("logs a purchase that was drunk straight away, with a review", async () => {
    const admin = await bootstrapWithInventory();

    const response = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload({ drinkFrom: null, drinkBy: null }),
      pricePerBottle: 32,
      quantityBought: 1,
      consumeNow: {
        removalReason: "drank",
        occasionNote: "Opened at the tasting counter",
        review: { rating: 9, description: "Bright cherry, long finish" },
      },
    });

    expect(response.status).toBe(201);
    expect(response.body.bottles).toHaveLength(1);
    expect(response.body.bottles[0]).toMatchObject({
      status: "consumed",
      slotDisplayCode: null,
      removalReason: "drank",
      occasionNote: "Opened at the tasting counter",
    });
    expect(response.body.bottles[0].consumedAt).toBeTruthy();
    expect(response.body.review).toMatchObject({ rating: 9 });

    const detail = await wineDetail(admin.token, admin.inventoryId, response.body.wine.id);
    expect(detail.body.wine.inStockCount).toBe(0);
    expect(detail.body.wine.consumedCount).toBe(1);
    expect(detail.body.wine.myRating).toBe(9);
    expect(detail.body.reviews.mine[0]).toMatchObject({ rating: 9, description: "Bright cherry, long finish" });
    expect(detail.body.purchases).toHaveLength(1);
  });

  it("rejects a slot code on a bottle that is drunk immediately", async () => {
    const admin = await bootstrapWithInventory();

    const response = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 20,
      quantityBought: 1,
      slotDisplayCodes: ["A 1"],
      consumeNow: { removalReason: "drank" },
    });

    expect(response.status).toBe(400);
    expect(JSON.stringify(response.body.error.details)).toContain("slotDisplayCodes");
  });

  it("rejects consuming bottles that are only ordered", async () => {
    const admin = await bootstrapWithInventory();

    const response = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 20,
      quantityBought: 1,
      status: "ordered",
      consumeNow: { removalReason: "drank" },
    });

    expect(response.status).toBe(400);
  });

  it("blocks viewers from logging a drink", async () => {
    const admin = await bootstrapWithInventory();
    const viewer = await memberWithRole(admin, admin.inventoryId, "viewer-consume-now@example.com", "viewer");

    const response = await addBottles(viewer.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 20,
      quantityBought: 1,
      consumeNow: { removalReason: "drank" },
    });

    expect(response.status).toBe(403);
  });
});
