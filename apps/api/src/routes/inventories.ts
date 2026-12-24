import { Router, type Router as ExpressRouter } from "express";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import { membershipsForUser } from "../services/accounts.js";
import { inventoryIdFromRequest } from "../middleware/inventory-role.js";
import { and, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { inventoryMembers } from "../db/schema.js";
import { ApiError } from "../http/errors.js";
import { getApiTokenInfo, issueApiToken, revokeApiToken } from "../services/api-tokens.js";
import { storageUnitsRouter } from "./storage-units.js";
import { winesRouter } from "./wines.js";
import { bottlesRouter } from "./bottles.js";
import { reviewsRouter } from "./reviews.js";
import { reportsRouter } from "./reports.js";
import { importRouter } from "./import.js";
import { dangerRouter } from "./danger.js";

export const inventoriesRouter: ExpressRouter = Router();

// Every inventory the caller belongs to, with the caller's role. This is the app's landing data.
inventoriesRouter.get("/", requireAuth, async (req, res) => {
  const user = currentUser(req);
  const inventories = await membershipsForUser(user.id);
  res.status(200).json(inventories);
});

/** Cellar token management is owner-only (instance admins may also do it). */
async function requireOwnerOrAdmin(req: Parameters<typeof currentUser>[0]): Promise<string> {
  const user = currentUser(req);
  const inventoryId = inventoryIdFromRequest(req);
  if (user.isInstanceAdmin) return inventoryId;

  const rows = await db
    .select({ role: inventoryMembers.role })
    .from(inventoryMembers)
    .where(and(eq(inventoryMembers.inventoryId, inventoryId), eq(inventoryMembers.userId, user.id)))
    .limit(1);
  if (rows[0]?.role !== "owner") {
    throw ApiError.forbidden("Only cellar owners can manage API access", "OWNER_REQUIRED");
  }
  return inventoryId;
}

inventoriesRouter.get("/:inventoryId/api-token", requireAuth, async (req, res) => {
  const inventoryId = await requireOwnerOrAdmin(req);
  res.status(200).json(await getApiTokenInfo(inventoryId));
});

// Returns the plaintext token once; only a hash is stored afterwards.
inventoriesRouter.post("/:inventoryId/api-token", requireAuth, async (req, res) => {
  const inventoryId = await requireOwnerOrAdmin(req);
  res.status(201).json(await issueApiToken(inventoryId));
});

inventoriesRouter.delete("/:inventoryId/api-token", requireAuth, async (req, res) => {
  const inventoryId = await requireOwnerOrAdmin(req);
  await revokeApiToken(inventoryId);
  res.status(200).json({ exists: false, createdAt: null, lastUsedAt: null });
});

// Each sub-router enforces its own inventory role via requireInventoryRole.
inventoriesRouter.use("/:inventoryId/storage-units", storageUnitsRouter);
inventoriesRouter.use("/:inventoryId/wines", winesRouter);
inventoriesRouter.use("/:inventoryId/bottles", bottlesRouter);
inventoriesRouter.use("/:inventoryId/reviews", reviewsRouter);
inventoriesRouter.use("/:inventoryId/import", importRouter);
inventoriesRouter.use("/:inventoryId/danger", dangerRouter);
inventoriesRouter.use("/:inventoryId", reportsRouter);
