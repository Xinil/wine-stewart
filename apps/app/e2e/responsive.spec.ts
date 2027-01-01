import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";

type Seed = {
  token: string;
  inventoryId: string;
  wineName: string;
  wineId: string;
  slotCode: string;
  apiBase: string;
};

let seed: Seed;

/**
 * Seeds a cellar through the API so the layout tests do not depend on UI timing:
 * first user -> storage unit -> one wine with two bottles.
 */
async function seedCellar(request: APIRequestContext, baseURL: string): Promise<Seed> {
  const run = Date.now().toString(36);
  // A fixed account so the suite can run repeatedly against the same e2e database.
  const email = process.env.E2E_EMAIL ?? "e2e@example.com";
  const password = process.env.E2E_PASSWORD ?? "e2e-test-password";

  let token: string | null = null;

  const loggedIn = await request.post(`${baseURL}/api/auth/login`, { data: { email, password } });
  if (loggedIn.ok()) {
    token = ((await loggedIn.json()) as { token: string }).token;
  } else {
    const bootstrap = await request.get(`${baseURL}/api/auth/bootstrap`);
    const status = (await bootstrap.json()) as { needsFirstUser: boolean };
    if (!status.needsFirstUser) {
      throw new Error(
        `Cannot sign in as ${email}. Point E2E_BASE_URL at a fresh database or set E2E_EMAIL/E2E_PASSWORD.`
      );
    }
    const registered = await request.post(`${baseURL}/api/auth/register`, {
      data: { displayName: "E2E Runner", email, password },
    });
    expect(registered.ok(), "register first user").toBeTruthy();
    token = ((await registered.json()) as { token: string }).token;
  }

  const auth = { Authorization: `Bearer ${token}` };
  const me = await request.get(`${baseURL}/api/auth/me`, { headers: auth });
  const inventoryId = ((await me.json()) as { memberships: { inventoryId: string }[] }).memberships[0]
    ?.inventoryId;
  expect(inventoryId, "seeded user has a cellar").toBeTruthy();

  // Unique prefix keeps the suite re-runnable against the same database without code clashes.
  const prefix = `E2E-${run}`;
  const unit = await request.post(`${baseURL}/api/inventories/${inventoryId}/storage-units`, {
    headers: auth,
    data: {
      name: "E2E Cellar",
      shortPrefix: prefix,
      unitType: "grid",
      gridColumns: [{ columnLabel: "A", rowCount: 5 }],
    },
  });
  expect(unit.ok(), "seed storage unit").toBeTruthy();

  const wineName = `Reserve ${run}`;
  const added = await request.post(`${baseURL}/api/inventories/${inventoryId}/bottles/add`, {
    headers: auth,
    data: {
      newWine: {
        producer: "E2E Producer",
        name: wineName,
        vintage: 2020,
        color: "red",
        varietal: "Syrah",
      },
      pricePerBottle: 21,
      quantityBought: 2,
      slotDisplayCodes: [`${prefix} A 1`, `${prefix} A 2`],
    },
  });
  expect(added.ok(), "seed wine").toBeTruthy();
  const addedBody = (await added.json()) as {
    wine: { id: string };
    bottles: { id: string }[];
  };

  // Crowd the feed with newer additions, then log a backdated consume: the Consumed filter must
  // still surface it (this is the bug regression guard).
  await request.post(`${baseURL}/api/inventories/${inventoryId}/bottles/add`, {
    headers: auth,
    data: {
      newWine: {
        producer: "E2E Producer",
        name: `Bulk ${run}`,
        vintage: 2021,
        color: "red",
        varietal: "Merlot",
      },
      pricePerBottle: 9,
      quantityBought: 20,
      slotDisplayCodes: [],
    },
  });
  await request.post(`${baseURL}/api/inventories/${inventoryId}/bottles/consume`, {
    headers: auth,
    data: {
      // Consume the second bottle so slot "A 1" stays in stock for the search test below.
      bottleId: (addedBody.bottles[1] ?? addedBody.bottles[0])?.id,
      removalReason: "drank",
      consumedAt: "2026-01-05T19:00:00",
      review: { rating: 7, description: "Backdated for the feed test" },
    },
  });

  return {
    token: token as string,
    inventoryId: inventoryId as string,
    wineName,
    wineId: addedBody.wine.id,
    slotCode: `${prefix} A 1`,
    apiBase: `${baseURL}/api`,
  };
}

async function openSeededSession(context: BrowserContext, page: Page) {
  await page.addInitScript((data) => {
    window.localStorage.setItem("wine-stewart.token", data.token);
    window.localStorage.setItem("wine-stewart.apiBaseUrl", data.apiBase);
    window.localStorage.setItem("wine-stewart.activeInventoryId", data.inventoryId);
  }, seed);

  await page.goto("/inventory");
  // The shell, not a specific row: the list is virtualised, so a large cellar may not render it.
  await expect(page.getByTestId("side-rail").or(page.getByTestId("bottom-bar"))).toBeVisible();
}


async function expectScrollableSheet(page: Page, viewportHeight: number) {
  const scroll = page.getByTestId("wine-modal-scroll");
  const metrics = await scroll.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  // The sheet holds more content than fits: it must actually scroll, not clip.
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

  await scroll.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await page.waitForTimeout(150);

  const lastCard = page.getByText("Shared member ratings").first();
  const box = await lastCard.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeLessThan(viewportHeight);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewportHeight + 1);
}


async function expectBrandMark(page: Page, size: number) {
  const mark = page.getByTestId("brand-mark");
  await expect(mark).toBeVisible();
  const info = await mark.evaluate((el) => {
    const img = el.querySelector("img");
    return {
      width: Math.round(el.getBoundingClientRect().width),
      src: img ? img.currentSrc || img.src : "",
    };
  });
  expect(info.width).toBe(size);
  // The bundled brand asset must actually resolve, not fall back to an empty box.
  expect(info.src).toContain("brand/logo");
}


async function expectInviteLinkCopied(context: BrowserContext, page: Page) {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openSeededSession(context, page);
  await page.goto("/settings");
  await expect(page.getByText("Members & invites", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Create invite" }).click();
  const link = page.getByTestId("invite-link");
  await expect(link).toBeVisible();
  const expected = ((await link.textContent()) ?? "").trim();
  expect(expected).toMatch(/\/register\?invite=/);

  const clipboardApi = await page.evaluate(
    () => Boolean(window.isSecureContext && navigator.clipboard)
  );

  await page.getByTestId("copy-invite-link").click();
  await expect(page.getByTestId("copy-invite-link")).toHaveText("Copied");
  // No error banner: the fallback path must not report a failure it did not have.
  await expect(page.getByText(/blocked the clipboard/)).toHaveCount(0);

  if (clipboardApi) {
    // The clipboard must contain the link, not just the button claiming success.
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboard).toBe(expected);
  }
}


async function expectSearchClear(page: Page) {
  const input = page.getByPlaceholder(/Producer, wine, varietal, region or slot code/);
  await input.fill("merlot");
  const clear = page.getByTestId("field-clear");
  await expect(clear).toBeVisible();

  await clear.click();
  await expect(input).toHaveValue("");
  // Clearing must leave the caret in the box so typing can continue immediately.
  expect(await input.evaluate((el) => el === document.activeElement)).toBe(true);
  await expect(clear).toHaveCount(0);
}

async function expectAdminCreatesCellar(context: BrowserContext, page: Page) {
  await openSeededSession(context, page);
  await page.goto("/admin");
  await expect(page.getByText(/Only the instance admin/)).toHaveCount(0);

  const cellarName = `E2E Handover ${Date.now()}`;
  await page.getByPlaceholder("e.g. Sam's cellar").fill(cellarName);
  await page.getByRole("button", { name: "Create cellar" }).click();

  await expect(page.getByText(cellarName, { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Create invite link" }).click();
  await expect(page.getByTestId("admin-invite-link")).toContainText("/register?invite=");
}


async function expectSpaceInsensitiveSearch(page: Page) {
  await openSeededSession(page.context(), page);
  await page.goto("/inventory");

  const search = page.getByPlaceholder(/Producer, wine, varietal, region or slot code/);
  // Same slot code, spaces removed: "E2E-123 A 1" -> "E2E-123A1".
  await search.fill(seed.slotCode.replace(/\s+/g, ""));
  await expect(page.getByText(seed.wineName, { exact: false }).first()).toBeVisible();

  await search.fill(seed.slotCode);
  await expect(page.getByText(seed.wineName, { exact: false }).first()).toBeVisible();
}


async function expectProducerSuggestions(context: BrowserContext, page: Page) {
  await openSeededSession(context, page);
  await page.goto("/home");
  await page.getByRole("button", { name: "+ Add Wine" }).first().click();
  await page.getByRole("button", { name: "New wine", exact: true }).click();

  // Existing-wine mode lists three wines up front.
  expect(await page.getByTestId("add-wine-result").count()).toBeLessThanOrEqual(3);

  const producer = page.getByTestId("producer-field");
  await producer.fill("E2E Pro");
  await page.getByRole("button", { name: "E2E Producer", exact: true }).click();
  await expect(producer).toHaveValue("E2E Producer");

  const varietal = page.getByTestId("varietal-field");
  await varietal.fill("Merl");
  await page.getByRole("button", { name: "Merlot", exact: true }).click();
  await expect(varietal).toHaveValue("Merlot");

  // Slot chips are capped so the form does not run for pages.
  expect(await page.getByText(/· \d+ free/).count()).toBeLessThanOrEqual(12);
}

async function expectConsumeWineSearch(context: BrowserContext, page: Page) {
  await openSeededSession(context, page);
  await page.goto("/home");
  await page.getByRole("button", { name: "Consume Bottle" }).first().click();

  const search = page.getByTestId("consume-wine-search");
  await search.fill(seed.wineName);
  const result = page.getByTestId("consume-wine-result").first();
  await expect(result).toBeVisible();
  await result.click();

  // Picking the wine fills the slot code, so the rest of the flow is unchanged.
  await expect(page.getByPlaceholder("K 3")).toHaveValue(seed.slotCode);
}

async function expectInventoryTableChrome(page: Page) {
  await openSeededSession(page.context(), page);
  await page.goto("/inventory");

  await expect(page.getByText("Rating", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Shared", { exact: true })).toHaveCount(0);
  // Import/Export live at the bottom of the list, not in the primary action row.
  await expect(page.getByTestId("data-actions")).toBeVisible();
}


async function expectConsumePreset(
  context: BrowserContext,
  page: Page,
  request: APIRequestContext
) {
  await openSeededSession(context, page);

  // A second, unplaced bottle so there are two in-stock bottles and we can target one by id.
  const extra = await request.post(`${seed.apiBase}/inventories/${seed.inventoryId}/bottles/add`, {
    headers: { Authorization: `Bearer ${seed.token}` },
    data: { wineId: seed.wineId, pricePerBottle: 12, quantityBought: 1, slotDisplayCodes: [] },
  });
  const extraBody = (await extra.json()) as { bottles: { id: string }[] };
  const bottleId = extraBody.bottles[0].id;

  await openSeededWine(page);

  await page.getByTestId(`consume-bottle-${bottleId}`).click();
  await page.getByTestId("consume-submit").click();

  // The bottle we pressed Consume on is the one that got consumed.
  await expect
    .poll(async () => {
      const response = await request.get(
        `${seed.apiBase}/inventories/${seed.inventoryId}/wines/${seed.wineId}`,
        { headers: { Authorization: `Bearer ${seed.token}` } }
      );
      const body = (await response.json()) as { bottles: { id: string; status: string }[] };
      return body.bottles.find((bottle) => bottle.id === bottleId)?.status;
    })
    .toBe("consumed");
}

async function expectEditProducerSuggestions(context: BrowserContext, page: Page) {
  await openSeededSession(context, page);
  await openSeededWine(page);
  await page.getByRole("button", { name: "Edit details" }).click();

  const producer = page.getByTestId("edit-producer-field");
  await producer.fill("E2E Pro");
  await page.getByRole("button", { name: "E2E Producer", exact: true }).click();
  await expect(producer).toHaveValue("E2E Producer");
}

async function expectReleaseAndIcons(context: BrowserContext, page: Page) {
  await page.goto("/login");
  const links = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="shortcut icon"]')
    ).map((link) => link.getAttribute("href") ?? "")
  );
  // iOS asks for the root apple-touch-icon; the version query busts its icon cache.
  expect(links).toContain("/apple-touch-icon.png?v=2");
  expect(links.some((href) => href.startsWith("/favicon.ico?v=2"))).toBe(true);

  await openSeededSession(context, page);
  await page.goto("/settings");
  // Painted page background: no white canvas above the app while it boots.
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(background).toBe("rgb(20, 13, 16)");

  await expect(page.getByText(/Beta 20/)).toBeVisible();
}


async function expectRateWine(context: BrowserContext, page: Page) {
  await openSeededSession(context, page);
  await page.goto("/home");
  await page.getByRole("button", { name: "Rate a wine" }).click();

  // The modal opens with at most three suggestions.
  expect(await page.getByTestId("rating-wine-result").count()).toBeLessThanOrEqual(3);

  // The modal opens with at most three suggestions.
  expect(await page.getByTestId("rating-wine-result").count()).toBeLessThanOrEqual(3);

  await page.getByTestId("rating-wine-search").fill(seed.wineName);
  await page.getByTestId("rating-wine-result").first().click();
  await page.getByRole("button", { name: "9", exact: true }).click();
  await page.getByTestId("save-rating").click();

  await expect(page.getByText(/Rated .* 9\/10/)).toBeVisible();
}

async function expectApiToken(context: BrowserContext, page: Page) {
  await openSeededSession(context, page);
  await page.goto("/settings");
  await page.getByTestId("issue-api-token").click();
  await expect(page.getByTestId("api-token-value")).toHaveText(/^ws_/);
}

async function expectDateNow(context: BrowserContext, page: Page) {
  await openSeededSession(context, page);
  await page.goto("/home");
  await page.getByRole("button", { name: "Consume Bottle" }).first().click();

  await page.getByLabel("Pick When").click();
  await page.getByRole("button", { name: "Now", exact: true }).click();
  await expect(page.getByPlaceholder("YYYY-MM-DD HH:mm")).toHaveValue(
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/
  );
}


async function openSeededWine(page: Page) {
  await page.goto("/inventory");
  await page.getByPlaceholder(/Producer, wine, varietal, region or slot code/).fill(seed.wineName);
  await expect(page.getByText(seed.wineName, { exact: false }).first()).toBeVisible();
  await page.getByText(seed.wineName, { exact: false }).first().click();
  await expect(page.getByTestId("wine-modal-panel")).toBeVisible();
}


async function expectModalHeight(context: BrowserContext, page: Page) {
  await openSeededSession(context, page);
  await page.goto("/home");

  await page.getByRole("button", { name: "Rate a wine" }).click();
  const rating = await page.getByTestId("rating-panel").boundingBox();
  expect(Math.round(rating!.height)).toBe(Math.round(844 * 0.85));
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("button", { name: "+ Add Wine" }).click();
  const add = await page.getByTestId("quick-add-panel").boundingBox();
  expect(Math.round(add!.height)).toBe(Math.round(844 * 0.85));
}

async function expectScrollToTop(context: BrowserContext, page: Page) {
  await openSeededSession(context, page);
  await page.goto("/inventory");

  const list = page.getByTestId("inventory-list");
  await list.evaluate((el) => {
    el.scrollTop = 500;
  });
  expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

  // Tapping the tab you are already on jumps back to the top.
  await page.getByRole("link", { name: /Inventory/ }).last().click();
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeLessThan(50);
}

async function expectEditConsumedDate(context: BrowserContext, page: Page, request: APIRequestContext) {
  await openSeededSession(context, page);
  await openSeededWine(page);

  await page.getByTestId("edit-consumed-date").first().click();
  await page.getByTestId("consumed-date-field").fill("2025-03-04");
  await page.getByTestId("save-consumed-date").click();

  await expect
    .poll(async () => {
      const response = await request.get(
        `${seed.apiBase}/inventories/${seed.inventoryId}/wines/${seed.wineId}`,
        { headers: { Authorization: `Bearer ${seed.token}` } }
      );
      const body = (await response.json()) as { bottles: { status: string; consumedAt: string | null }[] };
      return body.bottles
        .filter((bottle) => bottle.status === "consumed" && bottle.consumedAt)
        .map((bottle) => new Date(bottle.consumedAt!).toLocaleDateString("en-CA"))
        .sort()
        .pop();
    })
    .toBe("2025-03-04");
}


async function expectManualRefresh(
  context: BrowserContext,
  page: Page,
  request: APIRequestContext
) {
  await openSeededSession(context, page);
  const counter = page.getByText(/\d+ of \d+ wines/);
  const before = (await counter.textContent()) ?? "";

  const created = await request.post(`${seed.apiBase}/inventories/${seed.inventoryId}/bottles/add`, {
    headers: { Authorization: `Bearer ${seed.token}` },
    data: {
      newWine: {
        producer: "Refresh Co",
        name: `Picked Up ${Date.now()}`,
        vintage: 2022,
        color: "red",
        varietal: "Merlot",
      },
      pricePerBottle: 10,
      quantityBought: 1,
      slotDisplayCodes: [],
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.getByTestId("refresh-button").click();
  await expect.poll(async () => (await counter.textContent()) ?? "").not.toBe(before);
}

async function expectRecentFirst(context: BrowserContext, page: Page, request: APIRequestContext) {
  await openSeededSession(context, page);
  const name = `Newest ${Date.now()}`;
  await request.post(`${seed.apiBase}/inventories/${seed.inventoryId}/bottles/add`, {
    headers: { Authorization: `Bearer ${seed.token}` },
    data: {
      newWine: { producer: "Recent Co", name, vintage: 2023, color: "red", varietal: "Syrah" },
      pricePerBottle: 11,
      quantityBought: 1,
      slotDisplayCodes: [],
    },
  });

  await page.goto("/home");
  await page.getByRole("button", { name: "Rate a wine" }).click();
  await expect(page.getByTestId("rating-wine-result").first()).toContainText(name);
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("button", { name: "Consume Bottle" }).first().click();
  await expect(page.getByTestId("consume-wine-result").first()).toContainText(name);
}

async function expectConsumeAutoCloses(
  context: BrowserContext,
  page: Page,
  request: APIRequestContext
) {
  await openSeededSession(context, page);
  // Its own bottle: consuming the seeded wine would hide it from later in-stock assertions.
  const name = `Closing Bottle ${Date.now()}`;
  await request.post(`${seed.apiBase}/inventories/${seed.inventoryId}/bottles/add`, {
    headers: { Authorization: `Bearer ${seed.token}` },
    data: {
      newWine: { producer: "Auto Close Co", name, vintage: 2021, color: "red", varietal: "Merlot" },
      pricePerBottle: 13,
      quantityBought: 1,
      // Placed, so picking it fills a slot code and the consume button becomes enabled.
      slotDisplayCodes: [`${seed.slotCode.replace(/ A 1$/, "")} A 3`],
    },
  });

  await page.goto("/home");
  await page.getByRole("button", { name: "Consume Bottle" }).first().click();

  await page.getByTestId("consume-wine-search").fill(name);
  await page.getByTestId("consume-wine-result").first().click();
  await page.getByTestId("quick-consume-submit").click();

  // The sheet must close itself on success instead of stranding the user.
  await expect(page.getByTestId("quick-consume-submit")).toHaveCount(0, { timeout: 5000 });
}


// Node's Buffer exists at runtime; the app tsconfig has no node types, so reach it via globalThis.
const nodeBuffer = (
  globalThis as unknown as { Buffer: { from: (data: string, encoding: string) => unknown } }
).Buffer;
const PIXEL_PNG = nodeBuffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
) as never;

async function expectLabelScanFillsFields(context: BrowserContext, page: Page) {
  await openSeededSession(context, page);
  await page.goto("/home");
  await page.getByRole("button", { name: "+ Add Wine" }).click();

  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("scan-label-button").click();
  await (await chooser).setFiles({ name: "label.png", mimeType: "image/png", buffer: PIXEL_PNG });

  // The scan either fills New wine or, when the canned wine already exists, switches to it.
  await expect(page.getByText(/already in your cellar|Filled from the label photo/)).toBeVisible();
  if ((await page.getByTestId("producer-field").count()) === 0) {
    await page.getByRole("button", { name: "New wine", exact: true }).click();
  }
  await expect(page.getByTestId("producer-field")).toHaveValue("Tenuta delle Terre Nere");
  await expect(page.getByPlaceholder("Reserve Rouge")).toHaveValue("Etna Rosso");
  await expect(page.getByPlaceholder("2019")).toHaveValue("2023");
}

async function expectLabelScanMatchesExisting(
  context: BrowserContext,
  page: Page,
  request: APIRequestContext
) {
  await openSeededSession(context, page);
  // Make sure a matching wine exists in the cellar.
  await request.post(`${seed.apiBase}/inventories/${seed.inventoryId}/bottles/add`, {
    headers: { Authorization: `Bearer ${seed.token}` },
    data: {
      newWine: {
        producer: "Tenuta delle Terre Nere",
        name: "Etna Rosso",
        vintage: 2023,
        color: "red",
        varietal: "Nerello Mascalese",
      },
      pricePerBottle: 28,
      quantityBought: 1,
      slotDisplayCodes: [],
    },
  });

  await page.goto("/home");
  await page.getByRole("button", { name: "+ Add Wine" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("scan-label-button").click();
  await (await chooser).setFiles({ name: "label.png", mimeType: "image/png", buffer: PIXEL_PNG });

  await expect(page.getByText(/already in your cellar/)).toBeVisible();
}

async function expectStoredLabelPhoto(
  context: BrowserContext,
  page: Page,
  request: APIRequestContext
) {
  await openSeededSession(context, page);
  const name = `Photo ${Date.now()}`;
  const added = await request.post(`${seed.apiBase}/inventories/${seed.inventoryId}/bottles/add`, {
    headers: { Authorization: `Bearer ${seed.token}` },
    data: {
      newWine: { producer: "Photo Co", name, vintage: 2022, color: "red", varietal: "Merlot" },
      pricePerBottle: 17,
      quantityBought: 1,
      slotDisplayCodes: [],
      labelImage: {
        dataBase64:
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        mime: "image/png",
      },
    },
  });
  expect(added.ok()).toBeTruthy();

  await page.goto("/inventory");
  await page.getByPlaceholder(/Producer, wine, varietal, region or slot code/).fill(name);
  await page.getByText(name, { exact: false }).first().click();
  await expect(page.getByTestId("wine-modal-panel")).toBeVisible();
  await expect(page.getByTestId("wine-label-image")).toBeVisible();
}


async function expectChoosePhotoAndCancel(context: BrowserContext, page: Page) {
  await openSeededSession(context, page);
  await page.goto("/home");
  await page.getByRole("button", { name: "+ Add Wine" }).click();

  // Cancelling the picker must leave the form usable, not stuck in a spinner.
  await page.getByTestId("choose-label-photo").click();
  await page.waitForTimeout(700);
  await expect(page.getByText("Reading label…")).toHaveCount(0);
  await expect(page.getByTestId("choose-label-photo")).toBeVisible();
  await expect(page.getByTestId("choose-label-photo")).toBeEnabled();

  // Choosing a file (not the camera) goes through the same pipeline.
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("choose-label-photo").click();
  await (await chooser).setFiles({ name: "label.png", mimeType: "image/png", buffer: PIXEL_PNG });
  await expect(page.getByText(/already in your cellar|Filled from the label photo/)).toBeVisible();
}

async function expectRatingsPage(context: BrowserContext, page: Page, request: APIRequestContext) {
  await openSeededSession(context, page);
  const rating = 8;
  const posted = await request.post(`${seed.apiBase}/inventories/${seed.inventoryId}/reviews`, {
    headers: { Authorization: `Bearer ${seed.token}` },
    data: { wineId: seed.wineId, rating, description: "Dinner at the restaurant" },
  });
  expect(posted.ok()).toBeTruthy();

  await page.goto("/ratings");
  const search = page.getByTestId("ratings-search");
  await search.fill(seed.wineName);
  const card = page.getByTestId("rating-card").first();
  await expect(card).toContainText(seed.wineName);

  await card.click();
  await expect(page.getByTestId("wine-modal-panel")).toBeVisible();
  await expect(page.getByText("My rating (1–10)")).toBeVisible();
}

async function openWineModal(page: Page) {
  // Filter first: the list is virtualised, so with a big cellar the seeded row may not be rendered.
  await page.getByPlaceholder(/Producer, wine, varietal, region or slot code/).fill(seed.wineName);
  await expect(page.getByText(seed.wineName, { exact: false }).first()).toBeVisible();
  await page
    .getByRole("button")
    .filter({ hasText: seed.wineName })
    .first()
    .click();
  const panel = page.getByTestId("wine-modal-panel");
  await expect(panel).toBeVisible();
  return panel;
}

test.beforeAll(async ({ request, baseURL }) => {
  seed = await seedCellar(request, baseURL ?? "http://127.0.0.1:4000");
});

test.describe("desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("uses the side rail and a full-height drawer for wine details", async ({ page }) => {
    await openSeededSession(page.context(), page);

    await expect(page.getByTestId("side-rail")).toBeVisible();
    await expectBrandMark(page, 24);
    await expect(page.getByTestId("bottom-bar")).toHaveCount(0);

    const panel = await openWineModal(page);
    const box = await panel.boundingBox();
    expect(box, "panel has a box").not.toBeNull();

    // The bug this guards against: a content-height panel floating at the top right.
    expect(box!.height).toBeGreaterThanOrEqual(895);
    expect(box!.width).toBeGreaterThanOrEqual(540);
    expect(box!.width).toBeLessThanOrEqual(580);
    expect(box!.x).toBeGreaterThanOrEqual(1440 - 600);

    await expectScrollableSheet(page, 900);

    const overlay = await page.getByTestId("wine-modal-overlay").boundingBox();
    expect(overlay!.width).toBeGreaterThanOrEqual(1435);
    expect(overlay!.height).toBeGreaterThanOrEqual(895);

    // No horizontal overflow anywhere on the page.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("can choose a photo file and recovers from cancelling the picker", async ({ context, page }) => {
    await expectChoosePhotoAndCancel(context, page);
  });

  test("lists rated wines on the Ratings page with review history", async ({ context, page, request }) => {
    await expectRatingsPage(context, page, request);
  });

  test("scans a label into the add-wine form", async ({ context, page }) => {
    await expectLabelScanFillsFields(context, page);
  });

  test("switches to an existing wine when the label matches", async ({ context, page, request }) => {
    await expectLabelScanMatchesExisting(context, page, request);
  });

  test("shows the stored label photo in wine details", async ({ context, page, request }) => {
    await expectStoredLabelPhoto(context, page, request);
  });

  test("refreshes after a remote change", async ({ context, page, request }) => {
    await expectManualRefresh(context, page, request);
  });

  test("lists the newest wines first in pickers", async ({ context, page, request }) => {
    await expectRecentFirst(context, page, request);
  });

  test("closes the consume sheet on success", async ({ context, page, request }) => {
    await expectConsumeAutoCloses(context, page, request);
  });

  test("scrolls to the top when tapping the active rail item", async ({ context, page }) => {
    await expectScrollToTop(context, page);
  });

  test("re-dates a consumed bottle", async ({ context, page, request }) => {
    await expectEditConsumedDate(context, page, request);
  });

  test("rates an existing wine from home", async ({ context, page }) => {
    await expectRateWine(context, page);
  });

  test("generates a cellar API token", async ({ context, page }) => {
    await expectApiToken(context, page);
  });

  test("sets the date picker to now from inside the popup", async ({ context, page }) => {
    await expectDateNow(context, page);
  });

  test("pre-selects the bottle you pressed Consume on", async ({ context, page, request }) => {
    await expectConsumePreset(context, page, request);
  });

  test("suggests producers when editing a wine", async ({ context, page }) => {
    await expectEditProducerSuggestions(context, page);
  });

  test("serves the beta favicons and version", async ({ context, page }) => {
    await expectReleaseAndIcons(context, page);
  });

  test("suggests existing producers and varietals", async ({ context, page }) => {
    await expectProducerSuggestions(context, page);
  });

  test("searches wines inside the consume modal", async ({ context, page }) => {
    await expectConsumeWineSearch(context, page);
  });

  test("shows Rating and keeps data actions at the bottom", async ({ page }) => {
    await expectInventoryTableChrome(page);
  });

  test("finds a slot code typed without spaces", async ({ page }) => {
    await expectSpaceInsensitiveSearch(page);
  });

  test("keeps secondary actions unfilled", async ({ page }) => {
    await openSeededSession(page.context(), page);
    await page.goto("/home");

    // Only the primary action may look filled; a filled secondary button reads as "selected".
    const consume = page.getByRole("button", { name: "Consume Bottle" }).first();
    await expect(consume).toBeVisible();
    const background = await consume.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(background).toBe("rgba(0, 0, 0, 0)");
  });

  test("clears the inventory search box", async ({ page }) => {
    await openSeededSession(page.context(), page);
    await page.goto("/inventory");
    await expectSearchClear(page);
  });

  test("creates a cellar and its owner invite from admin", async ({ context, page }) => {
    await expectAdminCreatesCellar(context, page);
  });

  test("copies the invite link to the clipboard", async ({ context, page }) => {
    await expectInviteLinkCopied(context, page);
  });

  test("creates a shareable invite link", async ({ page }) => {
    await openSeededSession(page.context(), page);
    await page.goto("/settings");
    await expect(page.getByText("Members & invites", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Create invite" }).click();
    await expect(page.getByText(/\/register\?invite=/).first()).toBeVisible();
    // The created invite is listed so it can be re-shared later.
    await expect(page.getByTestId("invite-history-active").first()).toBeVisible();
  });

  test("copies the invite link without the Clipboard API (plain http)", async ({ context, page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
      const original = document.execCommand.bind(document);
      (window as unknown as { __copied: string[] }).__copied = [];
      document.execCommand = (command: string) => {
        if (command === "copy") {
          const active = document.activeElement as HTMLTextAreaElement | null;
          (window as unknown as { __copied: string[] }).__copied.push(active?.value ?? "");
          return true;
        }
        return original(command);
      };
    });

    await openSeededSession(context, page);
    await page.goto("/settings");
    await page.getByRole("button", { name: "Create invite" }).click();
    await expect(page.getByTestId("invite-link")).toBeVisible();

    await page.getByTestId("copy-invite-link").click();
    await expect(page.getByTestId("copy-invite-link")).toHaveText("Copied");

    const copied = await page.evaluate(
      () => (window as unknown as { __copied: string[] }).__copied[0] ?? ""
    );
    expect(copied).toMatch(/\/register\?invite=/);
  });

  test("requires the password confirmation to match", async ({ page, request }) => {
    // This instance is invite-only, so supply a real token or the submit button stays disabled.
    const invite = await request.post(`${seed.apiBase}/invites`, {
      headers: { Authorization: `Bearer ${seed.token}` },
      data: { inventoryId: seed.inventoryId, role: "viewer" },
    });
    const inviteToken = ((await invite.json()) as { invite: { token: string } }).invite.token;

    await page.goto("/register");
    await page.getByPlaceholder("How your reviews will be signed").fill("Confirm Tester");
    await page.getByPlaceholder(/example\.com/).fill("confirm@example.com");
    await page.getByPlaceholder("At least 8 characters").fill("password-one");
    await page.getByPlaceholder("Type it again").fill("password-two");
    await page.getByPlaceholder("Paste the token from your invite").fill(inviteToken);

    await expect(page.getByText("Passwords do not match.", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create account" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );

    await page.getByPlaceholder("Type it again").fill("password-one");
    await expect(page.getByText("Passwords do not match.", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create account" })).not.toHaveAttribute(
      "aria-disabled",
      "true"
    );
  });

  test("shows consumed events in the activity filter", async ({ page }) => {
    await openSeededSession(page.context(), page);
    await page.goto("/home");
    await expect(page.getByText("Recent activity", { exact: true })).toBeVisible();

    await page
      .locator('[role="button"]')
      .filter({ hasText: /^Consumed$/ })
      .last()
      .click();
    await expect(page.getByText(/Consumed by E2E Runner/, { exact: false }).first()).toBeVisible();
  });

  test("keeps the add-wine sheet inside the viewport", async ({ page }) => {
    await openSeededSession(page.context(), page);
    await page.getByRole("button", { name: "+ Add Wine" }).click();

    const panel = page.getByTestId("quick-add-panel");
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(box!.height).toBeLessThanOrEqual(900);
    expect(box!.y).toBeGreaterThanOrEqual(0);
  });
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("can choose a photo file and recovers from cancelling the picker", async ({ context, page }) => {
    await expectChoosePhotoAndCancel(context, page);
  });

  test("lists rated wines on the Ratings page with review history", async ({ context, page, request }) => {
    await expectRatingsPage(context, page, request);
  });

  test("scans a label into the add-wine form", async ({ context, page }) => {
    await expectLabelScanFillsFields(context, page);
  });

  test("switches to an existing wine when the label matches", async ({ context, page, request }) => {
    await expectLabelScanMatchesExisting(context, page, request);
  });

  test("shows the stored label photo in wine details", async ({ context, page, request }) => {
    await expectStoredLabelPhoto(context, page, request);
  });

  test("opens sheet modals at 85% of the viewport", async ({ context, page }) => {
    await expectModalHeight(context, page);
  });

  test("refreshes after a remote change", async ({ context, page, request }) => {
    await expectManualRefresh(context, page, request);
  });

  test("lists the newest wines first in pickers", async ({ context, page, request }) => {
    await expectRecentFirst(context, page, request);
  });

  test("closes the consume sheet on success", async ({ context, page, request }) => {
    await expectConsumeAutoCloses(context, page, request);
  });

  test("scrolls to the top when tapping the active tab", async ({ context, page }) => {
    await expectScrollToTop(context, page);
  });

  test("re-dates a consumed bottle", async ({ context, page, request }) => {
    await expectEditConsumedDate(context, page, request);
  });

  test("rates an existing wine from home", async ({ context, page }) => {
    await expectRateWine(context, page);
  });

  test("generates a cellar API token", async ({ context, page }) => {
    await expectApiToken(context, page);
  });

  test("sets the date picker to now from inside the popup", async ({ context, page }) => {
    await expectDateNow(context, page);
  });

  test("pre-selects the bottle you pressed Consume on", async ({ context, page, request }) => {
    await expectConsumePreset(context, page, request);
  });

  test("suggests producers when editing a wine", async ({ context, page }) => {
    await expectEditProducerSuggestions(context, page);
  });

  test("serves the beta favicons and version", async ({ context, page }) => {
    await expectReleaseAndIcons(context, page);
  });

  test("suggests existing producers and varietals", async ({ context, page }) => {
    await expectProducerSuggestions(context, page);
  });

  test("searches wines inside the consume modal", async ({ context, page }) => {
    await expectConsumeWineSearch(context, page);
  });

  test("shows Rating and keeps data actions at the bottom", async ({ page }) => {
    await expectInventoryTableChrome(page);
  });

  test("finds a slot code typed without spaces", async ({ page }) => {
    await expectSpaceInsensitiveSearch(page);
  });

  test("clears the inventory search box", async ({ page }) => {
    await openSeededSession(page.context(), page);
    await page.goto("/inventory");
    await expectSearchClear(page);
  });

  test("creates a cellar and its owner invite from admin", async ({ context, page }) => {
    await expectAdminCreatesCellar(context, page);
  });

  test("copies the invite link to the clipboard", async ({ context, page }) => {
    await expectInviteLinkCopied(context, page);
  });

  test("creates a shareable invite link", async ({ page }) => {
    await openSeededSession(page.context(), page);
    await page.goto("/settings");
    await expect(page.getByText("Members & invites", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Create invite" }).click();
    await expect(page.getByText(/\/register\?invite=/).first()).toBeVisible();
    // The created invite is listed so it can be re-shared later.
    await expect(page.getByTestId("invite-history-active").first()).toBeVisible();
  });

  test("uses the bottom bar and an 85% sheet for wine details", async ({ page }) => {
    await openSeededSession(page.context(), page);

    await expect(page.getByTestId("bottom-bar")).toBeVisible();
    await expectBrandMark(page, 20);
    await expect(page.getByTestId("side-rail")).toHaveCount(0);

    const panel = await openWineModal(page);
    const box = await panel.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(388);
    expect(box!.width).toBeLessThanOrEqual(392);
    // Sheet modals occupy ~85% of the viewport so the close button stays reachable.
    expect(Math.round(box!.height)).toBe(Math.round(844 * 0.85));
    expect(box!.x).toBeLessThanOrEqual(1);

    await expectScrollableSheet(page, 844);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
