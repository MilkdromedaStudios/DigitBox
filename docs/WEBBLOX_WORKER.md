# Roblox on DigitBox

| Where | What |
| --- | --- |
| `digitbox.dev/roblox` (`pages/roblox/index.js`) | Roblox's popular lists (Top Playing Now, Top Trending, Up-and-Coming, Fun with Friends, Top Revisited), DigitBox's hand-picked list with genre filters and Saved, search across all of Roblox, and a link box |
| `digitbox.dev/roblox/game/<placeId>` | One experience: live stats (players, visits, favorites, rating, server size, genre, maturity, dates), pictures, description |
| `/api/roblox/home`, `/api/roblox/search`, `/api/roblox/thumbnails` | Edge routes behind those pages (`lib/robloxPlatform.mjs`), cached with `lib/edgeCache.js` |
| `digitbox.dev/blox/`, `digitbox.dev/wisp/` | The player ([`cloudflare/webblox-worker/worker.js`](../cloudflare/webblox-worker/worker.js)) through Worker routes `digitbox.dev/blox*` and `digitbox.dev/wisp*` |

Every game has **▶ Play** (Roblox's web player,
`https://play.roblox.com/games/start?placeId=<id>&renderer=webgpu`, new tab)
and **Local** / **Play in DigitBox (Local)** (`/blox/?placeId=<id>` on
digitbox.dev). Nothing links to a subdomain, so it works where only
digitbox.dev is allowed. Until the Worker routes exist, `/blox` shows a
fallback page (`pages/blox.js`).

## Rules

- Roblox APIs: fixed hosts, `credentials: "omit"`, `redirect: "manual"`, every
  field validated (IDs, image URLs only on `tr.rbxcdn.com`, numbers, dates).
- Lists and search show only experiences with `minimumAge` 0 and maturity
  Minimal or Mild, never sponsored ones. A game page checks Roblox's age
  rating and refuses anything else, or when the rating can't be read.
- The Worker relay only connects to `*.roblox.com` / `*.rbxcdn.com` on port
  443, and only for WebSockets from its own origin (plus `ALLOWED_ORIGINS`).
- The player keeps the visitor's Roblox sign-in in browser storage for the
  origin it runs on (digitbox.dev), which other digitbox.dev pages' scripts
  (including AdSense) share. A separate player domain isolates it; the main
  domain avoids subdomain blocks.

## Deploy

- Player, no terminal: [`DASHBOARD_SETUP.md`](../cloudflare/webblox-worker/DASHBOARD_SETUP.md).
- Player with Wrangler: `cd cloudflare/webblox-worker && npx wrangler deploy`.
- Everything else ships with the Pages site.

Tests: `tests/security/roblox-platform.test.mjs` and
`tests/security/webblox-worker.test.mjs` (fake every network call).
