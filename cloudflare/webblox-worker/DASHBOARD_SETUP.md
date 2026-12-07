# roblox.digitbox.dev: setup with only the Cloudflare dashboard

No terminal, no Wrangler, no R2 uploads. You paste one file.

## 1. Create the Worker
1. Open dash.cloudflare.com, then **Workers & Pages** → **Create** → **Create Worker** (start from "Hello World").
2. Name it `digitbox-roblox` and click **Deploy**.
3. Click **Edit code**. Delete everything in the editor, paste the whole contents of
   [`worker.js`](worker.js), and click **Deploy**.

## 2. Put it on roblox.digitbox.dev
1. In the Worker, open **Settings** → **Domains & Routes** → **Add** → **Custom domain**.
2. Type `roblox.digitbox.dev` and click **Add domain**. If it says a DNS record
   already exists, delete the `roblox` record under digitbox.dev → DNS first.
3. On the same page, turn **workers.dev** and **Preview URLs** off so the
   Worker is only reachable on your domain.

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
1. Open **Zero Trust** → **Access** → **Applications** → **Add an application** → **Self-hosted**.
2. Application domain: `roblox.digitbox.dev`. Add a policy: **Allow**, include
   **Emails**, and list the testers' emails. Save.
3. Copy the application's **Audience (AUD) tag** (on its Overview page), and your
   **team domain** (Zero Trust → Settings → Custom Pages, e.g. `myteam.cloudflareaccess.com`).
4. In the Worker: **Settings** → **Variables and Secrets** → **Add**:
   - `ACCESS_TEAM` = your team domain
   - `ACCESS_AUD` = the AUD tag

   Click **Deploy**. From now on only signed-in testers get through. If either
   value is wrong, everyone gets "sign in through Cloudflare Access first".

Skipping this step leaves the player open to anyone with the link, which is fine
while you want everyone to test it.

## 5. Check it
- `https://roblox.digitbox.dev/health` shows `ok`.
- `https://roblox.digitbox.dev/` signs you in (if you did step 4), then shows the Webblox launcher.
- `https://roblox.digitbox.dev/blox/?placeId=920587237` opens a game directly.
- To join, the page asks for a Roblox sign-in. It stays in that browser and is
  sent only to Roblox, encrypted.

## 6. Show the button on DigitBox
In **Workers & Pages** → the **digitbox** Pages project → **Settings** →
**Variables and Secrets**, add `WEBBLOX_PLAYER_ORIGIN` = `https://roblox.digitbox.dev`,
then redeploy Pages (Deployments → latest → **Retry deployment**). The Roblox
page then shows **Play in DigitBox** on every game, next to **Play** (which opens
the game on roblox.com), and Misc → Webblox shows **Open private Webblox player**.

## Good to know
- **Workers Paid ($5/month)** is recommended: the free plan's 10 ms CPU limit can cut long sessions off.
- Open the player in its own tab; it cannot run inside an iframe.
- To pin a Roblox engine build, add the variable `ENGINE_VERSION` (looks like
  `version-0123456789abcdef`). Without it, the newest build is used.
- Errors: Worker → **Logs** → **Begin log stream**.
- Undo a bad change: Worker → **Deployments** → pick an older one → **Rollback**.
- Never edit `ALLOWED_HOST` in the code: it keeps the relay Roblox-only so it can't be used as an open proxy.
