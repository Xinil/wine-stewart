import { describe, expect, it } from "vitest";
import request from "supertest";
import { app, auth, bootstrapWithInventory, memberWithRole } from "./helpers.js";

async function issueToken(token: string, inventoryId: string): Promise<string> {
  const response = await request(app)
    .post(`/api/inventories/${inventoryId}/api-token`)
    .set(auth(token))
    .send({});
  if (response.status !== 201) {
    throw new Error(`Token issue failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return response.body.token as string;
}

function ext(token: string) {
  return request(app).get("/api/ext").set({ Authorization: `Bearer ${token}` });
}

describe("cellar API tokens", () => {
  it("issues a long-lived token to the owner and describes the cellar to it", async () => {
    const owner = await bootstrapWithInventory();
    const token = await issueToken(owner.token, owner.inventoryId);

    expect(token.startsWith("ws_")).toBe(true);

    const info = await request(app)
      .get(`/api/inventories/${owner.inventoryId}/api-token`)
      .set(auth(owner.token));
    expect(info.body).toMatchObject({ exists: true });
    expect(info.body.createdAt).toBeTruthy();

    const discovery = await ext(token);
    expect(discovery.status).toBe(200);
    expect(discovery.body.inventory.id).toBe(owner.inventoryId);
    expect(discovery.body.endpoints).toContain("POST /api/ext/wines");
  });

  it("rejects missing, unknown and revoked tokens", async () => {
    const owner = await bootstrapWithInventory();
    expect((await request(app).get("/api/ext")).status).toBe(401);
    expect((await ext("ws_not-a-real-token")).status).toBe(401);

    const token = await issueToken(owner.token, owner.inventoryId);
    expect((await ext(token)).status).toBe(200);

    await request(app)
      .delete(`/api/inventories/${owner.inventoryId}/api-token`)
      .set(auth(owner.token));
    expect((await ext(token)).status).toBe(401);
  });

  it("keeps viewers and editors away from token management", async () => {
    const owner = await bootstrapWithInventory();
    const editor = await memberWithRole(owner, owner.inventoryId, "editor-token@example.com", "editor");

    const response = await request(app)
      .post(`/api/inventories/${owner.inventoryId}/api-token`)
      .set(auth(editor.token))
      .send({});
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("OWNER_REQUIRED");
  });
});

describe("external API", () => {
  it("finds instead of duplicating a wine with the same producer, name and vintage", async () => {
    const owner = await bootstrapWithInventory();
    const token = await issueToken(owner.token, owner.inventoryId);

    const wine = {
      producer: "Château Agent",
      name: "Cuvée Automatique",
      vintage: 2020,
      color: "red",
      varietal: "Merlot",
    };

    const first = await request(app)
      .post("/api/ext/wines")
      .set({ Authorization: `Bearer ${token}` })
      .send(wine);
    expect(first.status).toBe(201);
    expect(first.body.created).toBe(true);

    const second = await request(app)
      .post("/api/ext/wines")
      .set({ Authorization: `Bearer ${token}` })
      .send({ ...wine, producer: "  château   AGENT " });
    expect(second.status).toBe(200);
    expect(second.body.created).toBe(false);
    expect(second.body.wine.id).toBe(first.body.wine.id);

    const list = await request(app)
      .get("/api/ext/wines")
      .set({ Authorization: `Bearer ${token}` });
    expect(list.body.filter((entry: { name: string }) => entry.name === wine.name)).toHaveLength(1);
  });

  it("adds bottles to a wine and reuses it when newWine matches an existing one", async () => {
    const owner = await bootstrapWithInventory();
    const token = await issueToken(owner.token, owner.inventoryId);

    const first = await request(app)
      .post("/api/ext/bottles")
      .set({ Authorization: `Bearer ${token}` })
      .send({
        newWine: {
          producer: "Agent Estate",
          name: "Bottle Maker",
          vintage: 2021,
          color: "white",
          varietal: "Chardonnay",
        },
        pricePerBottle: 22,
        quantityBought: 2,
        slotDisplayCodes: [],
      });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post("/api/ext/bottles")
      .set({ Authorization: `Bearer ${token}` })
      .send({
        newWine: {
          producer: "agent estate",
          name: "bottle maker",
          vintage: 2021,
          color: "white",
          varietal: "Chardonnay",
        },
        pricePerBottle: 22,
        quantityBought: 1,
        slotDisplayCodes: [],
      });
    expect(second.status).toBe(201);
    expect(second.body.wine.id).toBe(first.body.wine.id);

    const list = await request(app)
      .get("/api/ext/wines")
      .set({ Authorization: `Bearer ${token}` });
    const matches = list.body.filter((entry: { name: string }) => entry.name === "Bottle Maker");
    expect(matches).toHaveLength(1);
    expect(matches[0].inStockCount).toBe(3);
  });

  it("scopes a token to its own cellar", async () => {
    const admin = await bootstrapWithInventory();
    const created = await request(app)
      .post("/api/admin/inventories")
      .set(auth(admin.token))
      .send({ name: "Other Cellar" });

    const otherToken = await issueToken(admin.token, created.body.id);
    const ownToken = await issueToken(admin.token, admin.inventoryId);

    await request(app)
      .post("/api/ext/wines")
      .set({ Authorization: `Bearer ${ownToken}` })
      .send({
        producer: "Private",
        name: "Owner Only",
        vintage: 2019,
        color: "red",
        varietal: "Syrah",
      });

    const otherList = await request(app)
      .get("/api/ext/wines")
      .set({ Authorization: `Bearer ${otherToken}` });
    expect(otherList.body).toHaveLength(0);

    const ownList = await request(app)
      .get("/api/ext/wines")
      .set({ Authorization: `Bearer ${ownToken}` });
    expect(ownList.body.some((entry: { name: string }) => entry.name === "Owner Only")).toBe(true);
  });
});
