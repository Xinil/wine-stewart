import { describe, expect, it } from "vitest";
import {
  addBottles,
  bootstrapWithInventory,
  consumeBottle,
  createInvitedUser,
  createUnit,
  exportCsv,
  getSummary,
  memberWithRole,
  postReview,
  wineDetail,
  winePayload,
} from "./helpers.js";

async function stockedCellar() {
  const admin = await bootstrapWithInventory();
  const unit = await createUnit(admin.token, admin.inventoryId, {
    name: "Cellar",
    unitType: "grid",
    gridColumns: [{ columnLabel: "K", rowCount: 4 }],
  });
  if (unit.status !== 201) throw new Error(`unit setup failed: ${JSON.stringify(unit.body)}`);

  const red = await addBottles(admin.token, admin.inventoryId, {
    newWine: winePayload(),
    pricePerBottle: 10,
    quantityBought: 2,
    slotDisplayCodes: ["K 1", "K 2"],
  });
  const white = await addBottles(admin.token, admin.inventoryId, {
    newWine: winePayload({
      producer: "Other Producer",
      name: "Test White",
      color: "white",
      varietal: "Chardonnay",
      drinkFrom: null,
      drinkBy: null,
    }),
    pricePerBottle: 40,
    quantityBought: 1,
    slotDisplayCodes: ["K 3"],
  });

  if (red.status !== 201 || white.status !== 201) throw new Error("stocking failed");

  return {
    admin,
    redWineId: red.body.wine.id as string,
    whiteWineId: white.body.wine.id as string,
  };
}

describe("POST /api/inventories/:inventoryId/reviews", () => {
  it("lets a viewer write their own review and shows it to others as shared", async () => {
    const { admin, redWineId } = await stockedCellar();
    const viewer = await memberWithRole(admin, admin.inventoryId, "reviewer@example.com", "viewer");

    const created = await postReview(viewer.token, admin.inventoryId, {
      wineId: redWineId,
      rating: 8,
      description: "Bright fruit",
    });

    expect(created.status).toBe(201);
    expect(created.body.userId).toBe(viewer.user.id);
    expect(created.body.rating).toBe(8);

    const viewerDetail = await wineDetail(viewer.token, admin.inventoryId, redWineId);
    expect(viewerDetail.body.reviews.mine).toHaveLength(1);
    expect(viewerDetail.body.reviews.shared).toHaveLength(0);

    const adminDetail = await wineDetail(admin.token, admin.inventoryId, redWineId);
    expect(adminDetail.body.reviews.mine).toHaveLength(0);
    expect(adminDetail.body.reviews.shared).toHaveLength(1);
  });

  it("updates a reviewer's existing review instead of duplicating it", async () => {
    const { admin, redWineId } = await stockedCellar();
    const viewer = await memberWithRole(admin, admin.inventoryId, "upsert@example.com", "viewer");

    const first = await postReview(viewer.token, admin.inventoryId, {
      wineId: redWineId,
      rating: 7,
      description: "Good",
    });
    const second = await postReview(viewer.token, admin.inventoryId, {
      wineId: redWineId,
      rating: 9,
      description: "Better after air",
    });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(second.body.rating).toBe(9);
    expect(second.body.description).toBe("Better after air");

    const detail = await wineDetail(viewer.token, admin.inventoryId, redWineId);
    expect(detail.body.reviews.mine).toHaveLength(1);
    expect(detail.body.wine.myRating).toBe(9);
  });

  it("averages shared ratings across members", async () => {
    const { admin, redWineId } = await stockedCellar();
    const viewer = await memberWithRole(admin, admin.inventoryId, "average@example.com", "viewer");

    await postReview(viewer.token, admin.inventoryId, { wineId: redWineId, rating: 8 });
    await postReview(admin.token, admin.inventoryId, { wineId: redWineId, rating: 10 });

    const detail = await wineDetail(admin.token, admin.inventoryId, redWineId);
    expect(detail.body.wine.myRating).toBe(10);
    expect(detail.body.wine.sharedAvgRating).toBe(9);
  });

  it("rejects ratings outside 1-10", async () => {
    const { admin, redWineId } = await stockedCellar();

    const zero = await postReview(admin.token, admin.inventoryId, { wineId: redWineId, rating: 0 });
    expect(zero.status).toBe(400);
    expect(zero.body.error.code).toBe("VALIDATION_ERROR");

    const eleven = await postReview(admin.token, admin.inventoryId, { wineId: redWineId, rating: 11 });
    expect(eleven.status).toBe(400);
  });

  it("404s for a wine in another inventory and 403s for non-members", async () => {
    const { admin, redWineId } = await stockedCellar();
    const outsider = await createInvitedUser(admin.token, "outsider-review@example.com");

    const forbidden = await postReview(outsider.token, admin.inventoryId, {
      wineId: redWineId,
      rating: 5,
    });
    expect(forbidden.status).toBe(403);

    const missingWine = await postReview(admin.token, admin.inventoryId, {
      wineId: "00000000-0000-4000-8000-000000000000",
      rating: 5,
    });
    expect(missingWine.status).toBe(404);
    expect(missingWine.body.error.code).toBe("WINE_NOT_FOUND");
  });
});

describe("GET /api/inventories/:inventoryId/summary", () => {
  it("computes valuation, counts, colors, units and drinking windows", async () => {
    const { admin } = await stockedCellar();
    const currentYear = new Date().getFullYear();

    const response = await getSummary(admin.token, admin.inventoryId);

    expect(response.status).toBe(200);
    expect(response.body.valuation.total).toBe(60);
    expect(response.body.valuation.bottleCount).toBe(3);
    expect(response.body.counts).toMatchObject({ inStock: 3, ordered: 0, consumed: 0 });
    expect(response.body.byColor).toEqual(
      expect.arrayContaining([
        { color: "red", count: 2 },
        { color: "white", count: 1 },
      ])
    );
    expect(response.body.byUnit).toEqual([{ storageUnitId: expect.any(String), unitName: "Cellar", count: 3 }]);
    // The white wine has no drinking window, so it counts as ready too.
    expect(response.body.drinkingWindow).toEqual({
      ready: 3,
      tooYoung: 0,
      pastPeak: 0,
      unknown: 0,
      currentYear,
    });
    expect(response.body.recentActivity.length).toBeGreaterThanOrEqual(3);
    expect(response.body.recentActivity[0].type).toBe("bottle_added");
  });

  it("reflects consumption in the summary", async () => {
    const { admin, redWineId } = await stockedCellar();

    const detail = await wineDetail(admin.token, admin.inventoryId, redWineId);
    const bottleId = detail.body.bottles.find(
      (bottle: { status: string }) => bottle.status === "in_stock"
    ).id;

    const consumed = await consumeBottle(admin.token, admin.inventoryId, {
      bottleId,
      review: { rating: 9, description: "Excellent" },
    });
    expect(consumed.status).toBe(200);

    const response = await getSummary(admin.token, admin.inventoryId);
    expect(response.body.counts).toMatchObject({ inStock: 2, consumed: 1 });
    expect(response.body.valuation.total).toBe(50);
    expect(response.body.recentActivity.some((item: { type: string }) => item.type === "bottle_consumed")).toBe(true);
    expect(response.body.recentActivity.some((item: { type: string }) => item.type === "review")).toBe(true);
  });

  it("lets viewers read the dashboard", async () => {
    const { admin } = await stockedCellar();
    const viewer = await memberWithRole(admin, admin.inventoryId, "viewer-summary@example.com", "viewer");

    const response = await getSummary(viewer.token, admin.inventoryId);
    expect(response.status).toBe(200);
    expect(response.body.counts.inStock).toBe(3);
  });
});

describe("GET /api/inventories/:inventoryId/export.csv", () => {
  it("exports one CSV row per bottle with a header", async () => {
    const { admin } = await stockedCellar();

    const response = await exportCsv(admin.token, admin.inventoryId);
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/csv");
    expect(response.headers["content-disposition"]).toContain("attachment");

    const lines = response.text.trim().split("\n");
    expect(lines[0]).toContain("bottle_id");
    expect(lines[0]).toContain("price_per_bottle");
    expect(lines).toHaveLength(4);
    expect(response.text).toContain("K 1");
    expect(response.text).toContain("Test Producer");
  });

  it("escapes commas and quotes in wine names", async () => {
    const admin = await bootstrapWithInventory();
    await createUnit(admin.token, admin.inventoryId, {
      name: "Cellar",
      unitType: "grid",
      gridColumns: [{ columnLabel: "K", rowCount: 1 }],
    });
    await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload({ name: 'Reserve, "Special" Edition' }),
      pricePerBottle: 30,
      quantityBought: 1,
      slotDisplayCodes: ["K 1"],
    });

    const response = await exportCsv(admin.token, admin.inventoryId);
    expect(response.text).toContain('"Reserve, ""Special"" Edition"');
  });

  it("blocks non-members from exporting", async () => {
    const { admin } = await stockedCellar();
    const outsider = await createInvitedUser(admin.token, "outsider-csv@example.com");

    const response = await exportCsv(outsider.token, admin.inventoryId);
    expect(response.status).toBe(403);
  });
});
