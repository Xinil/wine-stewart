import { defineConfig } from "vitest/config";

// Tests run against a real PostgreSQL database. A dedicated `_test` database is
// mandatory: the suite truncates tables between tests.
const defaultTestUrl = "postgresql://postgres@127.0.0.1:5432/wine_stewart_test";
const testUrl = process.env.TEST_DATABASE_URL?.trim() || defaultTestUrl;

const databaseName = new URL(testUrl).pathname.replace(/^\//, "");
if (!databaseName.endsWith("_test")) {
  throw new Error(
    `Refusing to run tests against database "${databaseName}": the name must end in _test`
  );
}

process.env.DATABASE_URL = testUrl;
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET ?? "test-only-jwt-secret-0123456789abcdef";
process.env.ALLOW_PUBLIC_SIGNUP = process.env.ALLOW_PUBLIC_SIGNUP ?? "false";

export default defineConfig({
  test: {
    environment: "node",
    // One shared database: run files sequentially, truncate per test.
    fileParallelism: false,
    setupFiles: ["./tests/setup.ts"],
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
