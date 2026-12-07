# play.digitbox.dev: Cloudflare Worker for cloud Roblox

This Worker runs the Webblox browser client
([x8rr/webblox-built](https://github.com/x8rr/webblox-built)) on Cloudflare,
in place of the Bun server it normally needs. It does four things:

| Path | What it does |
|---|---|
| `/` | Redirects to `/blox/` |
| `/blox/` | Serves the player page (`index.html`, `host.js`, `host.css`, `sw.js`, `epoxy.mjs`) with the COOP/COEP isolation headers the engine requires |
| `/blox/engine/*` | Streams Roblox's own `WebClientApp` engine from `setup.rbxcdn.com`, cached at Cloudflare's edge. Nothing large is uploaded. |
| `/wisp/` | A Wisp relay (WebSocket to TCP) that **only** reaches `*.roblox.com`, `*.rbxcdn.com`, `*.robloxlabs.com` on port 443 |
| `/health` | Returns `ok` |

TLS runs inside the player's browser, so the relay only carries encrypted
bytes and never sees anyone's Roblox session. Game traffic itself goes
straight from the browser to Roblox's servers over WebTransport, not through
the Worker.

## Setup, step by step

You need a Cloudflare account and Node.js 18 or newer.

**1. Open this folder in a terminal.**

```bash
cd cloudflare/webblox-worker
```

**2. Download the player page files.** This saves 5 files into `public/blox/`.

```bash
node scripts/fetch-client.mjs
```

**3. Create your config.** Copy the example (on Windows use `copy` instead of `cp`).

```bash
cp wrangler.toml.example wrangler.toml
```

**4. Sign in to Cloudflare.** A browser window opens; approve it.

```bash
npx wrangler login
```

**5. Check where digitbox.dev's DNS lives.** In the Cloudflare dashboard, open
*Websites* (Domains).
- **digitbox.dev is listed there:** keep the `[[routes]]` block in
  `wrangler.toml`. If DNS already has a record named `play`, delete it first.
- **It is not listed** (its DNS is somewhere else, such as Vercel): delete the
  three `[[routes]]` lines. You will get a free `https://digitbox-play.<you>.workers.dev`
  address instead. Using `play.digitbox.dev` itself would mean moving the
  domain's DNS to Cloudflare.

**6. (Recommended) Pin the engine version.** Run this command and copy the
`clientVersionUpload` value (it looks like `version-0123456789abcdef`) into
`ENGINE_VERSION` in `wrangler.toml`:

```bash
curl https://clientsettings.roblox.com/v2/client-version/WebClientApp
```

If you leave it empty, the Worker always serves Roblox's newest build. Pinning
keeps the site stable while someone is loading during a Roblox update. Repeat
this step whenever you want to move to a newer build.

**7. Deploy.**

```bash
npx wrangler deploy
```

**8. Test it.**
- `https://play.digitbox.dev/health` should show `ok`.
- `https://play.digitbox.dev/` should open the Webblox launcher.
- A game can be opened directly: `https://play.digitbox.dev/blox/?placeId=920587237`

## Plan and limits

- **Workers Paid ($5/month) is recommended.** The free plan allows 10 ms of CPU
  per request, and one long WebSocket play session can go past that and be cut
  off. On Paid, you can also uncomment `[limits] cpu_ms = 300000` in `wrangler.toml`.
- The player must be opened as its own tab, not inside an `<iframe>` on
  digitbox.dev. The engine requires cross-origin isolation.
- Cloudflare blocks Workers from opening TCP connections to Cloudflare's own
  IP ranges. If Roblox ever moves an API host behind Cloudflare, requests to
  that host fail through this relay.
- Roblox rate-limits by IP address. Every player's API traffic leaves from
  Cloudflare's addresses, so heavy use can hit HTTP 429 responses.
- When Cloudflare updates its runtime, open connections get about 20 minutes
  to finish. After that, a player may need to reload.

## Things to know before you make it public

- **Signing in:** to join a game, the Webblox page asks the player to paste
  their `.ROBLOSECURITY` cookie. It is kept in that browser's `localStorage`
  on play.digitbox.dev and sent only to Roblox, encrypted. Treat
  play.digitbox.dev as sensitive: host nothing else on it and add no
  third-party scripts or ads, because any script running there could read it.
  This repo's own docs (`docs/WEBBLOX_LAB.md`) say not to ask players for that
  cookie. Turning this on publicly is your call.
- **Roblox account risk:** the upstream project warns that using a modified
  client "carries a small risk of an account warning from Roblox." Roblox's
  terms apply. This setup is not affiliated with Roblox.
- **Stay Roblox-only:** do not widen `ALLOWED_HOST` or `ALLOWED_PORTS` in
  `src/worker.js`. Wider settings would turn the relay into an open proxy that
  anyone on the internet could use through your account.

## Updating

- New Roblox engine: change `ENGINE_VERSION` (step 6), then run `npx wrangler deploy`.
- New Webblox page files: change `WEBBLOX_COMMIT` in `scripts/fetch-client.mjs`,
  then run `node scripts/fetch-client.mjs` and `npx wrangler deploy`.

## Troubleshooting

| What you see | Fix |
|---|---|
| "Static assets are not configured" | Run step 2, then deploy again |
| "not cross-origin isolated" | Open the page directly in its own tab; do not embed it |
| Stuck on "Connecting…" | Open `/health`. If it fails, the Worker is not deployed. Check the browser console for a `/wisp/` 403, which means an origin that isn't allowed: add it to `ALLOWED_ORIGINS` |
| Join error 524 "Not authorized" | No signed-in Roblox session; sign in on the page |
| Engine version unavailable (502) | `ENGINE_VERSION` is mistyped, or Roblox's version API is down |
| Live errors | Run `npx wrangler tail` to stream the Worker's logs |
