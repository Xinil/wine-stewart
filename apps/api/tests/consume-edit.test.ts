import { describe, expect, it } from "vitest";
import request from "supertest";
import {
  addBottles,
  app,
  auth,
  bootstrapWithInventory,
  consumeBottle,
  memberWithRole,
  winePayload,
  wineDetail,
} from "./helpers.js";

async function consumedBottle(token: string, inventoryId: string) {
  const added = await addBottles(token, inventoryId, {
    newWine: winePayload({ name: "Redated Reserve" }),
    pricePerBottle: 20,
    quantityBought: 1,
    slotDisplayCodes: [],
  });
  expect(added.status).toBe(201);
  const bottleId = added.body.bottles[0].id as string;
  const wineId = added.body.wine.id as string;

  const consumed = await consumeBottle(token, inventoryId, {
    bottleId,
    removalReason: "drank",
    consumedAt: "2026-02-02T20:00:00",
  });
  expect(consumed.status).toBe(200);
  return { bottleId, wineId };
}

describe("PATCH /bottles/:bottleId (consumed date)", () => {
  it("re-dates a consumed bottle so history stays chronological", async () => {
    const admin = await bootstrapWithInventory();
    const { bottleId, wineId } = await consumedBottle(admin.token, admin.inventoryId);

    const response = await request(app)
      .patch(`/api/inventories/${admin.inventoryId}/bottles/${bottleId}`)
      .set(auth(admin.token))
      .send({ consumedAt: "2025-11-14T19:30:00" });

    expect(response.status).toBe(200);
    // Stored as an instant; compare the local calendar day the user picked.
    expect(new Date(response.body.consumedAt).toLocaleDateString("en-CA")).toBe("2025-11-14");

    const detail = await wineDetail(admin.token, admin.inventoryId, wineId);
    const bottle = detail.body.bottles.find((entry: { id: string }) => entry.id === bottleId);
    expect(new Date(bottle.consumedAt).toLocaleDateString("en-CA")).toBe("2025-11-14");
  });

  it("refuses bottles that are still in stock", async () => {
    const admin = await bootstrapWithInventory();
    const added = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload({ name: "Still Here" }),
      pricePerBottle: 15,
      quantityBought: 1,
      slotDisplayCodes: [],
    });

    const response = await request(app)
      .patch(`/api/inventories/${admin.inventoryId}/bottles/${added.body.bottles[0].id}`)
      .set(auth(admin.token))
      .send({ consumedAt: "2025-01-01T12:00:00" });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("BOTTLE_NOT_CONSUMED");
  });

  it("is closed to viewers", async () => {
    const admin = await bootstrapWithInventory();
    const { bottleId } = await consumedBottle(admin.token, admin.inventoryId);
    const viewer = await memberWithRole(admin, admin.inventoryId, "viewer-date@example.com", "viewer");

    const response = await request(app)
      .patch(`/api/inventories/${admin.inventoryId}/bottles/${bottleId}`)
      .set(auth(viewer.token))
      .send({ consumedAt: "2025-01-01T12:00:00" });

    expect(response.status).toBe(403);
  });
});
