import { Router, type Router as ExpressRouter } from "express";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import {
  INVENTORY_READ_ROLES,
  inventoryIdFromRequest,
  requireInventoryRole,
} from "../middleware/inventory-role.js";
import { getInventorySummary, exportBottlesCsv } from "../services/reports.js";

export const reportsRouter: ExpressRouter = Router({ mergeParams: true });

reportsRouter.get(
  "/summary",
  requireAuth,
  requireInventoryRole(...INVENTORY_READ_ROLES),
  async (req, res) => {
    const user = currentUser(req);
    const summary = await getInventorySummary(inventoryIdFromRequest(req), user.id);
    res.status(200).json(summary);
  }
);

reportsRouter.get(
  "/export.csv",
  requireAuth,
  requireInventoryRole(...INVENTORY_READ_ROLES),
  async (req, res) => {
    const inventoryId = inventoryIdFromRequest(req);
    const csv = await exportBottlesCsv(inventoryId);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="wine-stewart-${inventoryId.slice(0, 8)}.csv"`
    );
    res.status(200).send(csv);
  }
);
