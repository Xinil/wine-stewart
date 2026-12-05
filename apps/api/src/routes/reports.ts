import { Router, type Response, type Router as ExpressRouter } from "express";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import {
  INVENTORY_READ_ROLES,
  inventoryIdFromRequest,
  requireInventoryRole,
} from "../middleware/inventory-role.js";
import {
  exportBottlesCsv,
  exportWineSheetCsv,
  getInventorySummary,
} from "../services/reports.js";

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

function sendCsv(res: Response, csv: string, name: string) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.status(200).send(csv);
}

// The cellar sheet: same shape as the import screen expects, so exports round-trip.
reportsRouter.get(
  "/export.csv",
  requireAuth,
  requireInventoryRole(...INVENTORY_READ_ROLES),
  async (req, res) => {
    const user = currentUser(req);
    const inventoryId = inventoryIdFromRequest(req);
    const csv = await exportWineSheetCsv(inventoryId, user.id);
    sendCsv(res, csv, `wine-stewart-${inventoryId.slice(0, 8)}.csv`);
  }
);

// Per-bottle audit log (purchases, consumption, notes) for backups.
reportsRouter.get(
  "/export/bottles.csv",
  requireAuth,
  requireInventoryRole(...INVENTORY_READ_ROLES),
  async (req, res) => {
    const inventoryId = inventoryIdFromRequest(req);
    const csv = await exportBottlesCsv(inventoryId);
    sendCsv(res, csv, `wine-stewart-bottles-${inventoryId.slice(0, 8)}.csv`);
  }
);
