import { Router, type Router as ExpressRouter } from "express";
import { UpsertReviewSchema } from "@wine-stewart/shared";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import {
  REVIEW_WRITE_ROLES,
  inventoryIdFromRequest,
  requireInventoryRole,
} from "../middleware/inventory-role.js";
import { bodyOf, validateBody } from "../http/validate.js";
import { upsertReview } from "../services/reviews.js";

export const reviewsRouter: ExpressRouter = Router({ mergeParams: true });

// Viewers may write reviews too; the reviewer is always the authenticated caller.
reviewsRouter.post(
  "/",
  requireAuth,
  requireInventoryRole(...REVIEW_WRITE_ROLES),
  validateBody(UpsertReviewSchema),
  async (req, res) => {
    const user = currentUser(req);
    const input = bodyOf(req, UpsertReviewSchema);
    const result = await upsertReview(inventoryIdFromRequest(req), user.id, input);
    res.status(result.created ? 201 : 200).json(result.review);
  }
);
