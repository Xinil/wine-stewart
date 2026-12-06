<!-- AGENTS.md -->
# Wine Stewart — LLM Development Guardrails

1. **Read `SPEC.md` First:** Never deviate from `@wine-stewart/*` package names, the 9-table Drizzle schema in `apps/api/src/db/schema.ts`, or the role matrix (`owner`, `editor`, `viewer`).
2. **Shared Schemas Only:** Import all Zod validation schemas and TypeScript types from `@wine-stewart/shared`. Never redefine request shapes inside `apps/api` or `apps/app`.
3. **Database Rules:**
   - Do NOT force Docker Postgres; assume `DATABASE_URL` points to an existing Postgres 16 database unless told otherwise.
   - Wrap multi-table mutations (creating storage units + slots, adding purchases + bottles, consuming bottle + adding review) in `db.transaction()`.
4. **RBAC Middleware:** Every `/inventories/:inventoryId/*` endpoint must enforce role checks:
   - `viewer` allowed on `GET` routes and `POST/PATCH/DELETE` on `/reviews` (own `userId` only).
   - `editor` and `owner` required for wine, purchase, bottle, and storage mutations.
   - `owner` required for member management and deleting an inventory.
5. **Cross-Platform Expo:** Build `apps/app` with React Native primitives (`View`, `Text`, `Pressable`, `FlatList`) so Desktop Web, Mobile Web, and iOS/Android share 100% of screens. Abstract auth token & API base URL storage behind a platform storage helper (`localStorage` on web, `expo-secure-store` on native).
6. **Verification Gate:** Run `pnpm typecheck` at the end of every phase before summarizing changes.
7. **Guardrail Reference & Unraid Deployment Rules**
   - **Single-Origin Production Routing:** Prefix all backend API routes under `/api` (e.g., `/api/health`, `/api/auth/*`, `/api/inventories/*`). In production (`NODE_ENV=production`), Express serves the static Expo Web export (`apps/app/dist`) at `/` with an SPA fallback to `index.html`, eliminating cross-origin issues on Unraid LAN IPs (`http://<unraid-ip>:4000`).
   - **Startup Migrations:** Provide programmatic Drizzle migration execution (`migrate(db, { migrationsFolder })`) gated behind `RUN_MIGRATIONS=true` on server boot so Unraid container updates automatically apply schema changes against an external or containerized PostgreSQL 16 database.
   - **Unraid Container Hygiene:** Respect `TZ`, `API_PORT`, `DATABASE_URL`, `JWT_SECRET`, and `ALLOW_PUBLIC_SIGNUP` strictly from environment variables—never require `.env` files to exist inside production Docker containers.

8. **Responsive UI regression:** after any screen or component change, run `pnpm test:e2e` (Playwright) against a freshly built web bundle. It exercises the real DOM at 1440px and 390px and fails if the desktop rail / mobile bottom bar or the wine-detail drawer geometry regresses. A feature is not done until both viewports pass.
