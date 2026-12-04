import type { Request, RequestHandler } from "express";
import { and, eq } from "drizzle-orm";
import type { MemberRole } from "@wine-stewart/shared";
import { db } from "../db/index.js";
import { inventories, inventoryMembers } from "../db/schema.js";
import { ApiError } from "../http/errors.js";
import { currentUser } from "./require-auth.js";

export const ROLE_RANK: Record<MemberRole, number> = { viewer: 1, editor: 2, owner: 3 };

// Role matrix from SPEC.md section 2, spelled out for route definitions.
export const INVENTORY_READ_ROLES: MemberRole[] = ["owner", "editor", "viewer"];
export const INVENTORY_WRITE_ROLES: MemberRole[] = ["owner", "editor"];
export const INVENTORY_OWNER_ROLES: MemberRole[] = ["owner"];
// Every role may write reviews, but only their own - routes must check review.userId === currentUser(req).id.
export const REVIEW_WRITE_ROLES: MemberRole[] = ["owner", "editor", "viewer"];

export function hasRoleAtLeast(role: MemberRole, minimum: MemberRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * SPEC.md uses `:id` on bottle routes and AGENTS.md uses `:inventoryId`; accept both so
 * route authors do not have to remember which one this middleware expects.
 */
export function inventoryIdFromRequest(req: Request): string {
  const raw = req.params.inventoryId ?? req.params.id;
  if (!raw) throw ApiError.badRequest("Inventory id is missing from the route", "INVENTORY_ID_REQUIRED");
  if (typeof raw !== "string") {
    throw ApiError.badRequest("Inventory id must be a single value", "INVENTORY_ID_INVALID");
  }
  if (!UUID_PATTERN.test(raw)) throw ApiError.badRequest("Inventory id is not a UUID", "INVENTORY_ID_INVALID");
  return raw;
}

/**
 * Resolves the caller's membership and rejects non-members. Membership (not instance
 * admin) is the only way into inventory data; instance admins manage the instance itself.
 */
export function requireInventoryRole(...allowed: MemberRole[]): RequestHandler {
  return async (req, _res, next) => {
    try {
      const user = currentUser(req);
      const inventoryId = inventoryIdFromRequest(req);

      const inventoryRows = await db
        .select({ id: inventories.id })
        .from(inventories)
        .where(eq(inventories.id, inventoryId))
        .limit(1);
      if (!inventoryRows[0]) throw ApiError.notFound("Inventory not found");

      const memberRows = await db
        .select({ role: inventoryMembers.role })
        .from(inventoryMembers)
        .where(
          and(
            eq(inventoryMembers.inventoryId, inventoryId),
            eq(inventoryMembers.userId, user.id)
          )
        )
        .limit(1);

      const member = memberRows[0];
      if (!member) throw ApiError.forbidden("You are not a member of this inventory");
      if (!allowed.includes(member.role)) {
        throw ApiError.forbidden(`This action requires one of: ${allowed.join(", ")}`, "ROLE_REQUIRED");
      }

      req.membership = { inventoryId, role: member.role };
      next();
    } catch (err) {
      next(err);
    }
  };
}
