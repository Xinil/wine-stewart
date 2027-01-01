import { Router, type Router as ExpressRouter } from "express";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import {
  INVENTORY_READ_ROLES,
  INVENTORY_WRITE_ROLES,
  inventoryIdFromRequest,
  requireInventoryRole,
} from "../middleware/inventory-role.js";
import { uuidParam } from "../http/params.js";
import { bodyOf, validateBody } from "../http/validate.js";
import {
  getWineDetail,
  listWines,
  updatePurchase,
  updateWine,
} from "../services/wines.js";
import {
  LabelImageSchema,
  ScanLabelSchema,
  UpdatePurchaseSchema,
  UpdateWineSchema,
} from "@wine-stewart/shared";
import { and, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { wines } from "../db/schema.js";
import { ApiError } from "../http/errors.js";
import { deleteLabelImage, readLabelImage, saveLabelImage } from "../services/label-images.js";
import { extractLabel } from "../services/label-scan.js";
import { findWineByKey } from "../services/wine-match.js";

export const winesRouter: ExpressRouter = Router({ mergeParams: true });

winesRouter.get(
  "/",
  requireAuth,
  requireInventoryRole(...INVENTORY_READ_ROLES),
  async (req, res) => {
    const user = currentUser(req);
    const wines = await listWines(inventoryIdFromRequest(req), user.id);
    res.status(200).json(wines);
  }
);

/**
 * Read a label photo and return structured wine fields plus, when the extracted identity matches
 * a wine already in this cellar, that wine. Nothing is written: the client fills the form and the
 * user confirms.
 */
winesRouter.post(
  "/scan",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  validateBody(ScanLabelSchema),
  async (req, res) => {
    const user = currentUser(req);
    const inventoryId = inventoryIdFromRequest(req);
    const input = bodyOf(req, ScanLabelSchema);

    const fields = await extractLabel(input.dataBase64, input.mime);

    let match = null;
    if (fields.producer && fields.name) {
      const found = await findWineByKey(inventoryId, fields.producer, fields.name, fields.vintage);
      if (found) {
        const all = await listWines(inventoryId, user.id);
        match = all.find((wine) => wine.id === found.id) ?? null;
      }
    }

    res.status(200).json({ fields, match });
  }
);

async function assertWineInInventory(inventoryId: string, wineId: string): Promise<void> {
  const rows = await db
    .select({ id: wines.id })
    .from(wines)
    .where(and(eq(wines.id, wineId), eq(wines.inventoryId, inventoryId)))
    .limit(1);
  if (!rows[0]) throw ApiError.notFound("Wine not found in this inventory", "WINE_NOT_FOUND");
}

/** Label photo bytes (stored as a file on disk; the row only holds filename + mime). */
winesRouter.get(
  "/:wineId/label",
  requireAuth,
  requireInventoryRole(...INVENTORY_READ_ROLES),
  async (req, res) => {
    const wineId = uuidParam(req, "wineId");
    await assertWineInInventory(inventoryIdFromRequest(req), wineId);
    const file = await readLabelImage(wineId);
    if (!file) throw ApiError.notFound("No label image for this wine", "LABEL_IMAGE_NOT_FOUND");
    res.setHeader("Content-Type", file.mime);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(file.buffer);
  }
);

winesRouter.put(
  "/:wineId/label",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  validateBody(LabelImageSchema),
  async (req, res) => {
    const wineId = uuidParam(req, "wineId");
    await assertWineInInventory(inventoryIdFromRequest(req), wineId);
    const input = bodyOf(req, LabelImageSchema);
    const saved = await saveLabelImage(wineId, input.dataBase64, input.mime);
    res.status(200).json({ hasLabelImage: true, labelImageUpdatedAt: saved.updatedAt.toISOString() });
  }
);

winesRouter.delete(
  "/:wineId/label",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  async (req, res) => {
    const wineId = uuidParam(req, "wineId");
    await assertWineInInventory(inventoryIdFromRequest(req), wineId);
    await deleteLabelImage(wineId);
    res.status(200).json({ hasLabelImage: false, labelImageUpdatedAt: null });
  }
);

winesRouter.get(
  "/:wineId",
  requireAuth,
  requireInventoryRole(...INVENTORY_READ_ROLES),
  async (req, res) => {
    const user = currentUser(req);
    const detail = await getWineDetail(
      inventoryIdFromRequest(req),
      uuidParam(req, "wineId"),
      user.id
    );
    res.status(200).json(detail);
  }
);

winesRouter.patch(
  "/:wineId",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  validateBody(UpdateWineSchema),
  async (req, res) => {
    const user = currentUser(req);
    const input = bodyOf(req, UpdateWineSchema);
    const wine = await updateWine(
      inventoryIdFromRequest(req),
      uuidParam(req, "wineId"),
      user.id,
      input
    );
    res.status(200).json(wine);
  }
);

winesRouter.patch(
  "/:wineId/purchases/:purchaseId",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  validateBody(UpdatePurchaseSchema),
  async (req, res) => {
    const input = bodyOf(req, UpdatePurchaseSchema);
    const purchase = await updatePurchase(
      inventoryIdFromRequest(req),
      uuidParam(req, "wineId"),
      uuidParam(req, "purchaseId"),
      input
    );
    res.status(200).json(purchase);
  }
);
