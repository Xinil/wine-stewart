import { Router, type Router as ExpressRouter } from "express";
import {
  AddPurchaseAndBottlesSchema,
  CreateWineSchema,
  UpdateWineSchema,
} from "@wine-stewart/shared";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { bottles, wines } from "../db/schema.js";
import { ApiError } from "../http/errors.js";
import { uuidParam } from "../http/params.js";
import { bodyOf, validateBody } from "../http/validate.js";
import { apiInventory, requireApiToken } from "../middleware/api-token.js";
import { listStorageUnits } from "../services/storage.js";
import { addBottles, getWineDetail, listWines, updateWine } from "../services/wines.js";

export const extRouter: ExpressRouter = Router();

extRouter.use(requireApiToken);

/** Stable key for duplicate detection: producer + name + vintage, case/space insensitive. */
function wineKey(producer: string, name: string, vintage: number | null | undefined): string {
  const clean = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
  return `${clean(producer)}|${clean(name)}|${vintage ?? "nv"}`;
}

async function findWineByKey(inventoryId: string, producer: string, name: string, vintage: number | null) {
  // Compare normalised keys in memory: a SQL `=` would miss "Bottle Maker" vs "bottle maker".
  const rows = await db.select().from(wines).where(eq(wines.inventoryId, inventoryId));
  const key = wineKey(producer, name, vintage);
  return rows.find((row) => wineKey(row.producer, row.name, row.vintage) === key) ?? null;
}

/** Discovery: what cellar this token reaches and which endpoints exist. */
extRouter.get("/", async (req, res) => {
  const inventory = apiInventory(req);
  const [wineRows, bottleRows] = await Promise.all([
    db.select({ id: wines.id }).from(wines).where(eq(wines.inventoryId, inventory.id)),
    db
      .select({ id: bottles.id, status: bottles.status })
      .from(bottles)
      .where(eq(bottles.inventoryId, inventory.id)),
  ]);

  res.status(200).json({
    inventory: { id: inventory.id, name: inventory.name },
    counts: {
      wines: wineRows.length,
      bottles: bottleRows.length,
      inStock: bottleRows.filter((row) => row.status === "in_stock").length,
    },
    endpoints: [
      "GET /api/ext/wines",
      "POST /api/ext/wines",
      "GET /api/ext/wines/:wineId",
      "PATCH /api/ext/wines/:wineId",
      "POST /api/ext/bottles",
      "GET /api/ext/storage-units",
    ],
  });
});

extRouter.get("/wines", async (req, res) => {
  const inventory = apiInventory(req);
  const query = typeof req.query.query === "string" ? req.query.query.trim().toLowerCase() : "";
  const rows = await listWines(inventory.id, inventory.ownerId);
  const filtered = query
    ? rows.filter((wine) =>
        [wine.producer, wine.name, wine.varietal, wine.region, wine.country, ...wine.slotBadges]
          .filter(Boolean)
          .some((field) => String(field).toLowerCase().includes(query))
      )
    : rows;
  res.status(200).json(filtered);
});

/**
 * Find or create. Re-posting the same producer/name/vintage returns the existing wine with
 * `created: false`, so an agent retrying a call cannot silently fork the cellar.
 */
extRouter.post("/wines", validateBody(CreateWineSchema), async (req, res) => {
  const inventory = apiInventory(req);
  const input = bodyOf(req, CreateWineSchema);

  const existing = await findWineByKey(
    inventory.id,
    input.producer,
    input.name,
    input.vintage ?? null
  );
  if (existing) {
    res.status(200).json({ wine: existing, created: false });
    return;
  }

  const [created] = await db
    .insert(wines)
    .values({
      inventoryId: inventory.id,
      producer: input.producer,
      name: input.name,
      vintage: input.vintage ?? null,
      color: input.color,
      varietal: input.varietal,
      country: input.country ?? null,
      region: input.region ?? null,
      appellation: input.appellation ?? null,
      drinkFrom: input.drinkFrom ?? null,
      drinkBy: input.drinkBy ?? null,
    })
    .returning();

  res.status(201).json({ wine: created, created: true });
});

extRouter.get("/wines/:wineId", async (req, res) => {
  const inventory = apiInventory(req);
  const detail = await getWineDetail(inventory.id, uuidParam(req, "wineId"), inventory.ownerId);
  res.status(200).json(detail);
});

extRouter.patch("/wines/:wineId", validateBody(UpdateWineSchema), async (req, res) => {
  const inventory = apiInventory(req);
  const input = bodyOf(req, UpdateWineSchema);
  const wine = await updateWine(inventory.id, uuidParam(req, "wineId"), inventory.ownerId, input);
  res.status(200).json(wine);
});

/**
 * Add bottles. Accepts `wineId` or `newWine`; a `newWine` that matches an existing wine by
 * producer/name/vintage reuses it instead of creating a duplicate.
 */
extRouter.post("/bottles", validateBody(AddPurchaseAndBottlesSchema), async (req, res) => {
  const inventory = apiInventory(req);
  const input = bodyOf(req, AddPurchaseAndBottlesSchema);

  if (!input.wineId && input.newWine) {
    const existing = await findWineByKey(
      inventory.id,
      input.newWine.producer,
      input.newWine.name,
      input.newWine.vintage ?? null
    );
    if (existing) {
      input.wineId = existing.id;
      delete input.newWine;
    }
  }

  const result = await addBottles(inventory.id, inventory.ownerId, input);
  res.status(201).json(result);
});

extRouter.get("/storage-units", async (req, res) => {
  const inventory = apiInventory(req);
  res.status(200).json(await listStorageUnits(inventory.id));
});
