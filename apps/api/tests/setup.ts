import { afterAll, beforeAll, beforeEach } from "vitest";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { db, pool } from "../src/db/index.js";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "../drizzle");

beforeAll(async () => {
  await migrate(db, { migrationsFolder });
});

beforeEach(async () => {
  await db.execute(sql`
    TRUNCATE TABLE reviews, bottles, purchases, wines, storage_slots, storage_units,
      inventory_members, user_invites, inventories, users
    RESTART IDENTITY CASCADE
  `);
});

afterAll(async () => {
  await pool.end();
});
