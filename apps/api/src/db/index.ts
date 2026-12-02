// apps/api/src/db/index.ts
import { config } from "dotenv";
import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

config({ path: resolve(process.cwd(), "../../.env") });

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});

export const db = drizzle(pool, { schema });
export { pool };

/** Transaction handle type, for services that take `tx` as a parameter. */
export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
