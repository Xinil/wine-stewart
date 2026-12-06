import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";

type Seed = {
  token: string;
  inventoryId: string;
  wineName: string;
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
      bottleId: addedBody.bottles[0]?.id,
      removalReason: "drank",
      consumedAt: "2026-01-05T19:00:00",
      review: { rating: 7, description: "Backdated for the feed test" },
    },
  });

  return { token: token as string, inventoryId: inventoryId as string, wineName, apiBase: `${baseURL}/api` };
}

async function openSeededSession(context: BrowserContext, page: Page) {
  await page.addInitScript((data) => {
    window.localStorage.setItem("wine-stewart.token", data.token);
    window.localStorage.setItem("wine-stewart.apiBaseUrl", data.apiBase);
    window.localStorage.setItem("wine-stewart.activeInventoryId", data.inventoryId);
  }, seed);

  await page.goto("/inventory");
  await expect(page.getByText(seed.wineName, { exact: false }).first()).toBeVisible();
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

async function openWineModal(page: Page) {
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

  test("creates a shareable invite link", async ({ page }) => {
    await openSeededSession(page.context(), page);
    await page.goto("/settings");
    await expect(page.getByText("Members & invites", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Create invite" }).click();
    await expect(page.getByText(/\/register\?invite=/).first()).toBeVisible();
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

  test("creates a shareable invite link", async ({ page }) => {
    await openSeededSession(page.context(), page);
    await page.goto("/settings");
    await expect(page.getByText("Members & invites", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Create invite" }).click();
    await expect(page.getByText(/\/register\?invite=/).first()).toBeVisible();
  });

  test("uses the bottom bar and a full-screen sheet for wine details", async ({ page }) => {
    await openSeededSession(page.context(), page);

    await expect(page.getByTestId("bottom-bar")).toBeVisible();
    await expectBrandMark(page, 20);
    await expect(page.getByTestId("side-rail")).toHaveCount(0);

    const panel = await openWineModal(page);
    const box = await panel.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(388);
    expect(box!.width).toBeLessThanOrEqual(392);
    expect(box!.height).toBeGreaterThanOrEqual(840);
    expect(box!.x).toBeLessThanOrEqual(1);

    await expectScrollableSheet(page, 844);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
