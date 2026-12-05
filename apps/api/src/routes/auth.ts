import { Router, type Router as ExpressRouter } from "express";
import { LoginSchema, RegisterSchema } from "@wine-stewart/shared";
import { bodyOf, validateBody } from "../http/validate.js";
import { currentUser, requireAuth } from "../middleware/require-auth.js";
import {
  authenticateUser,
  getBootstrapStatus,
  membershipsForUser,
  registerUser,
  toPublicUser,
} from "../services/accounts.js";

export const authRouter: ExpressRouter = Router();

// First user on a fresh database becomes the instance admin (see registerUser).
authRouter.post("/register", validateBody(RegisterSchema), async (req, res) => {
  const input = bodyOf(req, RegisterSchema);
  const result = await registerUser(input);
  res.status(201).json(result);
});

authRouter.post("/login", validateBody(LoginSchema), async (req, res) => {
  const input = bodyOf(req, LoginSchema);
  const result = await authenticateUser(input);
  res.status(200).json(result);
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = currentUser(req);
  const memberships = await membershipsForUser(user.id);
  res.status(200).json({ user: toPublicUser(user), memberships });
});

// Public: the app uses this to route a fresh install to the first-user screen.
authRouter.get("/bootstrap", async (_req, res) => {
  const status = await getBootstrapStatus();
  res.status(200).json(status);
});
