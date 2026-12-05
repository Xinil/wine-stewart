import type { Express } from "express";
import request from "supertest";
import type { MemberRole, PublicUser } from "@wine-stewart/shared";
import { createApp } from "../src/app.js";

export const app: Express = createApp();
export const PASSWORD = "correct-horse-battery-staple";

export interface Account {
  token: string;
  user: PublicUser;
}

export function auth(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

export function register(
  email: string,
  extra: { displayName?: string; inviteToken?: string; password?: string } = {}
) {
  return request(app)
    .post("/api/auth/register")
    .send({
      email,
      password: extra.password ?? PASSWORD,
      displayName: extra.displayName ?? "Test Account",
      ...(extra.inviteToken ? { inviteToken: extra.inviteToken } : {}),
    });
}

/** Creates the very first account, which becomes the instance admin and inventory owner. */
export async function bootstrapAdmin(email = "admin@example.com"): Promise<Account> {
  const response = await register(email, { displayName: "Cellar Admin" });
  if (response.status !== 201) {
    throw new Error(`Bootstrap failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return { token: response.body.token, user: response.body.user };
}

export async function createInstanceInvite(adminToken: string, email: string): Promise<string> {
  const response = await request(app).post("/api/invites").set(auth(adminToken)).send({ email });
  if (response.status !== 201) {
    throw new Error(`Invite failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return response.body.invite.token as string;
}

/** Admin-invited account: valid login, but no inventory membership yet. */
export async function createInvitedUser(adminToken: string, email: string): Promise<Account> {
  const inviteToken = await createInstanceInvite(adminToken, email);
  const response = await register(email, { inviteToken, displayName: "Invited Member" });
  if (response.status !== 201) {
    throw new Error(`Invited register failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return { token: response.body.token, user: response.body.user };
}

export async function addExistingMember(
  ownerToken: string,
  inventoryId: string,
  email: string,
  role: MemberRole
): Promise<void> {
  const response = await request(app)
    .post("/api/invites")
    .set(auth(ownerToken))
    .send({ email, inventoryId, role });
  if (response.status !== 200) {
    throw new Error(`Add member failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
}

/** Bootstraps admin, then returns their single inventory id. */
export async function bootstrapWithInventory(): Promise<Account & { inventoryId: string }> {
  const admin = await bootstrapAdmin();
  const list = await request(app).get("/api/inventories").set(auth(admin.token));
  const inventoryId = list.body[0]?.inventoryId as string | undefined;
  if (!inventoryId) throw new Error("Bootstrap inventory missing");
  return { ...admin, inventoryId };
}

// ---- Phase 3 helpers ----

export function winePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    producer: "Test Producer",
    name: "Test Reserve",
    vintage: 2019,
    color: "red",
    varietal: "Syrah",
    country: "France",
    region: "Rhone",
    appellation: null,
    drinkFrom: "2024-01-01",
    drinkBy: "2032-12-31",
    ...overrides,
  };
}

export function createUnit(token: string, inventoryId: string, body: Record<string, unknown>) {
  return request(app)
    .post(`/api/inventories/${inventoryId}/storage-units`)
    .set(auth(token))
    .send(body);
}

export function listUnits(token: string, inventoryId: string) {
  return request(app).get(`/api/inventories/${inventoryId}/storage-units`).set(auth(token));
}

export function addBottles(token: string, inventoryId: string, body: Record<string, unknown>) {
  return request(app)
    .post(`/api/inventories/${inventoryId}/bottles/add`)
    .set(auth(token))
    .send(body);
}

export function listWines(token: string, inventoryId: string) {
  return request(app).get(`/api/inventories/${inventoryId}/wines`).set(auth(token));
}

export function wineDetail(token: string, inventoryId: string, wineId: string) {
  return request(app).get(`/api/inventories/${inventoryId}/wines/${wineId}`).set(auth(token));
}

export function moveBottle(
  token: string,
  inventoryId: string,
  bottleId: string,
  targetSlotDisplayCode: string
) {
  return request(app)
    .patch(`/api/inventories/${inventoryId}/bottles/${bottleId}/move`)
    .set(auth(token))
    .send({ targetSlotDisplayCode });
}

export function consumeBottle(token: string, inventoryId: string, body: Record<string, unknown>) {
  return request(app)
    .post(`/api/inventories/${inventoryId}/bottles/consume`)
    .set(auth(token))
    .send(body);
}

export function postReview(token: string, inventoryId: string, body: Record<string, unknown>) {
  return request(app)
    .post(`/api/inventories/${inventoryId}/reviews`)
    .set(auth(token))
    .send(body);
}

export function getSummary(token: string, inventoryId: string) {
  return request(app).get(`/api/inventories/${inventoryId}/summary`).set(auth(token));
}

export function exportCsv(token: string, inventoryId: string) {
  return request(app).get(`/api/inventories/${inventoryId}/export.csv`).set(auth(token));
}

/** Creates an invited user and grants them a role on the admin's inventory. */
export async function memberWithRole(
  admin: Account,
  inventoryId: string,
  email: string,
  role: MemberRole
): Promise<Account> {
  const member = await createInvitedUser(admin.token, email);
  await addExistingMember(admin.token, inventoryId, email, role);
  return member;
}
