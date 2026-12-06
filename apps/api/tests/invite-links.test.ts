import { describe, expect, it } from "vitest";
import request from "supertest";
import { app, auth, bootstrapAdmin, bootstrapWithInventory, register } from "./helpers.js";

describe("shareable invite links", () => {
  it("mints a link invite without an email and redeems it for that cellar only", async () => {
    const owner = await bootstrapWithInventory();

    const created = await request(app)
      .post("/api/invites")
      .set(auth(owner.token))
      .send({ inventoryId: owner.inventoryId, role: "editor", expiresInDays: 3 });

    expect(created.status).toBe(201);
    expect(created.body.mode).toBe("invite");
    expect(created.body.invite.email).toBeNull();
    expect(created.body.invite.role).toBe("editor");
    expect(created.body.invite.path).toBe(`/register?invite=${created.body.invite.token}`);

    const token = created.body.invite.token as string;
    const joiner = await register("link-joiner@example.com", {
      inviteToken: token,
      displayName: "Link Joiner",
    });
    expect(joiner.status).toBe(201);

    const memberships = await request(app)
      .get("/api/inventories")
      .set(auth(joiner.body.token));
    expect(memberships.body).toHaveLength(1);
    expect(memberships.body[0]).toMatchObject({
      inventoryId: owner.inventoryId,
      role: "editor",
    });

    // A cellar they were not invited to stays invisible / forbidden.
    const foreign = await request(app)
      .get(`/api/inventories/00000000-0000-4000-8000-000000000000/summary`)
      .set(auth(joiner.body.token));
    expect([403, 404]).toContain(foreign.status);
  });

  it("is single use", async () => {
    const owner = await bootstrapWithInventory();
    const created = await request(app)
      .post("/api/invites")
      .set(auth(owner.token))
      .send({ inventoryId: owner.inventoryId, role: "viewer" });
    const token = created.body.invite.token as string;

    const first = await register("first-use@example.com", { inviteToken: token });
    expect(first.status).toBe(201);

    const second = await register("second-use@example.com", { inviteToken: token });
    expect(second.status).toBe(400);
    expect(second.body.error.code).toBe("INVITE_ALREADY_USED");
  });

  it("still binds an emailed invite to that address", async () => {
    const owner = await bootstrapWithInventory();
    const created = await request(app)
      .post("/api/invites")
      .set(auth(owner.token))
      .send({ email: "expected@example.com", inventoryId: owner.inventoryId, role: "viewer" });

    const token = created.body.invite.token as string;
    const wrong = await register("someone-else@example.com", { inviteToken: token });
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.code).toBe("INVITE_EMAIL_MISMATCH");
  });

  it("refuses an account invite with no email", async () => {
    const admin = await bootstrapAdmin();
    const response = await request(app).post("/api/invites").set(auth(admin.token)).send({});
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
});
