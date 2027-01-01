import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createServer, type Server } from "node:http";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addBottles,
  app,
  auth,
  bootstrapWithInventory,
  memberWithRole,
  wineDetail,
  winePayload,
} from "./helpers.js";

/** Tiny stand-in for the LiteLLM vision endpoint: returns a canned label extraction. */
let vision: Server;
let visionUrl = "";
let lastVisionBody: unknown = null;

const CANNED = {
  producer: "Tenuta delle Terre Nere",
  name: "Etna Rosso",
  vintage: "2023",
  color: "red",
  varietal: null,
  country: "Italy",
  region: "Sicily",
  appellation: "Etna Rosso DOC",
  confidence: 0.95,
};

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
).toString("base64");

let imageDir = "";

beforeAll(async () => {
  imageDir = await mkdtemp(join(tmpdir(), "wine-label-test-"));
  process.env.IMAGE_DIR = imageDir;

  vision = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      lastVisionBody = JSON.parse(body);
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(CANNED) } }],
        })
      );
    });
  });
  await new Promise<void>((resolve) => vision.listen(0, "127.0.0.1", resolve));
  const address = vision.address();
  const port = typeof address === "object" && address ? address.port : 0;
  visionUrl = `http://127.0.0.1:${port}/v1`;

  process.env.VISION_API_URL = visionUrl;
  process.env.VISION_MODEL = "image-processing";
  process.env.VISION_API_KEY = "test-key";
});

afterAll(async () => {
  if (vision) await new Promise<void>((resolve) => vision.close(() => resolve()));
  delete process.env.VISION_API_URL;
  delete process.env.VISION_MODEL;
  delete process.env.VISION_API_KEY;
  delete process.env.IMAGE_DIR;
});

describe("POST /wines/scan", () => {
  it("extracts fields and reports no match for a new wine", async () => {
    const admin = await bootstrapWithInventory();
    const response = await request(app)
      .post(`/api/inventories/${admin.inventoryId}/wines/scan`)
      .set(auth(admin.token))
      .send({ dataBase64: PIXEL, mime: "image/png" });

    expect(response.status).toBe(200);
    expect(response.body.fields).toMatchObject({
      producer: "Tenuta delle Terre Nere",
      name: "Etna Rosso",
      vintage: 2023,
      color: "red",
      country: "Italy",
      region: "Sicily",
      confidence: 0.95,
    });
    expect(response.body.match).toBeNull();

    const sent = lastVisionBody as {
      model: string;
      messages: { content: { type: string; image_url?: { url: string } }[] }[];
    };
    expect(sent.model).toBe("image-processing");
    expect(sent.messages[0].content[1].image_url?.url.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("returns the existing wine when the label matches one already in the cellar", async () => {
    const admin = await bootstrapWithInventory();
    const added = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload({ producer: "Tenuta delle Terre Nere", name: "Etna Rosso", vintage: 2023 }),
      pricePerBottle: 28,
      quantityBought: 2,
      slotDisplayCodes: [],
    });
    expect(added.status).toBe(201);

    const response = await request(app)
      .post(`/api/inventories/${admin.inventoryId}/wines/scan`)
      .set(auth(admin.token))
      .send({ dataBase64: PIXEL, mime: "image/png" });

    expect(response.status).toBe(200);
    expect(response.body.match?.id).toBe(added.body.wine.id);
    expect(response.body.match?.inStockCount).toBe(2);
  });

  it("refuses viewers and reports when scanning is not configured", async () => {
    const admin = await bootstrapWithInventory();
    const viewer = await memberWithRole(admin, admin.inventoryId, "scan-viewer@example.com", "viewer");

    const forbidden = await request(app)
      .post(`/api/inventories/${admin.inventoryId}/wines/scan`)
      .set(auth(viewer.token))
      .send({ dataBase64: PIXEL, mime: "image/png" });
    expect(forbidden.status).toBe(403);

    const saved = { url: process.env.VISION_API_URL, model: process.env.VISION_MODEL, key: process.env.VISION_API_KEY };
    delete process.env.VISION_API_URL;
    const unconfigured = await request(app)
      .post(`/api/inventories/${admin.inventoryId}/wines/scan`)
      .set(auth(admin.token))
      .send({ dataBase64: PIXEL, mime: "image/png" });
    process.env.VISION_API_URL = saved.url;
    process.env.VISION_MODEL = saved.model;
    process.env.VISION_API_KEY = saved.key;

    expect(unconfigured.status).toBe(503);
    expect(unconfigured.body.error.code).toBe("SCAN_NOT_CONFIGURED");
  });
});

describe("label image storage", () => {
  it("stores the photo as a file on disk and serves it back", async () => {
    const admin = await bootstrapWithInventory();
    const added = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload({ name: "Photo Wine" }),
      pricePerBottle: 30,
      quantityBought: 1,
      slotDisplayCodes: [],
    });
    const wineId = added.body.wine.id as string;

    const put = await request(app)
      .put(`/api/inventories/${admin.inventoryId}/wines/${wineId}/label`)
      .set(auth(admin.token))
      .send({ dataBase64: PIXEL, mime: "image/png" });
    expect(put.status).toBe(200);
    expect(put.body.hasLabelImage).toBe(true);

    // A file named after the wine exists in IMAGE_DIR (not a database blob).
    const files = await readdir(imageDir);
    expect(files).toContain(`${wineId}.png`);

    const detail = await wineDetail(admin.token, admin.inventoryId, wineId);
    expect(detail.body.wine.hasLabelImage).toBe(true);
    expect(detail.body.wine.labelImageUpdatedAt).toBeTruthy();

    const image = await request(app)
      .get(`/api/inventories/${admin.inventoryId}/wines/${wineId}/label`)
      .set(auth(admin.token))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(image.status).toBe(200);
    expect(image.headers["content-type"]).toContain("image/png");
    expect(Buffer.compare(image.body, Buffer.from(PIXEL, "base64"))).toBe(0);

    const removed = await request(app)
      .delete(`/api/inventories/${admin.inventoryId}/wines/${wineId}/label`)
      .set(auth(admin.token));
    expect(removed.status).toBe(200);
    const after = await request(app)
      .get(`/api/inventories/${admin.inventoryId}/wines/${wineId}/label`)
      .set(auth(admin.token));
    expect(after.status).toBe(404);
  });

  it("saves the label photo sent with a new bottle add", async () => {
    const admin = await bootstrapWithInventory();
    const added = await addBottles(admin.token, admin.inventoryId, {
      newWine: winePayload({ name: "Scanned At Add" }),
      pricePerBottle: 18,
      quantityBought: 1,
      slotDisplayCodes: [],
      labelImage: { dataBase64: PIXEL, mime: "image/png" },
    });
    expect(added.status).toBe(201);
    expect(added.body.wine.hasLabelImage).toBe(true);
  });
});
