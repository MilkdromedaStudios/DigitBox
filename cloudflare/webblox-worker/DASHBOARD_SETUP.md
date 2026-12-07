# DigitBox's Roblox player: setup with only the Cloudflare dashboard

No terminal, no Wrangler, no R2 uploads. You paste one file.

Browsing, search and game stats are part of the main site at
**digitbox.dev/roblox**. This Worker is only the player behind each game's
**Local** button ("Play in DigitBox (Local)"). It runs at **digitbox.dev/blox/**,
on the main domain, so it works wherever digitbox.dev works, even on networks
that block subdomains.

## 1. Create the Worker (skip if you already have `digitbox-roblox`)
1. Open dash.cloudflare.com, then **Workers & Pages** → **Create** → **Create Worker** (start from "Hello World").
2. Name it `digitbox-roblox` and click **Deploy**.
3. Click **Edit code**. Delete everything in the editor, paste the whole contents of
   [`worker.js`](worker.js), and click **Deploy**.

## 2. Put it on digitbox.dev/blox
1. In the Worker, open **Settings** → **Domains & Routes** → **Add** → **Route**.
2. **Zone:** `digitbox.dev`. **Route:** `digitbox.dev/blox*`. Click **Add route**.
3. Add a second route the same way: `digitbox.dev/wisp*`.
4. On the same page, turn **workers.dev** and **Preview URLs** off.

These two routes send only `/blox…` and `/wisp…` to the Worker; every other
page of digitbox.dev stays on the Pages site. Until they exist, **Local**
shows a "Local play isn't switched on yet" page with a Play on Roblox button.

The custom domain `roblox.digitbox.dev` can stay or go: the site doesn't link
to it anymore. (Remove it under **Domains & Routes** if you like.)

## 3. Save game files in R2 (recommended)
With this, each engine file is downloaded from Roblox only once and then served
from your own R2 bucket, so later loads come straight from Cloudflare.
1. Open **R2 Object Storage** → **Create bucket**, name it `digitbox-roblox-cache`, and click **Create**.
2. In the Worker: **Settings** → **Bindings** → **Add** → **R2 bucket**.
3. **Variable name:** `CACHE` (exactly). **R2 bucket:** `digitbox-roblox-cache`. Click **Deploy**.
4. Optional cleanup: in the bucket, **Settings** → **Object lifecycle rules** → **Add rule**,
   prefix `webblox-cache/`, delete objects 60 days after upload. Files from old
   Roblox builds then go away on their own; current ones are saved again on demand.

The first person to load a game gets the files from Roblox while the Worker saves
copies in the background (about a minute for the 100 MB engine). After that,
responses carry the header `x-digitbox-cache: r2`. R2's free tier (10 GB) holds
a whole engine build (~260 MB) many times over. Without the binding the player
still works; it just fetches from Roblox each time.

## 4. Lock it to your testers (optional)
Only for a test period: with Access in front of `digitbox.dev/blox*` and
`digitbox.dev/wisp*`, only people you allow can use Local play.
1. Open **Zero Trust** → **Access** → **Applications** → **Add an application** → **Self-hosted**.
2. Add both paths on `digitbox.dev` (`blox` and `wisp`). Add a policy: **Allow**,
   include **Emails**, and list the testers' emails. Save.
3. Copy the application's **Audience (AUD) tag** and your **team domain**
   (e.g. `myteam.cloudflareaccess.com`).
4. In the Worker: **Settings** → **Variables and Secrets** → add `ACCESS_TEAM`
   and `ACCESS_AUD`, then **Deploy**.

Skip this to let everyone play.

## 5. Check it
- `https://digitbox.dev/roblox` shows popular games, search, and a stats page per game.
- On a game, **▶ Play** opens Roblox's web player in a new tab.
- **Play in DigitBox (Local)** opens `https://digitbox.dev/blox/?placeId=…`: the
  player asks for a Roblox sign-in, then joins. **← DigitBox** goes back to /roblox.

## Good to know
- **Workers Paid ($5/month)** is recommended: the free plan's 10 ms CPU limit can cut long sessions off.
- The player keeps a visitor's Roblox sign-in in that browser's storage for
  digitbox.dev. Since the player now shares the digitbox.dev origin, any script
  that runs on a digitbox.dev page could in principle read it, and digitbox.dev
  already loads Google AdSense. A separate domain (like roblox.digitbox.dev)
  keeps sign-ins apart from the rest of the site; digitbox.dev/blox trades that
  for not being blocked.
- Open the player in its own tab; it cannot run inside an iframe.
- To pin a Roblox engine build, add the variable `ENGINE_VERSION` (looks like
  `version-0123456789abcdef`). Without it, the newest build is used.
- Errors: Worker → **Logs** → **Begin log stream**.
- Undo a bad change: Worker → **Deployments** → pick an older one → **Rollback**.
- Never edit `ALLOWED_HOST` in the code: it keeps the relay Roblox-only so it can't be used as an open proxy.
