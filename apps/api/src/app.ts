// apps/api/src/app.ts
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import express, { Router, type Express } from "express";
import cors from "cors";
import { sql } from "drizzle-orm";
import { db } from "./db/index.js";
import { corsOrigin } from "./config.js";
import { errorHandler, notFoundHandler } from "./http/errors.js";
import { authRouter } from "./routes/auth.js";
import { invitesRouter } from "./routes/invites.js";
import { adminRouter } from "./routes/admin.js";
import { extRouter } from "./routes/ext.js";
import { inventoriesRouter } from "./routes/inventories.js";

/**
 * Static Expo Web bundle. `STATIC_WEB_DIR` wins (Docker sets it explicitly), then `WEB_DIST_DIR`
 * for backwards compatibility, then the sibling app package's compiled dist.
 */
function webDistFolder(): string {
  const configured = process.env.STATIC_WEB_DIR?.trim() || process.env.WEB_DIST_DIR?.trim();
  if (configured) return resolve(configured);
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../app/dist");
}

/** Builds the Express app without listening, so tests can drive it with supertest. */
export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(cors({ origin: corsOrigin() }));
  // Label photos arrive base64-encoded (client downscales to ~1600px, still a few MB).
  app.use(express.json({ limit: "15mb" }));

  // Everything the app calls lives under /api, so `/` stays free for the Expo Web bundle.
  const api = Router();

  api.get("/health", async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`);
      res.json({ app: "Wine Stewart API", status: "ok", database: "connected" });
    } catch (err) {
      console.error("[api] health check failed", err);
      res.status(500).json({ app: "Wine Stewart API", status: "error", database: "disconnected" });
    }
  });

  api.use("/auth", authRouter);
  api.use("/invites", invitesRouter);
  api.use("/admin", adminRouter);
  // External, token-authenticated surface for agents/scripts (one token per cellar).
  api.use("/ext", extRouter);
  api.use("/inventories", inventoriesRouter);

  app.use("/api", api);

  // Single-origin Unraid deployment: serve the Expo Web export at / with SPA fallback.
  if (process.env.NODE_ENV === "production") {
    const dist = webDistFolder();
    if (existsSync(dist)) {
      app.use(express.static(dist));
      app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
        res.sendFile(resolve(dist, "index.html"));
      });
    } else {
      console.warn(`[api] no Expo Web bundle at ${dist}; serving API only`);
    }
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
