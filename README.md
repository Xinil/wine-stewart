# Wine Stewart

Self-hosted wine cellar tracker: Express 5 + Drizzle API, Expo app (React Native + web), shared
Zod contracts in `@wine-stewart/shared`.

## Layout

```
apps/api            Express 5 API (auth, invites, inventories; cellar features next)
apps/app            Expo app (React Native + web) - not started yet
packages/shared     Zod schemas + API types shared by both
```

## Local setup

Requires Node 20+, pnpm 9, and a PostgreSQL 16 database.

```bash
cp .env.example .env          # set DATABASE_URL and a 32+ char JWT_SECRET
createdb wine_stewart
pnpm install
pnpm db:migrate               # applies apps/api/drizzle
pnpm dev:api                  # http://localhost:4000
```

Optionally start the bundled Postgres instead of using your own:
`pnpm db:docker:up`.

## Access model

| Rule | Behaviour |
| --- | --- |
| First-user bootstrap | With 0 users, `POST /auth/register` creates an instance admin and their default inventory, regardless of `ALLOW_PUBLIC_SIGNUP`. |
| Invite lock | With >= 1 user and `ALLOW_PUBLIC_SIGNUP=false`, registration requires an unexpired, unused `inviteToken` issued to the same email. |
| `owner` | Everything in the inventory, including member management. |
| `editor` | Storage, wines, purchases, bottles, and own reviews. |
| `viewer` | Read-only inventory access plus create/update/delete of their own reviews. |

Membership in `inventory_members` is the only way into inventory data; instance admin is a separate
instance-level flag and does not grant cellar access.

## API (Phase 2)

All errors use `{ "error": { "code", "message", "details?" } }`. Send `Authorization: Bearer <jwt>`.

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| POST | `/auth/register` | anyone | `{ email, password, displayName, inviteToken? }` -> `201 { token, user }` |
| POST | `/auth/login` | anyone | `{ email, password }` -> `200 { token, user }` |
| GET | `/auth/me` | authenticated | `{ user, memberships }` |
| GET | `/inventories` | authenticated | Inventories the caller belongs to, with role + member count |
| POST | `/invites` | instance admin, or inventory owner | `{ email, inventoryId?, role?, expiresInDays? }` |

`POST /invites` returns either `201 { mode: "invite", invite }` (email not registered) or
`200 { mode: "member_added", member }` (existing user added to the inventory immediately).
Omitting `inventoryId` creates an account-only invite and is instance-admin only; an inventory-scoped
invite defaults to `viewer` and can never grant `owner`.

Middleware for the next phase: `requireAuth`, `requireInstanceAdmin`, and
`requireInventoryRole(...roles)` from `apps/api/src/middleware/`, with role sets
`INVENTORY_READ_ROLES`, `INVENTORY_WRITE_ROLES`, `INVENTORY_OWNER_ROLES`, `REVIEW_WRITE_ROLES`.

## Tests

Integration tests run against real PostgreSQL (no mocks): the suite applies migrations and truncates
between tests, so it refuses to run unless the database name ends in `_test`.

```bash
createdb wine_stewart_test
TEST_DATABASE_URL=postgresql://postgres@localhost:5432/wine_stewart_test pnpm test
pnpm typecheck
```

`pnpm typecheck` covers `src/` and `tests/` via `apps/api/tsconfig.test.json`.
