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
