import { Router, type Router as ExpressRouter } from "express";
import {
  AddPurchaseAndBottlesSchema,
  ConsumeBottleSchema,
  MoveBottleSchema,
  UpdateConsumedBottleSchema,
} from "@wine-stewart/shared";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import {
  INVENTORY_WRITE_ROLES,
  inventoryIdFromRequest,
  requireInventoryRole,
} from "../middleware/inventory-role.js";
import { uuidParam } from "../http/params.js";
import { bodyOf, validateBody } from "../http/validate.js";
import { addBottles } from "../services/wines.js";
import { consumeBottle, moveBottle, updateConsumedBottle } from "../services/bottles.js";

export const bottlesRouter: ExpressRouter = Router({ mergeParams: true });

bottlesRouter.post(
  "/add",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  validateBody(AddPurchaseAndBottlesSchema),
  async (req, res) => {
    const user = currentUser(req);
    const input = bodyOf(req, AddPurchaseAndBottlesSchema);
    const result = await addBottles(inventoryIdFromRequest(req), user.id, input);
    res.status(201).json(result);
  }
);

bottlesRouter.patch(
  "/:bottleId/move",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  validateBody(MoveBottleSchema),
  async (req, res) => {
    const input = bodyOf(req, MoveBottleSchema);
    const result = await moveBottle(
      inventoryIdFromRequest(req),
      uuidParam(req, "bottleId"),
      input
    );
    res.status(200).json(result);
  }
);

bottlesRouter.post(
  "/consume",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  validateBody(ConsumeBottleSchema),
  async (req, res) => {
    const user = currentUser(req);
    const input = bodyOf(req, ConsumeBottleSchema);
    const result = await consumeBottle(inventoryIdFromRequest(req), user.id, input);
    res.status(200).json(result);
  }
);

// Re-date a consumed bottle so the history stays chronological.
bottlesRouter.patch(
  "/:bottleId",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  validateBody(UpdateConsumedBottleSchema),
  async (req, res) => {
    const input = bodyOf(req, UpdateConsumedBottleSchema);
    const result = await updateConsumedBottle(
      inventoryIdFromRequest(req),
      uuidParam(req, "bottleId"),
      input
    );
    res.status(200).json(result);
  }
);
