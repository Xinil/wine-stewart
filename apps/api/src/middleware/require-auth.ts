import type { Request, RequestHandler } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
import { ApiError } from "../http/errors.js";
import { verifyAuthToken } from "../auth/tokens.js";

export interface AuthedUser {
  id: string;
  email: string;
  displayName: string;
  isInstanceAdmin: boolean;
  createdAt: Date;
}

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

/** Narrowed accessor: handlers behind `requireAuth` never need non-null assertions. */
export function currentUser(req: Request): AuthedUser {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

/**
 * Verifies the bearer JWT and re-reads the user so deleted accounts and revoked
 * admin flags take effect immediately rather than at token expiry.
 */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const match = BEARER_PATTERN.exec((req.header("authorization") ?? "").trim());
    if (!match) throw ApiError.unauthorized("Missing bearer token", "UNAUTHENTICATED");

    const payload = verifyAuthToken(match[1]);
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        isInstanceAdmin: users.isInstanceAdmin,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, payload.sub))
      .limit(1);

    const user = rows[0];
    if (!user) throw ApiError.unauthorized("Account no longer exists", "ACCOUNT_MISSING");

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
};

export const requireInstanceAdmin: RequestHandler = (req, _res, next) => {
  try {
    const user = currentUser(req);
    if (!user.isInstanceAdmin) {
      throw ApiError.forbidden("Instance admin access required", "ADMIN_REQUIRED");
    }
    next();
  } catch (err) {
    next(err);
  }
};
