# Roblox on DigitBox (roblox.digitbox.dev)

All of DigitBox's Roblox features live in one Cloudflare Worker:
[`cloudflare/webblox-worker/worker.js`](../cloudflare/webblox-worker/worker.js).
digitbox.dev/roblox (and the old /api/roblox and /api/webblox URLs) redirect
to it.

| Path | What it is |
| --- | --- |
| `/` | Home: Roblox's Top Playing Now, Top Trending, Up-and-Coming, Fun with Friends and Top Revisited lists |
| `/search?q=` | Search every Roblox experience (a pasted roblox.com link opens that game) |
| `/game/<placeId>` | One experience: live stats, pictures, description, Play buttons |
| `/saved` | Games saved in this browser, and recently played ones |
| `/api/home`, `/api/search`, `/api/game/<placeId>`, `/api/status` | The JSON behind those pages |
| `/blox/` | The Webblox player ([x8rr/webblox-built](https://github.com/x8rr/webblox-built), pinned commit) |
| `/blox/engine/*` | Roblox's WebClientApp engine from setup.rbxcdn.com, saved in R2 when `CACHE` is bound |
| `/wisp/` | Wisp v1 relay that only reaches `*.roblox.com` and `*.rbxcdn.com` on port 443 |

Every game has two Play buttons (a split **▶ Play | Local** button on cards):
**▶ Play** opens `https://play.roblox.com/games/start?placeId=<id>&renderer=webgpu`
in a new tab, and **Play in DigitBox (Local)** opens `/blox/?placeId=<id>` on this site.

## Rules the Worker keeps

- Roblox APIs are called on fixed hosts, without cookies, refusing redirects;
  every field is checked before it reaches a page, and pages build the DOM with
  `textContent` under a `script-src 'self'` CSP.
- Lists and search show only experiences with `minimumAge` 0 and maturity
  Minimal or Mild, never sponsored entries. A game page checks Roblox's age
  rating and refuses anything else (and refuses when the rating can't be read).
- The relay never connects anywhere but Roblox on port 443, and only accepts
  WebSockets from its own origin (plus `ALLOWED_ORIGINS`, if set).

## Deploy

- Dashboard, no terminal: [`DASHBOARD_SETUP.md`](../cloudflare/webblox-worker/DASHBOARD_SETUP.md).
- Wrangler: `cd cloudflare/webblox-worker && npx wrangler deploy` (uses
  `wrangler.toml`: Worker `digitbox-roblox`, R2 bucket `digitbox-roblox-cache`
  as `CACHE`, custom domain roblox.digitbox.dev). `npx wrangler dev` runs it locally.

Tests: `node --test tests/security/webblox-worker.test.mjs` (fakes every Roblox API).
