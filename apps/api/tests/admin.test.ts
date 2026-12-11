import { describe, expect, it } from "vitest";
import request from "supertest";
import {
  app,
  auth,
  bootstrapWithInventory,
  memberWithRole,
  register,
} from "./helpers.js";

describe("instance admin", () => {
  it("creates a cellar for somebody else without joining it", async () => {
    const admin = await bootstrapWithInventory();

    const created = await request(app)
      .post("/api/admin/inventories")
      .set(auth(admin.token))
      .send({ name: "Sam's Cellar" });

    expect(created.status).toBe(201);
    expect(created.body.name).toBe("Sam's Cellar");

    // The admin manages it but is not a member, so it never appears in their own switcher.
    const mine = await request(app).get("/api/inventories").set(auth(admin.token));
    expect(mine.body.map((entry: { inventoryId: string }) => entry.inventoryId)).not.toContain(
      created.body.id
    );

    const all = await request(app).get("/api/admin/inventories").set(auth(admin.token));
    expect(all.status).toBe(200);
    expect(all.body.map((entry: { id: string }) => entry.id)).toContain(created.body.id);
  });

  it("is closed to everybody who is not the instance admin", async () => {
    const admin = await bootstrapWithInventory();
    const member = await memberWithRole(admin, admin.inventoryId, "not-admin@example.com", "owner");

    expect((await request(app).get("/api/admin/inventories").set(auth(member.token))).status).toBe(403);
    expect(
      (
        await request(app)
          .post("/api/admin/inventories")
          .set(auth(member.token))
          .send({ name: "Nope" })
      ).status
    ).toBe(403);
  });

  it("hands a new cellar over with an owner invite, leaving the admin's cellar private", async () => {
    const admin = await bootstrapWithInventory();
    const created = await request(app)
      .post("/api/admin/inventories")
      .set(auth(admin.token))
      .send({ name: "Friend Cellar" });

    const invite = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({ inventoryId: created.body.id, role: "owner", expiresInDays: 30 });
    expect(invite.status).toBe(201);
    expect(invite.body.invite.role).toBe("owner");

    const joiner = await register("new-owner@example.com", {
      inviteToken: invite.body.invite.token,
      displayName: "New Owner",
    });
    expect(joiner.status).toBe(201);

    const theirs = await request(app).get("/api/inventories").set(auth(joiner.body.token));
    expect(theirs.body).toHaveLength(1);
    expect(theirs.body[0]).toMatchObject({ inventoryId: created.body.id, role: "owner" });

    // Owner of their own cellar, still locked out of the admin's.
    const foreign = await request(app)
      .get(`/api/inventories/${admin.inventoryId}/summary`)
      .set(auth(joiner.body.token));
    expect([403, 404]).toContain(foreign.status);
  });
});

describe("invite history", () => {
  it("lists invites with status so links can be re-shared", async () => {
    const admin = await bootstrapWithInventory();

    const created = await request(app)
      .post("/api/invites")
      .set(auth(admin.token))
      .send({ inventoryId: admin.inventoryId, role: "viewer" });

    const history = await request(app)
      .get(`/api/invites?inventoryId=${admin.inventoryId}`)
      .set(auth(admin.token));
    expect(history.status).toBe(200);
    expect(history.body[0]).toMatchObject({
      token: created.body.invite.token,
      role: "viewer",
      status: "active",
      path: created.body.invite.path,
    });

    await register("history-user@example.com", { inviteToken: created.body.invite.token });

    const after = await request(app)
      .get(`/api/invites?inventoryId=${admin.inventoryId}`)
      .set(auth(admin.token));
    expect(after.body[0].status).toBe("used");
  });

  it("refuses invite history to non-owner members", async () => {
    const admin = await bootstrapWithInventory();
    const editor = await memberWithRole(admin, admin.inventoryId, "editor-history@example.com", "editor");

    const response = await request(app)
      .get(`/api/invites?inventoryId=${admin.inventoryId}`)
      .set(auth(editor.token));
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("OWNER_REQUIRED");
  });
});
