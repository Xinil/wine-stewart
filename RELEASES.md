# Releases

Wine Stewart is versioned as `major.minor.patch-beta.N`, and each beta carries a display name:

| Display name | Version | Notes |
| --- | --- | --- |
| Beta 20 | `0.20.0-beta.20` | Separate "Take photo" and "Choose photo" in the scan flow with cancel-safe picker; new Ratings tab listing every rated wine (including consumed bottles) with review history in the wine modal. |
| Beta 19 | `0.19.0-beta.19` | Scan-a-label wine entry (photo → LiteLLM vision → auto-filled fields → existing-wine match check) for both adding and "drank it" logs; label photos stored as files on disk and shown in wine details. |
| Beta 18 | `0.18.0-beta.18` | Manual refresh (pull-to-refresh on native, header refresh button everywhere) that invalidates every cellar query; pickers list the newest-added wines first; consume sheets auto-close on success. |
| Beta 17 | `0.17.0-beta.17` | Tapping the active tab scrolls its page back to the top; consumed bottles can be re-dated so history sorts correctly; every sheet modal opens at 85% of the viewport on mobile. |
| Beta 16 | `0.16.0-beta.16` | Short initial suggestion lists (3 wines, 12 slot chips), dark page background painted before React mounts so no white strip appears on load, iOS/PWA polish. |
| Beta 15 | `0.15.0-beta.15` | Per-cellar API tokens and the `/api/ext` agent surface (find-or-create wines, bottle intake, storage discovery); "Rate a wine" on Home for stock-free ratings including consumed bottles; date picker "Now" moved inside the calendar popup. |
| Beta 14 | `0.14.0-beta.14` | Instance admin area and cellar handover with owner links; shareable invite links plus invite history; search everywhere (space-insensitive slot codes, producer/varietal suggestions, wine search inside the consume modal); consume-from-modal pre-selects the bottle you pressed; Settings/import/danger tooling; desktop-drawer and mobile-sheet parity with Playwright coverage at both viewports. |

## Rules

- Bump the beta number (`beta.N`) for every user-facing build; bump the minor version when a set of
  features lands together.
- `apps/app/app.json` `expo.version` and every workspace `package.json` `version` move together.
- Tag the release commit `v<version>` and keep the table above in sync, so a running instance can be
  matched to a build at a glance.
- `Settings` shows the current display name next to the licence line.
