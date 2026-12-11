import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { eq } from "drizzle-orm";
import { db } from "../src/db/index.js";
import { userInvites, users } from "../src/db/schema.js";
import {
  PASSWORD,
  addExistingMember,
  app,
  auth,
  bootstrapAdmin,
  bootstrapWithInventory,
  createInstanceInvite,
  createInvitedUser,
  memberWithRole,
  register,
} from "./helpers.js";

describe("POST /auth/register - first-user bootstrap", () => {
  it("makes the first user an instance admin with a default inventory", async () => {
    const response = await register("admin@example.com", { displayName: "Cellar Admin" });
    expect(response.status).toBe(201);
    expect(response.body.user.isInstanceAdmin).toBe(true);
    expect(typeof response.body.token).toBe("string");

    const me = await request(app).get("/api/auth/me").set(auth(response.body.token));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("admin@example.com");
    expect(me.body.memberships).toHaveLength(1);
    expect(me.body.memberships[0].role).toBe("owner");
    expect(me.body.memberships[0].inventoryName).toBe("My Wine Cellar");
    expect(me.body.memberships[0].memberCount).toBe(1);
  });

  it("normalizes mixed-case emails so logins never depend on casing", async () => {
    const response = await register("Admin@Example.COM");
    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe("admin@example.com");
  });

  it("rejects a weak password with a validation error", async () => {
    const response = await register("admin@example.com", { password: "short" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("POST /auth/register - invite lock", () => {
  it("blocks a second signup without an invite token", async () => {
    await bootstrapAdmin();

    const response = await register("stranger@example.com");
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("INVITE_REQUIRED");
  });

  it("rejects an unknown invite token", async () => {
    await bootstrapAdmin();

    const response = await register("stranger@example.com", { inviteToken: "not-a-real-token" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVITE_INVALID");
  });

  it("rejects an invite token issued to a different email", async () => {
    const admin = await bootstrapAdmin();
    const token = await createInstanceInvite(admin.token, "invited@example.com");

    const response = await register("someone-else@example.com", { inviteToken: token });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("INVITE_EMAIL_MISMATCH");
  });

  it("rejects a used invite token", async () => {
    const admin = await bootstrapAdmin();
    const token = await createInstanceInvite(admin.token, "invited@example.com");

    const first = await register("invited@example.com", { inviteToken: token });
    expect(first.status).toBe(201);

    const reuse = await register("second@example.com", { inviteToken: token });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.code).toBe("INVITE_ALREADY_USED");
  });

  it("rejects an expired invite token", async () => {
    const admin = await bootstrapAdmin();
    const email = "late@example.com";
    const token = await createInstanceInvite(admin.token, email);
    await db
      .update(userInvites)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(userInvites.token, token));

    const response = await register(email, { inviteToken: token });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVITE_EXPIRED");
  });

  it("refuses an account-only invite for an already registered email", async () => {
    const admin = await bootstrapAdmin();
    await createInvitedUser(admin.token, "dup@example.com");

    const response = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({ email: "dup@example.com" });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("USER_ALREADY_EXISTS");
  });

  it("refuses a second account for an email that already registered", async () => {
    const admin = await bootstrapAdmin();
    const email = "race@example.com";
    const token = await createInstanceInvite(admin.token, email);

    // Two invites can be outstanding when they are minted before the first signup lands.
    await db.insert(userInvites).values({
      email,
      token: "second-outstanding-token",
      invitedByUserId: admin.user.id,
      expiresAt: new Date(Date.now() + 60_000),
    });

    const first = await register(email, { inviteToken: token });
    expect(first.status).toBe(201);

    const second = await register(email, { inviteToken: "second-outstanding-token" });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("EMAIL_TAKEN");
  });

  it("allows public signup when ALLOW_PUBLIC_SIGNUP=true", async () => {
    await bootstrapAdmin();
    process.env.ALLOW_PUBLIC_SIGNUP = "true";

    const response = await register("open@example.com");
    expect(response.status).toBe(201);
    expect(response.body.user.isInstanceAdmin).toBe(false);

    const me = await request(app).get("/api/auth/me").set(auth(response.body.token));
    expect(me.body.memberships).toHaveLength(0);
  });
});

afterEach(() => {
  process.env.ALLOW_PUBLIC_SIGNUP = "false";
});

describe("POST /auth/login", () => {
  it("returns a token for valid credentials", async () => {
    const admin = await bootstrapAdmin();

    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@example.com", password: PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body.user.id).toBe(admin.user.id);
    expect(typeof response.body.token).toBe("string");
  });

  it("rejects a wrong password and an unknown email with the same error", async () => {
    await bootstrapAdmin();

    const wrongPassword = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@example.com", password: "not-the-password" });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe("INVALID_CREDENTIALS");

    const unknown = await request(app)
      .post("/api/auth/login")
      .send({ email: "nobody@example.com", password: PASSWORD });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error.code).toBe("INVALID_CREDENTIALS");
  });
});

describe("GET /auth/me", () => {
  it("requires a bearer token", async () => {
    const response = await request(app).get("/api/auth/me");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("rejects a malformed token", async () => {
    const response = await request(app).get("/api/auth/me").set(auth("garbage"));
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("INVALID_TOKEN");
  });

  it("rejects a token whose user was deleted", async () => {
    const admin = await bootstrapWithInventory();
    const invited = await createInvitedUser(admin.token, "gone@example.com");
    await db.delete(users).where(eq(users.id, invited.user.id));

    const response = await request(app).get("/api/auth/me").set(auth(invited.token));
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("ACCOUNT_MISSING");
  });
});

describe("GET /inventories", () => {
  it("lists only inventories the caller belongs to, with their role", async () => {
    const admin = await bootstrapWithInventory();
    const member = await createInvitedUser(admin.token, "member@example.com");
    await addExistingMember(admin.token, admin.inventoryId, "member@example.com", "viewer");

    const adminList = await request(app).get("/api/inventories").set(auth(admin.token));
    expect(adminList.status).toBe(200);
    expect(adminList.body).toHaveLength(1);
    expect(adminList.body[0].role).toBe("owner");
    expect(adminList.body[0].memberCount).toBe(2);

    const memberList = await request(app).get("/api/inventories").set(auth(member.token));
    expect(memberList.body).toHaveLength(1);
    expect(memberList.body[0].inventoryId).toBe(admin.inventoryId);
    expect(memberList.body[0].role).toBe("viewer");

    const stranger = await createInvitedUser(admin.token, "stranger@example.com");
    const strangerList = await request(app).get("/api/inventories").set(auth(stranger.token));
    expect(strangerList.body).toHaveLength(0);
  });
});

describe("POST /invites", () => {
  it("lets an instance admin mint an account-only invite", async () => {
    const admin = await bootstrapAdmin();

    const response = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({ email: "Newcomer@Example.com" });

    expect(response.status).toBe(201);
    expect(response.body.mode).toBe("invite");
    expect(response.body.invite.email).toBe("newcomer@example.com");
    expect(response.body.invite.inventoryId).toBeNull();
    expect(response.body.invite.role).toBeNull();
    expect(typeof response.body.invite.token).toBe("string");
    expect(new Date(response.body.invite.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("grants inventory membership when the invite is used", async () => {
    const admin = await bootstrapWithInventory();

    const inviteResponse = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({ email: "viewer@example.com", inventoryId: admin.inventoryId, role: "viewer" });
    expect(inviteResponse.status).toBe(201);
    expect(inviteResponse.body.invite.role).toBe("viewer");

    const registered = await register("viewer@example.com", {
      inviteToken: inviteResponse.body.invite.token,
      displayName: "Wine Viewer",
    });
    expect(registered.status).toBe(201);
    expect(registered.body.user.isInstanceAdmin).toBe(false);

    const list = await request(app).get("/api/inventories").set(auth(registered.body.token));
    expect(list.body).toHaveLength(1);
    expect(list.body[0].inventoryId).toBe(admin.inventoryId);
    expect(list.body[0].role).toBe("viewer");
  });

  it("defaults an inventory invite to the viewer role", async () => {
    const admin = await bootstrapWithInventory();

    const response = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({ email: "default-role@example.com", inventoryId: admin.inventoryId });

    expect(response.status).toBe(201);
    expect(response.body.invite.role).toBe("viewer");
  });

  it("adds an existing user to an inventory immediately", async () => {
    const admin = await bootstrapWithInventory();
    const existing = await createInvitedUser(admin.token, "existing@example.com");

    const response = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({ email: "existing@example.com", inventoryId: admin.inventoryId, role: "editor" });

    expect(response.status).toBe(200);
    expect(response.body.mode).toBe("member_added");
    expect(response.body.member.userId).toBe(existing.user.id);
    expect(response.body.member.role).toBe("editor");

    const list = await request(app).get("/api/inventories").set(auth(existing.token));
    expect(list.body[0].role).toBe("editor");
  });

  it("updates the role when the member already exists", async () => {
    const admin = await bootstrapWithInventory();
    await createInvitedUser(admin.token, "promote@example.com");
    await addExistingMember(admin.token, admin.inventoryId, "promote@example.com", "viewer");

    const response = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({ email: "promote@example.com", inventoryId: admin.inventoryId, role: "editor" });

    expect(response.status).toBe(200);
    expect(response.body.member.role).toBe("editor");
  });

  it("refuses to demote an inventory owner through an invite", async () => {
    const admin = await bootstrapWithInventory();

    const response = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({ email: "admin@example.com", inventoryId: admin.inventoryId, role: "viewer" });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("OWNER_ROLE_LOCKED");
  });

  it("keeps instance-wide invites admin-only", async () => {
    const admin = await bootstrapWithInventory();
    const editor = await createInvitedUser(admin.token, "editor@example.com");
    await addExistingMember(admin.token, admin.inventoryId, "editor@example.com", "editor");

    const response = await request(app)
      .post("/api/invites")
      .set(auth(editor.token))
      .send({ email: "friend@example.com" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("ADMIN_REQUIRED");
  });

  it("blocks editors from inviting into an inventory", async () => {
    const admin = await bootstrapWithInventory();
    const editor = await createInvitedUser(admin.token, "editor@example.com");
    await addExistingMember(admin.token, admin.inventoryId, "editor@example.com", "editor");

    const response = await request(app)
      .post("/api/invites")
      .set(auth(editor.token))
      .send({ email: "friend@example.com", inventoryId: admin.inventoryId, role: "viewer" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("OWNER_REQUIRED");
  });

  it("rejects a role without an inventory", async () => {
    const admin = await bootstrapAdmin();

    const response = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({ email: "friend@example.com", role: "viewer" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("ROLE_WITHOUT_INVENTORY");
  });

  it("only lets the instance admin grant ownership through an invite", async () => {
    const admin = await bootstrapWithInventory();
    const coOwner = await memberWithRole(admin, admin.inventoryId, "co-owner@example.com", "owner");

    // A cellar owner cannot mint another owner...
    const escalation = await request(app)
      .post("/api/invites")
      .set(auth(coOwner.token))
      .send({ inventoryId: admin.inventoryId, role: "owner" });
    expect(escalation.status).toBe(403);
    expect(escalation.body.error.code).toBe("ADMIN_REQUIRED");

    // ...but the instance admin can, which is how a new cellar is handed over.
    const handover = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({ inventoryId: admin.inventoryId, role: "owner" });
    expect(handover.status).toBe(201);
    expect(handover.body.invite.role).toBe("owner");
  });

  it("404s for an inventory that does not exist", async () => {
    const admin = await bootstrapAdmin();

    const response = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({
        email: "friend@example.com",
        inventoryId: "00000000-0000-4000-8000-000000000000",
        role: "viewer",
      });

    expect(response.status).toBe(404);
  });

  it("requires authentication", async () => {
    const response = await request(app).post("/api/invites").send({ email: "friend@example.com" });
    expect(response.status).toBe(401);
  });
});

describe("GET /api/auth/bootstrap", () => {
  it("reports a fresh install as needing the first user", async () => {
    const response = await request(app).get("/api/auth/bootstrap");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ needsFirstUser: true, allowPublicSignup: false });
  });

  it("reports the instance as initialized after the first registration", async () => {
    await bootstrapAdmin();
    const response = await request(app).get("/api/auth/bootstrap");
    expect(response.body.needsFirstUser).toBe(false);
  });
});
