// apps/api/src/server.ts
import { createApp } from "./app.js";
import { assertAuthConfig } from "./config.js";

assertAuthConfig();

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
