import { describe, expect, it } from "vitest";
import request from "supertest";
import {
  addBottles,
  app,
  auth,
  bootstrapWithInventory,
  createInvitedUser,
  createUnit,
  listUnits,
  memberWithRole,
  winePayload,
} from "./helpers.js";

function codes(body: { slots: { displayCode: string }[] }): string[] {
  return body.slots.map((slot) => slot.displayCode);
}

describe("POST /api/inventories/:inventoryId/storage-units", () => {
  it("generates clean codes for a ragged grid", async () => {
    const admin = await bootstrapWithInventory();

    const response = await createUnit(admin.token, admin.inventoryId, {
      name: "Cellar Wall",
      unitType: "grid",
      gridColumns: [
        { columnLabel: "K", rowCount: 3 },
        { columnLabel: "L", rowCount: 2 },
      ],
    });

    expect(response.status).toBe(201);
    expect(codes(response.body)).toEqual(["K 1", "K 2", "K 3", "L 1", "L 2"]);
    expect(response.body.slots[0]).toMatchObject({
      coordPrimary: "K",
      coordSecondary: 1,
      depthPosition: null,
      capacity: 1,
      inStockCount: 0,
    });
    expect(response.body.slots[4]).toMatchObject({ coordPrimary: "L", coordSecondary: 2 });
  });

  it("generates front-to-back shelf codes", async () => {
    const admin = await bootstrapWithInventory();

    const response = await createUnit(admin.token, admin.inventoryId, {
      name: "Fridge",
      unitType: "shelf_depth",
      shelves: [{ shelfLabel: "S1", positions: 3 }],
    });

    expect(response.status).toBe(201);
    expect(codes(response.body)).toEqual(["S1-P1", "S1-P2", "S1-P3"]);
    expect(response.body.slots[2]).toMatchObject({
      coordPrimary: "S1",
      coordSecondary: null,
      depthPosition: 3,
      capacity: 1,
    });
  });

  it("creates a single bulk slot for a loose shelf", async () => {
    const admin = await bootstrapWithInventory();

    const response = await createUnit(admin.token, admin.inventoryId, {
      name: "Loose Bin",
      unitType: "unstructured",
      shelves: [{ shelfLabel: "Bin A", bulkCapacity: 12 }],
    });

    expect(response.status).toBe(201);
    expect(codes(response.body)).toEqual(["Bin A"]);
    expect(response.body.slots[0]).toMatchObject({
      capacity: 12,
      depthPosition: null,
      coordSecondary: null,
    });
  });

  it("applies an explicit short prefix", async () => {
    const admin = await bootstrapWithInventory();

    const response = await createUnit(admin.token, admin.inventoryId, {
      name: "Fridge",
      shortPrefix: "Fridge",
      unitType: "shelf_depth",
      shelves: [{ shelfLabel: "S1", positions: 2 }],
    });

    expect(codes(response.body)).toEqual(["Fridge S1-P1", "Fridge S1-P2"]);
  });

  it("auto-prefixes with the unit name when clean codes would collide", async () => {
    const admin = await bootstrapWithInventory();

    const first = await createUnit(admin.token, admin.inventoryId, {
      name: "Wall A",
      unitType: "grid",
      gridColumns: [{ columnLabel: "K", rowCount: 2 }],
    });
    expect(codes(first.body)).toEqual(["K 1", "K 2"]);

    const second = await createUnit(admin.token, admin.inventoryId, {
      name: "Overflow",
      unitType: "grid",
      gridColumns: [{ columnLabel: "K", rowCount: 2 }],
    });

    expect(second.status).toBe(201);
    expect(codes(second.body)).toEqual(["Overflow K 1", "Overflow K 2"]);
  });

  it("rejects a prefix that would duplicate an existing code", async () => {
    const admin = await bootstrapWithInventory();

    const body = {
      name: "Fridge One",
      shortPrefix: "Fridge",
      unitType: "shelf_depth",
      shelves: [{ shelfLabel: "S1", positions: 1 }],
    };
    const first = await createUnit(admin.token, admin.inventoryId, body);
    expect(first.status).toBe(201);

    const duplicate = await createUnit(admin.token, admin.inventoryId, {
      ...body,
      name: "Fridge Two",
    });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("SLOT_CODE_CONFLICT");
    expect(duplicate.body.error.details.displayCode).toBe("Fridge S1-P1");
  });

  it("rejects grids without columns and shelves without a layout", async () => {
    const admin = await bootstrapWithInventory();

    const grid = await createUnit(admin.token, admin.inventoryId, {
      name: "Empty Grid",
      unitType: "grid",
    });
    expect(grid.status).toBe(400);
    expect(grid.body.error.code).toBe("VALIDATION_ERROR");

    const shelf = await createUnit(admin.token, admin.inventoryId, {
      name: "Bare Shelf",
      unitType: "shelf_depth",
      shelves: [{ shelfLabel: "S1" }],
    });
    expect(shelf.status).toBe(400);
  });

  it("rejects a shelf that mixes positions and bulk capacity", async () => {
    const admin = await bootstrapWithInventory();

    const response = await createUnit(admin.token, admin.inventoryId, {
      name: "Confused Shelf",
      unitType: "shelf_depth",
      shelves: [{ shelfLabel: "S1", positions: 2, bulkCapacity: 4 }],
    });

    expect(response.status).toBe(400);
  });

  it("rejects duplicate column labels", async () => {
    const admin = await bootstrapWithInventory();

    const response = await createUnit(admin.token, admin.inventoryId, {
      name: "Duplicated",
      unitType: "grid",
      gridColumns: [
        { columnLabel: "K", rowCount: 2 },
        { columnLabel: "k", rowCount: 2 },
      ],
    });

    expect(response.status).toBe(400);
  });

  it("lets editors build storage but not viewers", async () => {
    const admin = await bootstrapWithInventory();
    const editor = await memberWithRole(admin, admin.inventoryId, "editor-storage@example.com", "editor");
    const viewer = await memberWithRole(admin, admin.inventoryId, "viewer-storage@example.com", "viewer");

    const body = {
      name: "Editor Grid",
      unitType: "grid",
      gridColumns: [{ columnLabel: "E", rowCount: 2 }],
    };

    const editorResponse = await createUnit(editor.token, admin.inventoryId, body);
    expect(editorResponse.status).toBe(201);

    const viewerResponse = await createUnit(viewer.token, admin.inventoryId, body);
    expect(viewerResponse.status).toBe(403);
  });
});

describe("GET /api/inventories/:inventoryId/storage-units", () => {
  it("returns units with live in-stock counts", async () => {
    const admin = await bootstrapWithInventory();
    const unit = await createUnit(admin.token, admin.inventoryId, {
      name: "Cellar",
      unitType: "grid",
      gridColumns: [{ columnLabel: "K", rowCount: 2 }],
    });
    expect(unit.status).toBe(201);

    const added = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload(),
      pricePerBottle: 20,
      quantityBought: 1,
      slotDisplayCodes: ["K 2"],
    });
    expect(added.status).toBe(201);

    const list = await listUnits(admin.token, admin.inventoryId);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].slots).toHaveLength(2);
    expect(list.body[0].slots[0]).toMatchObject({ displayCode: "K 1", inStockCount: 0 });
    expect(list.body[0].slots[1]).toMatchObject({ displayCode: "K 2", inStockCount: 1 });
  });

  it("lets a viewer read storage but not change it", async () => {
    const admin = await bootstrapWithInventory();
    const viewer = await memberWithRole(admin, admin.inventoryId, "viewer-read@example.com", "viewer");
    await createUnit(admin.token, admin.inventoryId, {
      name: "Cellar",
      unitType: "grid",
      gridColumns: [{ columnLabel: "K", rowCount: 1 }],
    });

    const list = await listUnits(viewer.token, admin.inventoryId);
    expect(list.status).toBe(200);
    expect(list.body[0].slots[0].displayCode).toBe("K 1");
  });

  it("403s for non-members and 404s for missing inventories", async () => {
    const admin = await bootstrapWithInventory();
    const outsider = await createInvitedUser(admin.token, "outsider@example.com");

    const forbidden = await listUnits(outsider.token, admin.inventoryId);
    expect(forbidden.status).toBe(403);

    const missing = await request(app)
      .get("/api/inventories/00000000-0000-4000-8000-000000000000/storage-units")
      .set(auth(admin.token));
    expect(missing.status).toBe(404);
  });
});

describe("API prefix", () => {
  it("serves health under /api and nothing at the old root path", async () => {
    const apiHealth = await request(app).get("/api/health");
    expect(apiHealth.status).toBe(200);
    expect(apiHealth.body.status).toBe("ok");

    const rootHealth = await request(app).get("/health");
    expect(rootHealth.status).toBe(404);
  });
});
