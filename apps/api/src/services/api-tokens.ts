import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { ApiTokenInfo } from "@wine-stewart/shared";
import { db } from "../db/index.js";
import { inventories } from "../db/schema.js";
import { ApiError } from "../http/errors.js";

const TOKEN_PREFIX = "ws_";
const TOKEN_BYTES = 32;

export function generateApiToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(TOKEN_BYTES).toString("base64url")}`;
}

/** Only the hash is stored, so a database leak does not hand out working tokens. */
export function hashApiToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function issueApiToken(inventoryId: string): Promise<{ token: string; info: ApiTokenInfo }> {
  const token = generateApiToken();
  const now = new Date();
  const rows = await db
    .update(inventories)
    .set({ apiTokenHash: hashApiToken(token), apiTokenCreatedAt: now, apiTokenLastUsedAt: null })
    .where(eq(inventories.id, inventoryId))
    .returning({ id: inventories.id });
  if (!rows[0]) throw ApiError.notFound("Inventory not found");
  return {
    token,
    info: { exists: true, createdAt: now.toISOString(), lastUsedAt: null },
  };
}

export async function revokeApiToken(inventoryId: string): Promise<void> {
  await db
    .update(inventories)
    .set({ apiTokenHash: null, apiTokenCreatedAt: null, apiTokenLastUsedAt: null })
    .where(eq(inventories.id, inventoryId));
}

export async function getApiTokenInfo(inventoryId: string): Promise<ApiTokenInfo> {
  const rows = await db
    .select({
      hash: inventories.apiTokenHash,
      createdAt: inventories.apiTokenCreatedAt,
      lastUsedAt: inventories.apiTokenLastUsedAt,
    })
    .from(inventories)
    .where(eq(inventories.id, inventoryId))
    .limit(1);
  const row = rows[0];
  if (!row) throw ApiError.notFound("Inventory not found");
  return {
    exists: Boolean(row.hash),
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
  };
}

export interface ApiTokenInventory {
  id: string;
  name: string;
  ownerId: string;
}

/** Resolves a bearer token to its cellar, or null when the token is unknown/revoked. */
export async function inventoryForApiToken(token: string): Promise<ApiTokenInventory | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const rows = await db
    .select({
      id: inventories.id,
      name: inventories.name,
      ownerId: inventories.ownerId,
    })
    .from(inventories)
    .where(eq(inventories.apiTokenHash, hashApiToken(token)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;

  // Fire-and-forget: a failed bookkeeping update must not fail the request.
  void db
    .update(inventories)
    .set({ apiTokenLastUsedAt: new Date() })
    .where(eq(inventories.id, row.id))
    .catch(() => undefined);

  return row;
}
