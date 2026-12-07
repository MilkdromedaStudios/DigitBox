# DigitBox's Roblox player: setup with only the Cloudflare dashboard

No terminal, no Wrangler, no R2 uploads.

Browsing, search and game stats are part of the main site at
**digitbox.dev/roblox**. The player behind each game's **Local** button
("Play in DigitBox (Local)") runs at **/blox/** on the same site, and its relay
at **/wisp/**.

## 1. Turn the player on in the Pages project (recommended)
The Pages project itself serves `/blox` and `/wisp`, so Local play works on
**every** address the site has: `digitbox.dev` *and* `digitbox.pages.dev`
(and preview links). Worker routes can't do that, because they only attach to
your own domain, never to `*.pages.dev`.

1. Open dash.cloudflare.com → **Workers & Pages** → the **digitbox** Pages project → **Settings** → **Build**.
2. Edit **Build configuration** and set **Build command** to:
   ```
   npm run pages:build
   ```
   Leave **Build output directory** as `.vercel/output/static`. Save.
3. **Deployments** → on the latest deployment, **⋯** → **Retry deployment**
   (or push any commit).

That's all Local play needs. `npm run pages:build` is the usual next-on-pages
build plus [`cloudflare/pages-entry.js`](../pages-entry.js), which sends
`/blox…` and `/wisp…` to [`worker.js`](worker.js) and everything else to the
Next.js site.

Until this is done, **Local** shows a "Local play isn't switched on yet" page
with a Play on Roblox button.

### If you set up the separate Worker before
With the Pages build in place you don't need it. In the `digitbox-roblox`
Worker → **Settings** → **Domains & Routes**, delete the routes
`digitbox.dev/blox*` and `digitbox.dev/wisp*` (and `roblox.digitbox.dev` if it's
still there), so there is only one copy of the player to keep up to date.
While those routes exist they answer first on digitbox.dev, and the Worker
only changes when you paste a new `worker.js`.

## 2. Save game files in R2 (recommended)
With this, each engine file is downloaded from Roblox only once and then served
from your own R2 bucket, so later loads come straight from Cloudflare.
1. Open **R2 Object Storage** → **Create bucket**, name it `digitbox-roblox-cache`, and click **Create** (skip if it exists).
2. In the **digitbox** Pages project: **Settings** → **Bindings** → **Add** → **R2 bucket**.
3. **Variable name:** `ROBLOX_CACHE` (exactly). **R2 bucket:** `digitbox-roblox-cache`.
   Add it for **Production** and **Preview**, then redeploy.
4. Optional cleanup: in the bucket, **Settings** → **Object lifecycle rules** → **Add rule**,
   prefix `webblox-cache/`, delete objects 60 days after upload. Files from old
   Roblox builds then go away on their own; current ones are saved again on demand.

The first person to load a game gets the files from Roblox while the site saves
copies in the background (about a minute for the 100 MB engine). After that,
responses carry the header `x-digitbox-cache: r2`. R2's free tier (10 GB) holds
a whole engine build (~260 MB) many times over. Without the binding the player
still works; it just fetches from Roblox each time.

## 3. Lock it to your testers (optional)
Only for a test period: with Access in front of `/blox*` and `/wisp*`, only
people you allow can use Local play.
1. Open **Zero Trust** → **Access** → **Applications** → **Add an application** → **Self-hosted**.
2. Add the paths `blox` and `wisp` on `digitbox.dev` (and on `digitbox.pages.dev`
   if you want that address locked too). Add a policy: **Allow**,
   include **Emails**, and list the testers' emails. Save.
3. Copy the application's **Audience (AUD) tag** and your **team domain**
   (e.g. `myteam.cloudflareaccess.com`).
4. In the Pages project: **Settings** → **Variables and Secrets** → add
   `ROBLOX_ACCESS_TEAM` and `ROBLOX_ACCESS_AUD`, then redeploy.

Skip this to let everyone play.

## 4. Check it
- `https://digitbox.pages.dev/roblox` (and `https://digitbox.dev/roblox`) shows popular games, search, and a stats page per game.
- On a game, **▶ Play** opens Roblox's web player in a new tab.
- **Play in DigitBox (Local)** opens `/blox/?placeId=…` on the same address you
  are on: the player asks for a Roblox sign-in, then joins. **← DigitBox** goes back to /roblox.

## Good to know
- The player page and its relay load from DigitBox, but the game itself
  connects from the browser straight to Roblox's game servers. On a network
  that blocks Roblox, Local can open and still fail to join a game.
- **Workers Paid ($5/month)** is recommended (Pages Functions use the same
  plan): the free plan's 10 ms CPU limit can cut long sessions off.
- The player keeps a visitor's Roblox sign-in in that browser's storage for
  the address it was opened on. Any script on another page of that same
  address could in principle read it, and DigitBox loads Google AdSense. A
  separate domain keeps sign-ins apart from the rest of the site; serving the
  player from the main site trades that for not being blocked.
- Open the player in its own tab; it cannot run inside an iframe.
- To pin a Roblox engine build, add the variable `ROBLOX_ENGINE_VERSION` (looks like
  `version-0123456789abcdef`). Without it, the newest build is used.
- The player only reads the `ROBLOX_*` settings above, so other site variables can't change it.
- Errors: Pages project → **Deployments** → a deployment → **Functions** → **Real-time logs**.
- Undo a bad change: Pages project → **Deployments** → an older one → **⋯** → **Rollback to this deployment**.
- Never edit `ALLOWED_HOST` in the code: it keeps the relay Roblox-only so it can't be used as an open proxy.

## Without Pages: a separate Worker
[`worker.js`](worker.js) also runs as its own Worker (paste it into a new Worker,
or `npx wrangler deploy` here). It then only works on your own domain, through
routes like `digitbox.dev/blox*` and `digitbox.dev/wisp*`, never on
`digitbox.pages.dev`. As its own Worker it reads `CACHE`, `ACCESS_TEAM`,
`ACCESS_AUD` and `ENGINE_VERSION` (no `ROBLOX_` prefix).
