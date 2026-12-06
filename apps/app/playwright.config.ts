import { defineConfig, devices } from "@playwright/test";

/**
 * Desktop + mobile smoke tests for the built web app.
 *
 * Run against a Wine Stewart instance whose database is fresh enough to register the first user:
 *   E2E_BASE_URL=http://127.0.0.1:4000 pnpm test:e2e
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:4000",
    actionTimeout: 15_000,
    trace: "retain-on-failure",
  },
  // Viewports are set per describe block in the spec so seeding happens once.
  projects: [{ name: "web", use: { ...devices["Desktop Chrome"] } }],
});
