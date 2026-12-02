import { Router, type Router as ExpressRouter } from "express";
import { CreateInviteSchema } from "@wine-stewart/shared";
import { bodyOf, validateBody } from "../http/validate.js";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import { createInviteOrAddMember } from "../services/accounts.js";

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
