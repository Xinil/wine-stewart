import { Router, type Router as ExpressRouter } from "express";
import { CreateStorageUnitSchema, UpdateStorageUnitSchema } from "@wine-stewart/shared";
import { inventoryIdFromRequest } from "../middleware/inventory-role.js";
import {
  INVENTORY_READ_ROLES,
  INVENTORY_WRITE_ROLES,
  requireInventoryRole,
} from "../middleware/inventory-role.js";
import { requireAuth } from "../middleware/require-auth.js";
import { bodyOf, validateBody } from "../http/validate.js";
import { uuidParam } from "../http/params.js";
import {
  createStorageUnit,
  listStorageUnits,
  updateStorageUnit,
} from "../services/storage.js";

export const storageUnitsRouter: ExpressRouter = Router({ mergeParams: true });

storageUnitsRouter.get(
  "/",
  requireAuth,
  requireInventoryRole(...INVENTORY_READ_ROLES),
  async (req, res) => {
    const units = await listStorageUnits(inventoryIdFromRequest(req));
    res.status(200).json(units);
  }
);

storageUnitsRouter.post(
  "/",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  validateBody(CreateStorageUnitSchema),
  async (req, res) => {
    const input = bodyOf(req, CreateStorageUnitSchema);
    const unit = await createStorageUnit(inventoryIdFromRequest(req), input);
    res.status(201).json(unit);
  }
);

storageUnitsRouter.patch(
  "/:unitId",
  requireAuth,
  requireInventoryRole(...INVENTORY_WRITE_ROLES),
  validateBody(UpdateStorageUnitSchema),
  async (req, res) => {
    const input = bodyOf(req, UpdateStorageUnitSchema);
    const result = await updateStorageUnit(
      inventoryIdFromRequest(req),
      uuidParam(req, "unitId"),
      input
    );
    res.status(200).json(result);
  }
);
