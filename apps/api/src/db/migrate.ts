import { migrate } from "drizzle-orm/node-postgres/migrator";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "./index.js";

/** Resolves apps/api/drizzle from both `src/db` (tsx) and `dist/db` (built). */
export function migrationsFolder(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../drizzle");
}

/** Unraid container updates run this at boot when RUN_MIGRATIONS=true. */
export async function runMigrations(): Promise<void> {
  await migrate(db, { migrationsFolder: migrationsFolder() });
  console.log("[db] migrations applied");
}
