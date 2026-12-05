import { describe, expect, it } from "vitest";
import request from "supertest";
import {
  addBottles,
  app,
  auth,
  bootstrapWithInventory,
  createUnit,
  exportCsv,
  listUnits,
  listWines,
  memberWithRole,
  winePayload,
} from "./helpers.js";

function clearData(token: string, inventoryId: string, body: unknown) {
  return request(app)
    .delete(`/api/inventories/${inventoryId}/danger/data`)
    .set(auth(token))
    .send(body as Record<string, unknown>);
}

/** Small RFC-4180 reader so the exported sheet can be fed straight back into the importer. */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char as string;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += char as string;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  const [header, ...body] = rows.filter((record) => record.some((value) => value.trim() !== ""));
  if (!header) return [];
  return body.map((record) => {
    const mapped: Record<string, string> = {};
    header.forEach((name, position) => {
      mapped[name] = record[position] ?? "";
    });
    return mapped;
  });
}

async function stockedCellar() {
  const admin = await bootstrapWithInventory();
  await createUnit(admin.token, admin.inventoryId, {
    name: "Cellar",
    unitType: "grid",
    gridColumns: [{ columnLabel: "C", rowCount: 20 }],
  });
  await addBottles(admin.token, admin.inventoryId, {
    newWine: winePayload({ drinkFrom: "2020-01-01", drinkBy: "2040-12-31" }),
    pricePerBottle: 25,
    quantityBought: 3,
    slotDisplayCodes: ["C 16", "C 17", "C 18"],
  });
  return admin;
}

describe("DELETE /api/inventories/:inventoryId/danger/data", () => {
  it("clears wines, bottles, purchases, reviews and the layout", async () => {
    const admin = await stockedCellar();

    const response = await clearData(admin.token, admin.inventoryId, { confirm: "Confirm" });
    expect(response.status).toBe(200);
    expect(response.body.cleared).toMatchObject({
      wines: 1,
      bottles: 3,
      purchases: 1,
      storageUnits: 1,
      storageSlots: 20,
    });

    expect((await listWines(admin.token, admin.inventoryId)).body).toEqual([]);
    expect((await listUnits(admin.token, admin.inventoryId)).body).toEqual([]);
  });

  it("keeps the cellar and its members", async () => {
    const admin = await stockedCellar();
    const editor = await memberWithRole(admin, admin.inventoryId, "editor-danger@example.com", "editor");

    await clearData(admin.token, admin.inventoryId, { confirm: "Confirm" });

    const memberships = await request(app)
      .get("/api/inventories")
      .set(auth(editor.token));
    expect(memberships.status).toBe(200);
    expect(memberships.body[0]).toMatchObject({ inventoryId: admin.inventoryId, role: "editor" });
  });

  it("refuses anything but the literal confirmation word", async () => {
    const admin = await stockedCellar();

    for (const body of [{}, { confirm: "confirm" }, { confirm: "yes" }]) {
      const response = await clearData(admin.token, admin.inventoryId, body);
      expect(response.status).toBe(400);
    }

    expect((await listWines(admin.token, admin.inventoryId)).body).toHaveLength(1);
  });

  it("is owner-only", async () => {
    const admin = await stockedCellar();
    const editor = await memberWithRole(admin, admin.inventoryId, "editor-danger2@example.com", "editor");

    const response = await clearData(editor.token, admin.inventoryId, { confirm: "Confirm" });
    expect(response.status).toBe(403);
    expect((await listWines(admin.token, admin.inventoryId)).body).toHaveLength(1);
  });
});

describe("export → clear → import round trip", () => {
  it("recreates the cellar from its own export", async () => {
    const admin = await stockedCellar();

    const exported = await exportCsv(admin.token, admin.inventoryId);
    const rows = parseCsv(exported.text);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      Wine: "Test Producer Test Reserve",
      Producer: "Test Producer",
      Yr: "2019",
      Color: "Red",
      Qty: "3",
      Location: "C 16-18",
      Price: "25.00",
      "Drink From": "2020-01-01",
      "Drink By": "2040-12-31",
    });

    await clearData(admin.token, admin.inventoryId, { confirm: "Confirm" });

    // Clearing wipes the layout too, so rebuild it before re-importing the sheet.
    await createUnit(admin.token, admin.inventoryId, {
      name: "Cellar",
      unitType: "grid",
      gridColumns: [{ columnLabel: "C", rowCount: 20 }],
    });

    const imported = await request(app)
      .post(`/api/inventories/${admin.inventoryId}/import`)
      .set(auth(admin.token))
      .send({ rows, dryRun: false });

    expect(imported.status).toBe(200);
    expect(imported.body).toMatchObject({
      importedWines: 1,
      bottlesCreated: 3,
      unplacedBottles: 0,
    });

    const wines = await listWines(admin.token, admin.inventoryId);
    expect(wines.body).toHaveLength(1);
    expect(wines.body[0]).toMatchObject({
      producer: "Test Producer",
      name: "Test Reserve",
      inStockCount: 3,
      drinkFrom: "2020-01-01",
      drinkBy: "2040-12-31",
    });
    expect([...wines.body[0].slotBadges].sort()).toEqual(["C 16", "C 17", "C 18"]);
  });
});
