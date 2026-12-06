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
import { UpdatePurchaseSchema, UpdateWineSchema } from "@wine-stewart/shared";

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
