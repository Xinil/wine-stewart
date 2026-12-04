// apps/api/src/server.ts
import { createApp } from "./app.js";
import { assertAuthConfig } from "./config.js";

assertAuthConfig();

if (process.env.RUN_MIGRATIONS === "true") {
  try {
    const { runMigrations } = await import("./db/migrate.js");
    await runMigrations();
  } catch (err) {
    console.error("[db] migration failed - refusing to start", err);
    process.exit(1);
  }
}

const port = Number(process.env.API_PORT || 4000);
const app = createApp();

const server = app.listen(port, () => {
  console.log(`Wine Stewart API listening on http://localhost:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
