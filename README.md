# Wine Stewart

Self-hosted wine cellar tracker: Express 5 + Drizzle API, Expo app (React Native + web), shared
Zod contracts in `@wine-stewart/shared`.

## Layout

```
apps/api            Express 5 API (auth, invites, storage, wines, bottles, reviews, reports)
apps/app            Expo app (React Native + web, Expo Router + TanStack Query)
packages/shared     Zod schemas + API types shared by both
```

## Local setup

Requires Node 20+, pnpm 9, and a PostgreSQL 16 database.

```bash
cp .env.example .env          # set DATABASE_URL and a 32+ char JWT_SECRET
createdb wine_stewart
pnpm install
pnpm db:migrate               # applies apps/api/drizzle
pnpm dev:api                  # http://localhost:4000/api/health
pnpm dev:app                  # Expo dev server (press w for web)
```

Optionally start the bundled Postgres instead of using your own:
`pnpm db:docker:up`.

## Access model

| Rule | Behaviour |
| --- | --- |
| First-user bootstrap | With 0 users, `POST /auth/register` creates an instance admin and their default inventory, regardless of `ALLOW_PUBLIC_SIGNUP`. |
| Invite lock | With >= 1 user and `ALLOW_PUBLIC_SIGNUP=false`, registration requires an unexpired, unused `inviteToken`. |
| Shareable link invite | `POST /invites` with an `inventoryId` and no email mints a single-use link (`/register?invite=<token>`); any holder can register once and joins that cellar with the given role. An invite with an email is bound to that address. |
| Instance admin | Exactly one, created by the first-user bootstrap. Only they can create cellars (`POST /admin/inventories`) and hand one over with an owner-role invite; a cellar owner can invite viewers/editors but never another owner. |
| `owner` | Everything in the inventory, including member management. |
| `editor` | Storage, wines, purchases, bottles, and own reviews. |
| `viewer` | Read-only inventory access plus create/update/delete of their own reviews. |

Membership in `inventory_members` is the only way into inventory data; instance admin is a separate
instance-level flag and does not grant cellar access. A cellar created from `/admin` deliberately has
no membership row for the admin: the owner invite is what transfers it to somebody else, so their
cellar stays independent (they only ever see their own).

Invite history lives at `GET /invites?inventoryId=…` (owner or instance admin) and returns each token
with `status: active | used | expired`, so a lost link can be re-shared without minting a new one.

## API

Every route is mounted under `/api`, so production Express can serve the Expo Web bundle at `/`.
All errors use `{ "error": { "code", "message", "details?" } }`. Send `Authorization: Bearer <jwt>`.

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | anyone | `{ email, password, displayName, inviteToken? }` -> `201 { token, user }` |
| POST | `/api/auth/login` | anyone | `{ email, password }` -> `200 { token, user }` |
| GET | `/api/auth/me` | authenticated | `{ user, memberships }` |
| GET | `/api/inventories` | authenticated | Inventories the caller belongs to, with role + member count |
| POST | `/api/invites` | instance admin, or inventory owner | `{ email, inventoryId?, role?, expiresInDays? }` |

| GET | `/api/inventories/:inventoryId/storage-units` | all members | Units with slots and live in-stock counts |
| POST | `/api/inventories/:inventoryId/storage-units` | owner, editor | Generates slots from `gridColumns` or `shelves` |
| GET | `/api/inventories/:inventoryId/wines` | all members | Aggregated counts, slot badges, weighted price, ratings |
| GET | `/api/inventories/:inventoryId/wines/:wineId` | all members | Purchases, bottles, my reviews vs shared reviews |
| POST | `/api/inventories/:inventoryId/bottles/add` | owner, editor | New/existing wine + purchase + N bottles, capacity checked |
| PATCH | `/api/inventories/:inventoryId/bottles/:bottleId/move` | owner, editor | `{ targetSlotDisplayCode }` |
| POST | `/api/inventories/:inventoryId/bottles/consume` | owner, editor | `{ bottleId?, slotDisplayCode?, removalReason, occasionNote?, review? }` |
| POST | `/api/inventories/:inventoryId/reviews` | all members | `{ wineId, bottleId?, rating 1-10, description }`, reviewer is the caller |
| GET | `/api/inventories/:inventoryId/summary` | all members | Valuation, counts, colors, units, drinking window, activity |
| GET | `/api/inventories/:inventoryId/export.csv` | all members | One CSV row per bottle |
`POST /invites` returns either `201 { mode: "invite", invite }` (email not registered) or
`200 { mode: "member_added", member }` (existing user added to the inventory immediately).
Omitting `inventoryId` creates an account-only invite and is instance-admin only; an inventory-scoped
invite defaults to `viewer` and can never grant `owner`.

Middleware for the next phase: `requireAuth`, `requireInstanceAdmin`, and
`requireInventoryRole(...roles)` from `apps/api/src/middleware/`, with role sets
`INVENTORY_READ_ROLES`, `INVENTORY_WRITE_ROLES`, `INVENTORY_OWNER_ROLES`, `REVIEW_WRITE_ROLES`.

Storage codes follow SPEC.md section 3: clean codes (`K 3`, `S1-P2`) when a blank prefix is free,
`shortPrefix` when set, and an automatic unit-name prefix when a blank prefix would collide in the
same inventory. `planStorageSlots()` in `@wine-stewart/shared` produces the same plan client-side.

Consuming by `slotDisplayCode` returns `409 AMBIGUOUS_SLOT` with a `candidates` array when the slot
holds more than one in-stock bottle; retry with one of those `bottleId` values.

## External API (agent access)

Each cellar can mint one long-lived bearer token in **Settings → API access**. It reaches that cellar
only, so a local LLM agent or script can add and read inventory without a login:

```
curl -s http://<host>:4000/api/ext/ -H "Authorization: Bearer ws_..."
curl -s -X POST http://<host>:4000/api/ext/wines -H "Authorization: Bearer ws_..." \
  -H "Content-Type: application/json" \
  -d '{"producer":"Château X","name":"Cuvée Y","vintage":2020,"color":"red","varietal":"Merlot"}'
curl -s -X POST http://<host>:4000/api/ext/bottles -H "Authorization: Bearer ws_..." \
  -H "Content-Type: application/json" \
  -d '{"newWine":{"producer":"Château X","name":"Cuvée Y","vintage":2020,"color":"red","varietal":"Merlot"},"quantityBought":6,"pricePerBottle":24}'
```

Endpoints: `GET /` (cellar info + discovery), `GET|POST /wines`, `GET|PATCH /wines/:id`,
`POST /bottles`, `GET /storage-units`.

Wine identity is `producer + name + vintage`, compared case- and whitespace-insensitively. Posting a
wine that already exists returns it with `created: false`; posting bottles with a matching `newWine`
attaches them to the existing wine instead of creating a duplicate. Tokens are stored hashed, can be
rotated, and revoking one takes effect immediately.

## Label photos (scan a wine label)

The Add Wine modal has a **Scan label** button (web/PWA): pick or photograph a label, and Wine Stewart
downscales it to ~1600px, sends it to your vision endpoint, and fills Producer, Wine name, Vintage,
Colour, Varietal, Country and Region. If producer + name + vintage match a wine already in the cellar,
the modal switches to that wine ("already in your cellar — N in stock"); otherwise it stays on New
wine. Nothing is saved until you press Add — and the same flow works with "Drank it" for a bottle you
drank away from home.

Configuration (container env):

| Variable | Purpose |
| --- | --- |
| `VISION_API_URL` | OpenAI-compatible base URL, e.g. `http://192.168.1.45:4000/v1` (LiteLLM). |
| `VISION_MODEL` | Model or LiteLLM alias, e.g. `image-processing`. |
| `VISION_API_KEY` | Bearer key for that endpoint. |
| `IMAGE_DIR` | Folder where label photos are stored as files (default `/app/data/images`). Mount a host folder there so photos survive rebuilds. |

Calling LiteLLM directly is deliberate: the Hermes agent API server also accepts images, but every
request would carry the agent's system prompt, tools and skills — roughly 10× the tokens for a fixed
extraction task. A direct vision call on a label costs ~1,100 tokens (well under a tenth of a cent).

Photos are stored as files (`<wineId>.jpg`) in `IMAGE_DIR`; the database keeps only filename, mime and
timestamp on the wine row. They are served through an authenticated route
(`GET /api/inventories/:id/wines/:wineId/label`), not from a public folder. If the folder is missing a
file, the app simply shows no label.

## Deployment

The repo ships a multi-stage `Dockerfile` that builds the shared package, the API and the Expo Web
export, then runs a single production image: API under `/api`, static web bundle at `/`, port 4000.

```bash
cp .env.example .env      # DATABASE_URL + JWT_SECRET (32+ chars)
docker compose up -d --build app
```

The compose `postgres` service stays behind the `local-db` profile, so the app talks to your existing
PostgreSQL 16 server unless you explicitly run `pnpm db:docker:up`.

Runtime knobs:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | required | PostgreSQL 16 connection string |
| `JWT_SECRET` | required | 32+ character signing secret |
| `RUN_MIGRATIONS` | `true` in the image | apply Drizzle migrations before listening |
| `STATIC_WEB_DIR` | `apps/app/dist` | Expo Web bundle served at `/` |
| `ALLOW_PUBLIC_SIGNUP` | `false` | keep the instance invite-only |
| `TZ` | `UTC` | container timezone |

In production Express serves `index.html` for any non-`/api` path, so Expo Router deep links work
when the app is opened from `http://<unraid-ip>:4000/inventory`. Unraid specifics — Compose Manager
stack, GHCR image plus DockerMan template, first-run checklist and troubleshooting — are in
[`unraid/README.md`](unraid/README.md).

## App (Expo)

`apps/app` uses Expo Router with three tabs - Home, Inventory, Settings - and one responsive shell:
a left rail at >= 768px, a bottom bar below that. Every screen is built from React Native
primitives so desktop web, mobile web, iOS and Android share the same code.

```bash
pnpm --filter @wine-stewart/app start        # dev server
pnpm build:web                              # static export to apps/app/dist
```

**Server URL resolution** (`src/lib/api-base.ts`):

| Situation | Default |
| --- | --- |
| Web, served by the Express/Unraid host | `<origin>/api` (same-origin, no CORS) |
| Web, Expo dev server on :8081 | `http://localhost:4000/api` |
| Native dev with Metro on a LAN host | `http://<metro-host>:4000/api` |
| Manual override (Login or Settings) | stored value wins |

The token and the override live behind `src/lib/storage.ts` - `localStorage` on web,
`expo-secure-store` on native - so credentials never sit in AsyncStorage on device.

Settings hosts the Storage Unit Builder (grid, fridge shelves, bulk bins) with a live preview of the
codes `planStorageSlots()` will create, plus member/invite management for owners and instance admins.

## Tests

Integration tests run against real PostgreSQL (no mocks): the suite applies migrations and truncates
between tests, so it refuses to run unless the database name ends in `_test`.

```bash
createdb wine_stewart_test
TEST_DATABASE_URL=postgresql://postgres@localhost:5432/wine_stewart_test pnpm test
pnpm typecheck
```

`pnpm typecheck` covers `src/` and `tests/` via `apps/api/tsconfig.test.json`.

### Desktop + mobile e2e (Playwright)

`pnpm test:e2e` drives the real web bundle in Chromium at 1440×900 and 390×844. It seeds a cellar
through the API, then asserts the desktop rail / mobile bottom bar and the wine-detail drawer
geometry, plus that nothing overflows horizontally. Run it against a served build:

```bash
pnpm build:web
pnpm exec playwright install chromium    # once
E2E_BASE_URL=http://127.0.0.1:4000 pnpm test:e2e
```

Point `E2E_BASE_URL` at a database that is either empty (the suite registers `e2e@example.com`) or
already has that account; set `E2E_EMAIL` / `E2E_PASSWORD` to reuse a different one. Every UI change
is expected to pass both viewports before it ships.

## License

Wine Stewart — Copyright (C) 2026 Garrett Gyssler

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU Affero General Public License as published by the Free Software Foundation, either version 3 of
the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU
Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License along with this program in
[`LICENSE`](LICENSE). If not, see <https://www.gnu.org/licenses/>.

Because Wine Stewart is network software, section 13 of the AGPL applies: if you run a modified
version of it and let other people use it over a network, you must offer them the corresponding
source code.
