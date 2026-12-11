import { desc, eq, sql } from "drizzle-orm";
import type { AdminInventorySummary, InviteHistoryItem } from "@wine-stewart/shared";
import { db } from "../db/index.js";
import { bottles, inventories, inventoryMembers, userInvites } from "../db/schema.js";

/**
 * Cellars visible to the instance admin in /admin. Deliberately independent of membership: a cellar
 * created for somebody else has no membership row for the admin, so this is the only place they see it.
 */
export async function listAllInventories(): Promise<AdminInventorySummary[]> {
  // Counted in separate grouped queries: a correlated sub-select on `inventories.id` can bind to the
  // inner table's own id column and silently return zero.
  const [rows, memberCounts, bottleCounts] = await Promise.all([
    db
      .select({ id: inventories.id, name: inventories.name, createdAt: inventories.createdAt })
      .from(inventories)
      .orderBy(inventories.createdAt),
    db
      .select({ inventoryId: inventoryMembers.inventoryId, total: sql<number>`count(*)::int` })
      .from(inventoryMembers)
      .groupBy(inventoryMembers.inventoryId),
    db
      .select({ inventoryId: bottles.inventoryId, total: sql<number>`count(*)::int` })
      .from(bottles)
      .groupBy(bottles.inventoryId),
  ]);

  const members = new Map(memberCounts.map((row) => [row.inventoryId, Number(row.total)]));
  const stock = new Map(bottleCounts.map((row) => [row.inventoryId, Number(row.total)]));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    memberCount: members.get(row.id) ?? 0,
    bottleCount: stock.get(row.id) ?? 0,
    createdAt: row.createdAt.toISOString(),
  }));
}

/**
 * Creates a cellar without granting the creator membership, so it belongs to whoever redeems the
 * invite. `ownerId` is the created-by column (and a FK), not access: membership is what grants access.
 */
export async function createInventory(createdByUserId: string, name: string): Promise<AdminInventorySummary> {
  const [created] = await db.insert(inventories).values({ name, ownerId: createdByUserId }).returning();
  return {
    id: created.id,
    name: created.name,
    memberCount: 0,
    bottleCount: 0,
    createdAt: created.createdAt.toISOString(),
  };
}

/** Invite history for one cellar, newest first. Used by owners to re-share a link. */
export async function listInvitesForInventory(inventoryId: string): Promise<InviteHistoryItem[]> {
  const rows = await db
    .select({
      token: userInvites.token,
      email: userInvites.email,
      inventoryId: userInvites.targetInventoryId,
      role: userInvites.targetRole,
      expiresAt: userInvites.expiresAt,
      createdAt: userInvites.createdAt,
      usedAt: userInvites.usedAt,
    })
    .from(userInvites)
    .where(eq(userInvites.targetInventoryId, inventoryId))
    .orderBy(desc(userInvites.createdAt));

  const now = Date.now();
  return rows.map((row) => ({
    token: row.token,
    email: row.email,
    inventoryId: row.inventoryId,
    role: row.role,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    usedAt: row.usedAt ? row.usedAt.toISOString() : null,
    path: `/register?invite=${row.token}`,
    status: row.usedAt ? "used" : row.expiresAt.getTime() <= now ? "expired" : "active",
  }));
}
