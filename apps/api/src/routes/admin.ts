import { Router, type Router as ExpressRouter } from "express";
import { CreateInventorySchema } from "@wine-stewart/shared";
import { bodyOf, validateBody } from "../http/validate.js";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import { ApiError } from "../http/errors.js";
import { createInventory, listAllInventories } from "../services/admin.js";

export const adminRouter: ExpressRouter = Router();

/** Instance-admin only: the entire /admin surface exists so one person can manage the instance. */
function requireInstanceAdmin(req: Parameters<typeof currentUser>[0]): void {
  const user = currentUser(req);
  if (!user.isInstanceAdmin) {
    throw ApiError.forbidden("Only the instance admin can use this area", "ADMIN_REQUIRED");
  }
}

adminRouter.get("/inventories", requireAuth, async (req, res) => {
  requireInstanceAdmin(req);
  res.status(200).json(await listAllInventories());
});

adminRouter.post("/inventories", requireAuth, validateBody(CreateInventorySchema), async (req, res) => {
  requireInstanceAdmin(req);
  const input = bodyOf(req, CreateInventorySchema);
  const created = await createInventory(currentUser(req).id, input.name.trim());
  res.status(201).json(created);
});
