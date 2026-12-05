import { Router, type Router as ExpressRouter } from "express";
import { ImportWinesSchema } from "@wine-stewart/shared";
import { requireAuth } from "../middleware/require-auth.js";
import {
  INVENTORY_WRITE_ROLES,
  inventoryIdFromRequest,
  requireInventoryRole,
} from "../middleware/inventory-role.js";
import { bodyOf, validateBody } from "../http/validate.js";
import { importWines } from "../services/import.js";

export const importRouter: ExpressRouter = Router({ mergeParams: true });

// Accepts the raw cells of a CSV/TSV export. `dryRun` maps and validates without writing, so the
// app can show exactly what will land before committing.
importRouter.post(
  "/",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  validateBody(ImportWinesSchema),
  async (req, res) => {
    const input = bodyOf(req, ImportWinesSchema);
    const result = await importWines(inventoryIdFromRequest(req), input);
    res.status(200).json(result);
  }
);
