import { describe, expect, it } from "vitest";
import express, { type Express } from "express";
import request from "supertest";
import { errorHandler } from "../src/http/errors.js";
import { requireAuth } from "../src/middleware/require-auth.js";
import {
  INVENTORY_OWNER_ROLES,
  INVENTORY_READ_ROLES,
  INVENTORY_WRITE_ROLES,
  requireInventoryRole,
} from "../src/middleware/inventory-role.js";
import {
  addExistingMember,
  auth,
  bootstrapWithInventory,
  createInvitedUser,
} from "./helpers.js";

/**
 * Phase 2 ships no inventory-scoped CRUD routes yet, so the middleware is exercised
 * through throwaway routes with the same role sets the real routers will use.
 */
function createProbeApp(): Express {
  const probe = express();
  probe.use(express.json());

  probe.get(
    "/inventories/:inventoryId/read",
    requireAuth,
    requireInventoryRole(...INVENTORY_READ_ROLES),
    (req, res) => {
      res.json({ ok: true, role: req.membership?.role });
    }
  );

  probe.post(
    "/inventories/:inventoryId/write",
    requireAuth,
    requireInventoryRole(...INVENTORY_WRITE_ROLES),
    (req, res) => {
      res.json({ ok: true, role: req.membership?.role });
    }
  );

  // Uses :id to prove both parameter names resolve.
  probe.delete(
    "/inventories/:id/owner",
    requireAuth,
    requireInventoryRole(...INVENTORY_OWNER_ROLES),
    (req, res) => {
      res.json({ ok: true, role: req.membership?.role });
    }
  );

  probe.use(errorHandler);
  return probe;
}

const probe = createProbeApp();

async function membersOfOneInventory() {
  const admin = await bootstrapWithInventory();
  const editor = await createInvitedUser(admin.token, "editor@example.com");
  const viewer = await createInvitedUser(admin.token, "viewer@example.com");
  const outsider = await createInvitedUser(admin.token, "outsider@example.com");
  await addExistingMember(admin.token, admin.inventoryId, "editor@example.com", "editor");
  await addExistingMember(admin.token, admin.inventoryId, "viewer@example.com", "viewer");
  return { admin, editor, viewer, outsider };
}

describe("requireInventoryRole", () => {
  it("lets an owner read, write, and manage", async () => {
    const { admin } = await membersOfOneInventory();
    const headers = auth(admin.token);

    const read = await request(probe).get(`/inventories/${admin.inventoryId}/read`).set(headers);
    expect(read.status).toBe(200);
    expect(read.body.role).toBe("owner");

    const write = await request(probe).post(`/inventories/${admin.inventoryId}/write`).set(headers);
    expect(write.status).toBe(200);

    const manage = await request(probe).delete(`/inventories/${admin.inventoryId}/owner`).set(headers);
    expect(manage.status).toBe(200);
  });

  it("lets an editor write but not manage members", async () => {
    const { admin, editor } = await membersOfOneInventory();
    const headers = auth(editor.token);

    const read = await request(probe).get(`/inventories/${admin.inventoryId}/read`).set(headers);
    expect(read.status).toBe(200);

    const write = await request(probe).post(`/inventories/${admin.inventoryId}/write`).set(headers);
    expect(write.status).toBe(200);

    const manage = await request(probe).delete(`/inventories/${admin.inventoryId}/owner`).set(headers);
    expect(manage.status).toBe(403);
    expect(manage.body.error.code).toBe("ROLE_REQUIRED");
  });

  it("lets a viewer read but never write bottles or storage", async () => {
    const { admin, viewer } = await membersOfOneInventory();
    const headers = auth(viewer.token);

    const read = await request(probe).get(`/inventories/${admin.inventoryId}/read`).set(headers);
    expect(read.status).toBe(200);
    expect(read.body.role).toBe("viewer");

    const write = await request(probe).post(`/inventories/${admin.inventoryId}/write`).set(headers);
    expect(write.status).toBe(403);
    expect(write.body.error.code).toBe("ROLE_REQUIRED");
  });

  it("hides inventory data from authenticated non-members", async () => {
    const { admin, outsider } = await membersOfOneInventory();

    const response = await request(probe)
      .get(`/inventories/${admin.inventoryId}/read`)
      .set(auth(outsider.token));

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  it("404s for an inventory that does not exist", async () => {
    const { admin } = await membersOfOneInventory();

    const response = await request(probe)
      .get("/inventories/00000000-0000-4000-8000-000000000000/read")
      .set(auth(admin.token));

    expect(response.status).toBe(404);
  });

  it("400s for a malformed inventory id", async () => {
    const { admin } = await membersOfOneInventory();

    const response = await request(probe)
      .get("/inventories/not-a-uuid/read")
      .set(auth(admin.token));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVENTORY_ID_INVALID");
  });

  it("requires authentication before any role check", async () => {
    const { admin } = await membersOfOneInventory();

    const response = await request(probe).get(`/inventories/${admin.inventoryId}/read`);
    expect(response.status).toBe(401);
  });
});
