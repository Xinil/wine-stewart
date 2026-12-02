// apps/api/src/app.ts
import express, { type Express } from "express";
import cors from "cors";
import { sql } from "drizzle-orm";
import { db } from "./db/index.js";
import { corsOrigin } from "./config.js";
import { errorHandler, notFoundHandler } from "./http/errors.js";
import { authRouter } from "./routes/auth.js";
import { invitesRouter } from "./routes/invites.js";
import { inventoriesRouter } from "./routes/inventories.js";

/** Builds the Express app without listening, so tests can drive it with supertest. */
export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(cors({ origin: corsOrigin() }));
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`);
      res.json({ app: "Wine Stewart API", status: "ok", database: "connected" });
    } catch (err) {
      console.error("[api] health check failed", err);
      res.status(500).json({ app: "Wine Stewart API", status: "error", database: "disconnected" });
    }
  });

  app.use("/auth", authRouter);
  app.use("/invites", invitesRouter);
  app.use("/inventories", inventoriesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
