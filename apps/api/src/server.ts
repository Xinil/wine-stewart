// apps/api/src/server.ts
import express from "express";
import cors from "cors";
import { sql } from "drizzle-orm";
import { db } from "./db/index.js";

const app = express();
const port = Number(process.env.API_PORT || 4000);

app.use(cors({ origin: process.env.CORS_ORIGIN || "*" }));
app.use(express.json());

app.get("/health", async (_req, res) => {
  try {
    await db.execute(sql`SELECT 1`);
    res.json({ app: "Wine Stewart API", status: "ok", database: "connected" });
  } catch (err) {
    res.status(500).json({ app: "Wine Stewart API", status: "error", database: "disconnected" });
  }
});

app.listen(port, () => {
  console.log(`Wine Stewart API listening on http://localhost:${port}`);
});
