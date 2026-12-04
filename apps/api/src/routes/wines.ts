import { Router, type Router as ExpressRouter } from "express";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import {
  INVENTORY_READ_ROLES,
  inventoryIdFromRequest,
  requireInventoryRole,
} from "../middleware/inventory-role.js";
import { uuidParam } from "../http/params.js";
import { getWineDetail, listWines } from "../services/wines.js";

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
