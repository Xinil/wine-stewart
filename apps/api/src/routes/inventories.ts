import { Router, type Router as ExpressRouter } from "express";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import { membershipsForUser } from "../services/accounts.js";

export const inventoriesRouter: ExpressRouter = Router();

// Every inventory the caller belongs to, with the caller's role. This is the app's landing data.
inventoriesRouter.get("/", requireAuth, async (req, res) => {
  const user = currentUser(req);
  const inventories = await membershipsForUser(user.id);
  res.status(200).json(inventories);
});
