import { describe, expect, it } from "vitest";
import request from "supertest";
import {
  app,
  auth,
  bootstrapWithInventory,
  createUnit,
  listWines,
  memberWithRole,
  wineDetail,
} from "./helpers.js";

type Cell = string;
type Row = Record<string, Cell>;

const HEADERS = ["Wine", "Yr", "Color", "Master Varietal", "Qty", "Location"];

function row(
  wine: string,
  yr: string,
  color: string,
  varietal: string,
  qty: string,
  location: string
): Row {
  return {
    Wine: wine,
    Yr: yr,
    Color: color,
    "Master Varietal": varietal,
    Qty: qty,
    Location: location,
  };
}

async function gridUnit(inventoryToken: string, inventoryId: string, letters: string[], rows = 20) {
  return createUnit(inventoryToken, inventoryId, {
    name: "Main Cellar",
    unitType: "grid",
    gridColumns: letters.map((columnLabel) => ({ columnLabel, rowCount: rows })),
  });
}

function importWines(
  token: string,
  inventoryId: string,
  rows: Row[],
  options: { dryRun?: boolean; producerSplit?: "whole" | "firstWord" } = {}
) {
  return request(app)
    .post(`/api/inventories/${inventoryId}/import`)
    .set(auth(token))
    .send({ rows, ...options });
}

const letters = (count: number) =>
  Array.from({ length: count }, (_, index) => String.fromCharCode(65 + index));

describe("POST /api/inventories/:inventoryId/import", () => {
  it("maps a sheet without writing on a dry run", async () => {
    const admin = await bootstrapWithInventory();
    await gridUnit(admin.token, admin.inventoryId, letters(6));

    const response = await importWines(
      admin.token,
      admin.inventoryId,
      [
        row("Cellar Test Pinot Noir", "2022", "Red", "Pinot Noir", "2", "C 6-7"),
        row("Cellar Test Chardonnay", "NA", "White", "Chardonnay", "1", ""),
        row("", "", "", "Total Wines", "3", ""),
      ],
      { dryRun: true }
    );

    expect(response.status).toBe(200);
    expect(response.body.dryRun).toBe(true);
    expect(response.body.totalRows).toBe(3);
    expect(response.body.skippedRows).toBe(1);
    expect(response.body.importedWines).toBe(2);
    expect(response.body.bottlesCreated).toBe(3);

    const [pinot, chardonnay] = response.body.preview;
    expect(pinot).toMatchObject({
      producer: "",
      name: "Cellar Test Pinot Noir",
      vintage: 2022,
      color: "red",
      quantity: 2,
      slotCodes: ["C 6", "C 7"],
      unplaced: 0,
    });
    expect(chardonnay.vintage).toBeNull();
    expect(chardonnay.unplaced).toBe(1);

    const wines = await listWines(admin.token, admin.inventoryId);
    expect(wines.body).toEqual([]);
  });

  it("imports wines, purchases and bottles, then matches them on a re-run", async () => {
    const admin = await bootstrapWithInventory();
    await gridUnit(admin.token, admin.inventoryId, letters(6));

    const rows = [
      row("Cellar Test Pinot Noir", "2022", "Red", "Pinot Noir", "2", "C 6-7"),
      row("Cellar Test Chardonnay", "NA", "White", "Chardonnay", "1", ""),
    ];

    const first = await importWines(admin.token, admin.inventoryId, rows, {
      producerSplit: "firstWord",
    });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      importedWines: 2,
      matchedWines: 0,
      purchasesCreated: 2,
      bottlesCreated: 3,
      unplacedBottles: 1,
    });

    const wines = await listWines(admin.token, admin.inventoryId);
    expect(wines.body).toHaveLength(2);
    const pinot = wines.body.find((wine: { name: string }) => wine.name === "Test Pinot Noir");
    expect(pinot.slotBadges.sort()).toEqual(["C 6", "C 7"]);

    const detail = await wineDetail(admin.token, admin.inventoryId, pinot.id);
    expect(detail.body.wine.inStockCount).toBe(2);
    expect(detail.body.bottles.map((bottle: { slotDisplayCode: string }) => bottle.slotDisplayCode).sort()).toEqual([
      "C 6",
      "C 7",
    ]);

    const second = await importWines(admin.token, admin.inventoryId, rows, {
      producerSplit: "firstWord",
    });
    expect(second.body).toMatchObject({ importedWines: 0, matchedWines: 2, bottlesCreated: 3 });

    const after = await wineDetail(admin.token, admin.inventoryId, pinot.id);
    expect(after.body.wine.inStockCount).toBe(4);
  });

  it("expands ranges and multi-location cells", async () => {
    const admin = await bootstrapWithInventory();
    await gridUnit(admin.token, admin.inventoryId, letters(12));

    const response = await importWines(admin.token, admin.inventoryId, [
      row("Cellar Test Range Red", "2021", "Red", "Syrah", "4", "H 9, 11-13"),
      row("Cellar Test Split Red", "2021", "Red", "Syrah", "2", "K 4; C 2"),
    ]);

    expect(response.status).toBe(200);
    expect(response.body.preview[0].slotCodes).toEqual(["H 9", "H 11", "H 12", "H 13"]);
    expect(response.body.preview[1].slotCodes).toEqual(["K 4", "C 2"]);
    expect(response.body.unplacedBottles).toBe(0);
  });

  it("leaves bottles unplaced when a slot is full or unknown", async () => {
    const admin = await bootstrapWithInventory();
    await gridUnit(admin.token, admin.inventoryId, ["A"], 1);

    const response = await importWines(admin.token, admin.inventoryId, [
      row("Cellar Test Overflow", "2023", "Red", "Merlot", "1", "A 1"),
      row("Cellar Test Second Bottle", "2023", "Red", "Merlot", "1", "A 1"),
      row("Cellar Test Fridge", "2023", "White", "Riesling", "1", "Fridge on 5"),
    ]);

    expect(response.status).toBe(200);
    expect(response.body.preview[0].slotCodes).toEqual(["A 1"]);
    expect(response.body.preview[1].slotCodes).toEqual([]);
    expect(response.body.preview[1].warnings.join(" ")).toMatch(/full/i);
    expect(response.body.preview[2].warnings.join(" ")).toMatch(/not a slot/i);
    expect(response.body.unplacedBottles).toBe(2);
    expect(response.body.unknownLocations).toEqual([{ location: "Fridge on 5", count: 1 }]);
  });

  it("keeps zero-quantity wines without creating bottles", async () => {
    const admin = await bootstrapWithInventory();
    const response = await importWines(admin.token, admin.inventoryId, [
      row("Cellar Test Ghost", "2016", "Red", "Pinot Noir", "0", ""),
    ]);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ importedWines: 1, bottlesCreated: 0, purchasesCreated: 0 });

    const wines = await listWines(admin.token, admin.inventoryId);
    expect(wines.body).toHaveLength(1);
    expect(wines.body[0].inStockCount).toBe(0);
  });

  it("reads bottle sizes out of the wine name", async () => {
    const admin = await bootstrapWithInventory();
    await importWines(
      admin.token,
      admin.inventoryId,
      [row("Cellar Test Grigio - 375 ml", "2024", "White", "Pinot Grigio", "1", "")],
      { producerSplit: "firstWord" }
    );

    const wines = await listWines(admin.token, admin.inventoryId);
    expect(wines.body[0].name).toBe("Test Grigio");
    const detail = await wineDetail(admin.token, admin.inventoryId, wines.body[0].id);
    expect(detail.body.bottles[0].sizeMl).toBe(375);
  });

  it("rejects a sheet with no wine column", async () => {
    const admin = await bootstrapWithInventory();
    const response = await importWines(admin.token, admin.inventoryId, [
      { Foo: "bar", Qty: "1" },
      { Foo: "baz", Qty: "2" },
    ]);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("IMPORT_HEADERS_MISSING");
  });

  it("blocks viewers", async () => {
    const admin = await bootstrapWithInventory();
    const viewer = await memberWithRole(admin, admin.inventoryId, "viewer-import@example.com", "viewer");

    const response = await importWines(viewer.token, admin.inventoryId, [
      row("Cellar Test Viewer", "2024", "Red", "Merlot", "1", ""),
    ]);

    expect(response.status).toBe(403);
  });
});

describe("fridge location aliases", () => {
  async function fridgeUnit(admin: { token: string; inventoryId: string }) {
    const response = await createUnit(admin.token, admin.inventoryId, {
      name: "Fridge",
      shortPrefix: "Fridge -",
      unitType: "unstructured",
      shelves: [
        { shelfLabel: "Shelf 1", bulkCapacity: 20 },
        { shelfLabel: "Shelf 2", bulkCapacity: 20 },
        { shelfLabel: "Shelf 3", bulkCapacity: 20 },
        { shelfLabel: "Shelf 4", bulkCapacity: 20 },
        { shelfLabel: "Shelf 5", bulkCapacity: 20 },
        { shelfLabel: "Bottom", bulkCapacity: 20 },
      ],
    });
    if (response.status !== 201) throw new Error(JSON.stringify(response.body));
    return response.body;
  }

  it("maps every spelling of a fridge location onto the real code", async () => {
    const admin = await bootstrapWithInventory();
    await fridgeUnit(admin);

    const response = await importWines(admin.token, admin.inventoryId, [
      row("Alias On", "2024", "White", "Chardonnay", "1", "Fridge on 3"),
      row("Alias On Glued", "2024", "White", "Chardonnay", "1", "Fridgeon bottom"),
      row("Alias Caps", "2024", "White", "Chardonnay", "1", "FRIDGEON 3"),
      row("Alias Dash Bottom", "2024", "White", "Chardonnay", "1", "Fridge - bottom"),
      row("Alias Dash Number", "2024", "White", "Chardonnay", "1", "FRIDGE - 3"),
      row("Alias Dash Five", "2024", "White", "Chardonnay", "1", "Fridge - 5"),
      row("Alias Shelf Word", "2024", "White", "Chardonnay", "1", "Fridge on Shelf 1"),
      row("Alias Range", "2024", "White", "Chardonnay", "2", "Fridge on 1-2"),
    ]);

    expect(response.status).toBe(200);
    const slotsByWine = Object.fromEntries(
      response.body.preview.map((entry: { name: string; slotCodes: string[] }) => [
        entry.name,
        entry.slotCodes,
      ])
    );
    expect(slotsByWine["Alias On"]).toEqual(["Fridge - Shelf 3"]);
    expect(slotsByWine["Alias On Glued"]).toEqual(["Fridge - Bottom"]);
    expect(slotsByWine["Alias Caps"]).toEqual(["Fridge - Shelf 3"]);
    expect(slotsByWine["Alias Dash Bottom"]).toEqual(["Fridge - Bottom"]);
    expect(slotsByWine["Alias Dash Number"]).toEqual(["Fridge - Shelf 3"]);
    expect(slotsByWine["Alias Dash Five"]).toEqual(["Fridge - Shelf 5"]);
    expect(slotsByWine["Alias Shelf Word"]).toEqual(["Fridge - Shelf 1"]);
    expect(slotsByWine["Alias Range"]).toEqual(["Fridge - Shelf 1", "Fridge - Shelf 2"]);
    expect(response.body.unknownLocations).toEqual([]);
    expect(response.body.unplacedBottles).toBe(0);
  });

  it("also works when the unit stores bare shelf numbers", async () => {
    const admin = await bootstrapWithInventory();
    const unit = await createUnit(admin.token, admin.inventoryId, {
      name: "Fridge",
      unitType: "unstructured",
      shelves: [
        { shelfLabel: "3", bulkCapacity: 20 },
        { shelfLabel: "5", bulkCapacity: 20 },
        { shelfLabel: "bottom", bulkCapacity: 20 },
      ],
    });
    expect(unit.status).toBe(201);

    const response = await importWines(admin.token, admin.inventoryId, [
      row("Bare Bottom", "2024", "White", "Chardonnay", "1", "Fridge - bottom"),
      row("Bare Three", "2024", "White", "Chardonnay", "1", "FRIDGE - 3"),
    ]);

    expect(response.body.preview[0].slotCodes).toHaveLength(1);
    expect(response.body.preview[1].slotCodes).toHaveLength(1);
    expect(response.body.unplacedBottles).toBe(0);
    expect(response.body.unknownLocations).toEqual([]);
  });


  it("spreads bottles across the positions of one bottom shelf", async () => {
    const admin = await bootstrapWithInventory();
    const unit = await createUnit(admin.token, admin.inventoryId, {
      name: "Fridge",
      shortPrefix: "Fridge -",
      unitType: "shelf_depth",
      shelves: [{ shelfLabel: "Bottom", positions: 3 }],
    });
    expect(unit.status).toBe(201);
    expect(unit.body.slots.map((slot: { displayCode: string }) => slot.displayCode)).toEqual([
      "Fridge - Bottom-P1",
      "Fridge - Bottom-P2",
      "Fridge - Bottom-P3",
    ]);

    const response = await importWines(admin.token, admin.inventoryId, [
      row("Positions Test", "2024", "White", "Chardonnay", "3", "Fridge - bottom"),
    ]);

    expect(response.status).toBe(200);
    expect(response.body.preview[0].slotCodes.sort()).toEqual([
      "Fridge - Bottom-P1",
      "Fridge - Bottom-P2",
      "Fridge - Bottom-P3",
    ]);
    expect(response.body.unplacedBottles).toBe(0);
  });

  it("leaves genuinely unknown shelves unplaced", async () => {
    const admin = await bootstrapWithInventory();
    await fridgeUnit(admin);

    const response = await importWines(admin.token, admin.inventoryId, [
      row("Alias Missing", "2024", "White", "Chardonnay", "1", "Fridge on 9"),
    ]);

    expect(response.body.preview[0].slotCodes).toEqual([]);
    expect(response.body.unknownLocations).toEqual([{ location: "Fridge on 9", count: 1 }]);
  });
});
