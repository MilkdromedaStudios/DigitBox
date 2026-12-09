# Roblox on DigitBox

| Where | What |
| --- | --- |
| `digitbox.dev/roblox` (`pages/roblox/index.js`), and the Roblox section of the site search (`pages/search.js`) | Roblox's popular lists (Top Playing Now, Top Trending, Up-and-Coming, Fun with Friends, Top Revisited), DigitBox's hand-picked list with genre filters and Saved, search across all of Roblox, and a link box |
| `digitbox.dev/roblox/game/<placeId>` | One experience: live stats (players, visits, favorites, rating, server size, genre, maturity, dates), pictures, description |
| `/api/roblox/home`, `/api/roblox/search`, `/api/roblox/thumbnails` | Edge routes behind those pages (`lib/robloxPlatform.mjs`), cached with `lib/edgeCache.js` |
| `/blox/cdn/<host>/<path>` | Roblox's unchanging game files (content-hashed `*.rbxcdn.com`), kept in R2 for the player |
| `/api/roblox/image/<path>` | Every game picture, fetched from `tr.rbxcdn.com` (game-picture paths only) and cached, so pictures show where Roblox's image server is blocked |
| `/blox/`, `/wisp/` on any site address | The player ([`cloudflare/webblox-worker/worker.js`](../cloudflare/webblox-worker/worker.js)), put in front of Next.js by [`cloudflare/pages-entry.js`](../cloudflare/pages-entry.js) (`npm run pages:build`) |

Every game has **▶ Play** (Roblox's web player,
`https://play.roblox.com/games/start?placeId=<id>&renderer=webgpu`, new tab)
and **Local** / **Play in DigitBox (Local)** (`/blox/?placeId=<id>`, relative,
so it stays on whichever address the visitor used: digitbox.dev or
digitbox.pages.dev). Nothing links to a subdomain. next-on-pages can't pass a
WebSocket through a Next route, so the Pages build wraps the generated worker
(`next-on-pages --custom-entrypoint`) and hands `/blox*` and `/wisp*` to the
player before Next sees them. Built without it, `/blox` shows a fallback page
(`pages/blox.js`).

## Rules

- The featured experience is the first entry in `data/roblox-experiences.js` (RIVALS).
- Roblox APIs: fixed hosts, `credentials: "omit"`, `redirect: "manual"`, every
  field validated (IDs, image URLs only on `tr.rbxcdn.com`, numbers, dates).
- Lists and search show only experiences with `minimumAge` 0 and maturity
  Minimal or Mild, never sponsored ones. A game page checks Roblox's age
  rating and refuses anything else, or when the rating can't be read.
- The Worker relay only connects to `*.roblox.com` / `*.rbxcdn.com` on port
  443, and only for WebSockets from its own origin (plus `ALLOWED_ORIGINS`
  when it runs as its own Worker). On Pages it only gets `ROBLOX_CACHE`,
  `ROBLOX_ENGINE_VERSION`, `ROBLOX_ACCESS_TEAM` and `ROBLOX_ACCESS_AUD`, so
  site-wide variables can't change it.
- Gameplay itself connects from the browser straight to Roblox's game
  servers; only the player's HTTPS traffic goes through `/wisp/`.
- The worker serves the player's `sw.js` patched (`patchServiceWorker`):
  files on `*.rbxcdn.com` whose address holds a content hash or engine
  version (they never change and need no Roblox session) are fetched from
  `/blox/cdn/<host>/<path>` instead of over Wisp. That route serves them from
  the R2 bucket, or fetches them from Roblox's CDN once and saves them to R2
  under `webblox-cache/cdn/`. It refuses other hosts, paths without a hash,
  queries and other sites (`Sec-Fetch-Site`); anything it can't answer, the
  player fetches over Wisp as before. Nothing is kept on the visitor's device.
  R2 keeps these files until removed: an R2 lifecycle rule on the
  `webblox-cache/cdn/` prefix (e.g. delete after 30 days) caps the bucket.
- Roblox's engine leaves a game with `window.close()` then
  `location.replace("about:blank")`. The player page gets a script
  (`LEAVE_SCRIPT`) that sends the tab to `/roblox/game/<placeId>` instead.
- The player keeps the visitor's Roblox sign-in in browser storage for the
  origin it runs on (digitbox.dev or digitbox.pages.dev), which other pages' scripts
  (including AdSense) share. A separate player domain isolates it; the main
  domain avoids subdomain blocks.

## Deploy

- Everything, player included, ships with the Pages site when its build
  command is `npm run pages:build` (one dashboard setting:
  [`DASHBOARD_SETUP.md`](../cloudflare/webblox-worker/DASHBOARD_SETUP.md)).
- The player can still run as its own Worker (`cd cloudflare/webblox-worker && npx wrangler deploy`),
  but then only on your own domain's routes, not on digitbox.pages.dev.

Tests: `tests/security/roblox-platform.test.mjs`,
`tests/security/webblox-worker.test.mjs` and `tests/security/pages-entry.test.mjs`
(fake every network call).
