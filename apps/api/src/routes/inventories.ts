import { Router, type Router as ExpressRouter } from "express";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import { membershipsForUser } from "../services/accounts.js";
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

// Each sub-router enforces its own inventory role via requireInventoryRole.
inventoriesRouter.use("/:inventoryId/storage-units", storageUnitsRouter);
inventoriesRouter.use("/:inventoryId/wines", winesRouter);
inventoriesRouter.use("/:inventoryId/bottles", bottlesRouter);
inventoriesRouter.use("/:inventoryId/reviews", reviewsRouter);
inventoriesRouter.use("/:inventoryId/import", importRouter);
inventoriesRouter.use("/:inventoryId/danger", dangerRouter);
inventoriesRouter.use("/:inventoryId", reportsRouter);
