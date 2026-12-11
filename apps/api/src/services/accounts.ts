import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type {
  BootstrapStatus,
  CreateInviteResponse,
  InviteRole,
  MembershipSummary,
  PublicUser,
  RegisterInput,
  LoginInput,
} from "@wine-stewart/shared";
import { db, type DbTransaction } from "../db/index.js";
import { inventories, inventoryMembers, userInvites, users } from "../db/schema.js";
import { hashPassword, fakeVerifyPassword, verifyPassword } from "../auth/password.js";
import { signAuthToken } from "../auth/tokens.js";
import { publicSignupAllowed } from "../config.js";
import { ApiError } from "../http/errors.js";
import type { AuthedUser } from "../middleware/require-auth.js";

type UserRow = typeof users.$inferSelect;

/** Serializes concurrent first-user bootstraps; without it two parallel registrations could both see 0 users. */
const BOOTSTRAP_LOCK_KEY = 918273645;
const DEFAULT_INVENTORY_NAME = "My Wine Cellar";
const INVITE_TOKEN_BYTES = 32;

export function toPublicUser(
  user: Pick<UserRow, "id" | "email" | "displayName" | "isInstanceAdmin" | "createdAt">
): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    isInstanceAdmin: user.isInstanceAdmin,
    createdAt: user.createdAt.toISOString(),
  };
}

export function generateInviteToken(): string {
  return randomBytes(INVITE_TOKEN_BYTES).toString("base64url");
}

async function claimInvite(
  tx: DbTransaction,
  inviteToken: string,
  email: string
): Promise<typeof userInvites.$inferSelect> {
  const rows = await tx
    .select()
    .from(userInvites)
    .where(eq(userInvites.token, inviteToken))
    .limit(1);

  const invite = rows[0];
  if (!invite) throw ApiError.badRequest("Invite token is not valid", "INVITE_INVALID");
  if (invite.usedAt) throw ApiError.badRequest("Invite token has already been used", "INVITE_ALREADY_USED");
  if (invite.expiresAt.getTime() <= Date.now()) {
    throw ApiError.badRequest("Invite token has expired", "INVITE_EXPIRED");
  }
  if (invite.email && invite.email.toLowerCase() !== email) {
    throw ApiError.forbidden("This invite was issued to a different email address", "INVITE_EMAIL_MISMATCH");
  }
  return invite;
}

export async function registerUser(input: RegisterInput): Promise<{ token: string; user: PublicUser }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK_KEY})`);

    const countRows = await tx.select({ total: sql<number>`count(*)::int` }).from(users);
    const totalUsers = Number(countRows[0]?.total ?? 0);
    const isFirstUser = totalUsers === 0;

    // First-User Bootstrap bypasses the invite lock; every later signup obeys ALLOW_PUBLIC_SIGNUP.
    if (!isFirstUser && !publicSignupAllowed() && !input.inviteToken) {
      throw ApiError.forbidden(
        "Sign-up is invite-only. Ask an instance admin for an invite token.",
        "INVITE_REQUIRED"
      );
    }

    const invite = !isFirstUser && input.inviteToken
      ? await claimInvite(tx, input.inviteToken, input.email)
      : undefined;

    const passwordHash = await hashPassword(input.password);
    const inserted = await tx
      .insert(users)
      .values({
        email: input.email,
        passwordHash,
        displayName: input.displayName,
        isInstanceAdmin: isFirstUser,
      })
      .onConflictDoNothing({ target: users.email })
      .returning();

    const user = inserted[0];
    if (!user) throw ApiError.conflict("An account with this email already exists", "EMAIL_TAKEN");

    if (isFirstUser) {
      const createdInventories = await tx
        .insert(inventories)
        .values({ name: DEFAULT_INVENTORY_NAME, ownerId: user.id })
        .returning();
      const inventory = createdInventories[0];
      if (!inventory) throw new Error("Failed to create the default inventory");
      await tx.insert(inventoryMembers).values({
        inventoryId: inventory.id,
        userId: user.id,
        role: "owner",
      });
    } else if (invite) {
      await tx.update(userInvites).set({ usedAt: new Date() }).where(eq(userInvites.id, invite.id));

      if (invite.targetInventoryId && invite.targetRole) {
        await tx
          .insert(inventoryMembers)
          .values({
            inventoryId: invite.targetInventoryId,
            userId: user.id,
            role: invite.targetRole,
          })
          .onConflictDoNothing();
      }
    }

    return {
      token: signAuthToken({
        sub: user.id,
        email: user.email,
        isInstanceAdmin: user.isInstanceAdmin,
      }),
      user: toPublicUser(user),
    };
  });
}

export async function authenticateUser(input: LoginInput): Promise<{ token: string; user: PublicUser }> {
  const rows = await db.select().from(users).where(eq(users.email, input.email)).limit(1);
  const user = rows[0];

  if (!user) {
    await fakeVerifyPassword(input.password);
    throw ApiError.unauthorized("Invalid email or password", "INVALID_CREDENTIALS");
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) throw ApiError.unauthorized("Invalid email or password", "INVALID_CREDENTIALS");

  return {
    token: signAuthToken({
      sub: user.id,
      email: user.email,
      isInstanceAdmin: user.isInstanceAdmin,
    }),
    user: toPublicUser(user),
  };
}

export async function membershipsForUser(userId: string): Promise<MembershipSummary[]> {
  const rows = await db
    .select({
      inventoryId: inventories.id,
      inventoryName: inventories.name,
      role: inventoryMembers.role,
      memberCount: sql<number>`(
        SELECT COUNT(*)::int FROM inventory_members AS m2 WHERE m2.inventory_id = ${inventories.id}
      )`,
    })
    .from(inventoryMembers)
    .innerJoin(inventories, eq(inventories.id, inventoryMembers.inventoryId))
    .where(eq(inventoryMembers.userId, userId))
    .orderBy(inventories.createdAt);

  return rows.map((row) => ({
    inventoryId: row.inventoryId,
    inventoryName: row.inventoryName,
    role: row.role,
    memberCount: Number(row.memberCount),
  }));
}

export interface CreateInviteRequest {
  actor: AuthedUser;
  /** Omit for a shareable link invite. */
  email?: string;
  inventoryId?: string;
  role?: InviteRole;
  expiresInDays: number;
}

/**
 * One endpoint, two outcomes:
 * - email is not registered  -> mint a single-use invite token
 * - email is already a user  -> add that user to inventory_members directly
 * Account-only invites (no inventoryId) are reserved for instance admins.
 */
export async function createInviteOrAddMember(input: CreateInviteRequest): Promise<CreateInviteResponse> {
  const { actor, email, inventoryId, expiresInDays } = input;

  if (!inventoryId && input.role) {
    throw ApiError.badRequest("role is only valid together with inventoryId", "ROLE_WITHOUT_INVENTORY");
  }

  if (inventoryId) {
    const inventoryRows = await db
      .select({ id: inventories.id })
      .from(inventories)
      .where(eq(inventories.id, inventoryId))
      .limit(1);
    if (!inventoryRows[0]) throw ApiError.notFound("Inventory not found");

    if (!actor.isInstanceAdmin) {
      const memberRows = await db
        .select({ role: inventoryMembers.role })
        .from(inventoryMembers)
        .where(
          and(
            eq(inventoryMembers.inventoryId, inventoryId),
            eq(inventoryMembers.userId, actor.id)
          )
        )
        .limit(1);
      if (memberRows[0]?.role !== "owner") {
        throw ApiError.forbidden("Only inventory owners can invite members", "OWNER_REQUIRED");
      }
    }
  } else if (!actor.isInstanceAdmin) {
    throw ApiError.forbidden("Only instance admins can invite new users to this instance", "ADMIN_REQUIRED");
  }

  const targetRole: InviteRole | null = inventoryId ? input.role ?? "viewer" : null;

  // Handover is an instance-admin action: cellar owners must not be able to mint peers.
  if (targetRole === "owner" && !actor.isInstanceAdmin) {
    throw ApiError.forbidden(
      "Only the instance admin can hand a cellar over with an owner invite",
      "ADMIN_REQUIRED"
    );
  }

  if (!email && !inventoryId) {
    throw ApiError.badRequest(
      "Account invites need an email; use an inventoryId for a shareable link",
      "INVITE_TARGET_REQUIRED"
    );
  }

  const existingRows = email
    ? await db.select().from(users).where(eq(users.email, email)).limit(1)
    : [];
  const existingUser = existingRows[0];

  if (existingUser) {
    if (!inventoryId || !targetRole) {
      throw ApiError.conflict("That email already belongs to a user", "USER_ALREADY_EXISTS");
    }

    return db.transaction(async (tx) => {
      const currentRows = await tx
        .select({ role: inventoryMembers.role })
        .from(inventoryMembers)
        .where(
          and(
            eq(inventoryMembers.inventoryId, inventoryId),
            eq(inventoryMembers.userId, existingUser.id)
          )
        )
        .limit(1);

      if (currentRows[0]?.role === "owner") {
        throw ApiError.conflict("Inventory owners cannot be demoted through an invite", "OWNER_ROLE_LOCKED");
      }

      await tx
        .insert(inventoryMembers)
        .values({ inventoryId, userId: existingUser.id, role: targetRole })
        .onConflictDoUpdate({
          target: [inventoryMembers.inventoryId, inventoryMembers.userId],
          set: { role: targetRole },
        });

      return {
        mode: "member_added",
        member: {
          inventoryId,
          userId: existingUser.id,
          role: targetRole,
          email: existingUser.email,
          displayName: existingUser.displayName,
        },
      };
    });
  }

  const inviteToken = generateInviteToken();
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);

  await db.insert(userInvites).values({
    email: email ?? null,
    token: inviteToken,
    invitedByUserId: actor.id,
    targetInventoryId: inventoryId ?? null,
    targetRole,
    expiresAt,
  });

  return {
    mode: "invite",
    invite: {
      token: inviteToken,
      email: email ?? null,
      expiresAt: expiresAt.toISOString(),
      inventoryId: inventoryId ?? null,
      role: targetRole,
      path: `/register?invite=${inviteToken}`,
    },
  };
}

/** Public bootstrap probe: tells the app whether to show the first-user flow. */
export async function getBootstrapStatus(): Promise<BootstrapStatus> {
  const rows = await db.select({ total: sql<number>`count(*)::int` }).from(users);
  return {
    needsFirstUser: Number(rows[0]?.total ?? 0) === 0,
    allowPublicSignup: publicSignupAllowed(),
  };
}
