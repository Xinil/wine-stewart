import { Router, type Router as ExpressRouter } from "express";
import { CreateInviteSchema } from "@wine-stewart/shared";
import { bodyOf, validateBody } from "../http/validate.js";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import { createInviteOrAddMember } from "../services/accounts.js";
import { listInvitesForInventory } from "../services/admin.js";
import { db } from "../db/index.js";
import { inventoryMembers } from "../db/schema.js";
import { and, eq } from "drizzle-orm";
import { ApiError } from "../http/errors.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const invitesRouter: ExpressRouter = Router();

/**
 * POST /invites
 * - instance admin, no inventoryId -> account invite token
 * - instance admin or inventory owner, with inventoryId -> token that also grants membership
 * - email already registered -> membership is granted immediately (mode: "member_added")
 */
invitesRouter.post("/", requireAuth, validateBody(CreateInviteSchema), async (req, res) => {
  const actor = currentUser(req);
  const input = bodyOf(req, CreateInviteSchema);

  const result = await createInviteOrAddMember({
    actor,
    email: input.email,
    inventoryId: input.inventoryId,
    role: input.role,
    expiresInDays: input.expiresInDays,
  });

  res.status(result.mode === "invite" ? 201 : 200).json(result);
});

/**
 * GET /invites?inventoryId=...
 * Owners re-share links without remembering tokens; the history includes used/expired entries.
 */
invitesRouter.get("/", requireAuth, async (req, res) => {
  const actor = currentUser(req);
  const raw = req.query.inventoryId;
  if (typeof raw !== "string" || !UUID_PATTERN.test(raw)) {
    throw ApiError.badRequest("inventoryId query parameter is required", "INVENTORY_ID_REQUIRED");
  }
  const inventoryId = raw;

  if (!actor.isInstanceAdmin) {
    const rows = await db
      .select({ role: inventoryMembers.role })
      .from(inventoryMembers)
      .where(and(eq(inventoryMembers.inventoryId, inventoryId), eq(inventoryMembers.userId, actor.id)))
      .limit(1);
    if (rows[0]?.role !== "owner") {
      throw ApiError.forbidden("Only cellar owners can see invites", "OWNER_REQUIRED");
    }
  }

  res.status(200).json(await listInvitesForInventory(inventoryId));
});
