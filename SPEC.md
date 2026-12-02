<!-- SPEC.md -->
# Wine Stewart — Technical Specification

## 1. Architecture & Naming
- **App Name:** Wine Stewart (`@wine-stewart/shared`, `@wine-stewart/api`, `@wine-stewart/app`)
- **Database:** Self-hosted PostgreSQL 16 (`wine_stewart`). Developers connect directly via `DATABASE_URL` to an existing Postgres 16 server, or optionally start Docker Postgres via `docker compose --profile local-db up -d`.
- **Backend:** Express 5 + Drizzle ORM + JWT Auth + Zod (`@wine-stewart/shared`).
- **Frontend:** Expo (React Native + Expo Web, Expo Router, TanStack Query).

## 2. Registration & Access Control
- **First-User Bootstrap:** When `users` count is `0`, `POST /auth/register` creates the first user with `is_instance_admin = true` regardless of `ALLOW_PUBLIC_SIGNUP`.
- **Invite Lock:** Once >= 1 user exists and `ALLOW_PUBLIC_SIGNUP=false`, `POST /auth/register` requires a valid, unexpired `inviteToken` from `user_invites`.
- **Inventory Roles (`inventory_members`):**
  - `owner`: Full CRUD on inventory, storage units, wines, bottles, purchases, member invites, and reviews.
  - `editor`: Full CRUD on storage units, wines, purchases, bottles (add/move/consume), and own reviews.
  - `viewer`: Read access to wines, slots, bottles, and member reviews, PLUS write/update/delete access strictly to their **own** `reviews` (`1–10` scale). Cannot add, move, or consume bottles.

## 3. Storage & Unambiguous Slot Generation
- An inventory contains 1..N `storage_units` (`grid`, `shelf_depth`, `unstructured`).
- `storage_slots.display_code` has a case-insensitive unique index across the entire `inventory_id`.
- Slot Naming Logic:
  - If `short_prefix` is empty (`""`) and no collision exists in `inventory_id`, generate clean codes (`"K 3"`, `"S1-P2"`).
  - If a collision exists across another unit in the same inventory—or `short_prefix` is set (e.g., `"Main"` or `"Fridge"`)—auto-prefix as `"Main K 3"` or `"Fridge S1-P2"`.
- Enforce capacity check: count of `bottles` where `slot_id = X AND status = 'in_stock'` must never exceed `storage_slots.capacity`.

## 4. Bottle Lifecycle, Consumption & Valuation
- Every physical bottle is a row in `bottles` (`ordered` | `in_stock` | `consumed`).
- **Move (`PATCH /inventories/:id/bottles/:bottleId/move`):** Validates target slot capacity and updates `slot_id`.
- **Consume (`POST /inventories/:id/bottles/consume`):** Accepts `bottleId` OR `slotDisplayCode` (case-insensitive lookup like `"k 3"`). If an unstructured multi-bottle shelf has >1 `in_stock` bottles and only `slotDisplayCode` was passed, return a `409` listing the candidate bottles in that shelf so the UI asks which one was consumed. Otherwise, in one transaction: set `status = 'consumed'`, `slot_id = NULL`, `consumed_at = NOW()`, `consumed_by_user_id`, `removal_reason`, `occasion_note`, and optionally insert a `reviews` row (`1–10`).
- **Valuation Math:** Wine Average Price = `SUM(price_per_bottle * quantity_bought) / NULLIF(SUM(quantity_bought), 0)` from `purchases`. Total Inventory Valuation = sum of `(in_stock_bottle_count * wine_avg_price)` across the inventory.

## 5. MVP Screens (Single-List Focus; 2D Grid is Post-MVP)
1. **Home:** Inventory selector, Total Valuation, Bottle Stats (by color/varietal/ready-to-drink), Quick Add & Quick Consume modals, Recent Activity feed.
2. **Inventory:** Responsive single-scroll list with search (Producer, Name, Varietal, Slot Code), status filter (`In Stock` / `Consumed` / `Ordered`), color/unit filter chips, multi-column sort, and Wine Detail drawer (active slot badges, Move button, purchase history, consumption history, My 1–10 Reviews vs. Shared Member Reviews).
3. **Profile:** Dynamic Backend API URL config, Login/Register, Inventory Switcher, Storage Unit Builder, User/Member Invite generator.
