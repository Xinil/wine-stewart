import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { wines } from "../db/schema.js";

/** Stable identity for duplicate detection: producer + name + vintage, case/space insensitive. */
export function wineKey(producer: string, name: string, vintage: number | null | undefined): string {
  const clean = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
  return `${clean(producer)}|${clean(name)}|${vintage ?? "nv"}`;
}

/**
 * Finds a wine in the cellar by identity. Compared in memory: a SQL `=` misses
 * "Bottle Maker" vs "bottle maker", and a correlated sub-select binds the wrong id.
 */
export async function findWineByKey(
  inventoryId: string,
  producer: string,
  name: string,
  vintage: number | null
) {
  const rows = await db.select().from(wines).where(eq(wines.inventoryId, inventoryId));
  const key = wineKey(producer, name, vintage);
  return rows.find((row) => wineKey(row.producer, row.name, row.vintage) === key) ?? null;
}
