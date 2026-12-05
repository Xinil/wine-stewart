import { Router, type Router as ExpressRouter } from "express";
import { ClearInventoryDataSchema } from "@wine-stewart/shared";
import { requireAuth } from "../middleware/require-auth.js";
import {
  INVENTORY_OWNER_ROLES,
  inventoryIdFromRequest,
  requireInventoryRole,
} from "../middleware/inventory-role.js";
import { bodyOf, validateBody } from "../http/validate.js";
import { clearInventoryData } from "../services/danger.js";

export const dangerRouter: ExpressRouter = Router({ mergeParams: true });

// Owner-only destructive actions. The body must literally say { confirm: "Confirm" }.
dangerRouter.delete(
  "/data",
  requireAuth,
  requireInventoryRole(...INVENTORY_OWNER_ROLES),
  validateBody(ClearInventoryDataSchema),
  async (req, res) => {
    bodyOf(req, ClearInventoryDataSchema);
    const result = await clearInventoryData(inventoryIdFromRequest(req));
    res.status(200).json(result);
  }
);
