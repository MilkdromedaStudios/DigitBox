# Private Webblox Worker — deployment checklist

This is a real R2 asset host plus an experimental Wisp v1 TCP relay, not a verified playable release. It is fail-closed behind Cloudflare Access; never put a credential-handling third-party client on the main DigitBox origin or make it public without reviewing its code and supported authentication. Upstream's login mechanism is not an official Roblox OAuth gameplay flow. Do not paste or collect Roblox session cookies. No Roblox assets or upstream host code are distributed by this commit.

## 1. Prepare Cloudflare

- Use a dedicated **private** R2 bucket named digitbox-webblox-private, or change the binding to an existing bucket only if direct public access is disabled. Do not turn off public access for the existing game bucket if that would break other games.
- In Zero Trust > Access > Applications, create a self-hosted app for roblox.digitbox.dev, with an Allow policy for the operator/testers only. Copy its Application Audience (AUD) and team domain (for example myteam.cloudflareaccess.com). Protect every path, including /wisp/. Do not create a bypass policy.
- Edit cloudflare/webblox-worker/wrangler.toml: ACCESS_TEAM, ACCESS_AUD, bucket name if necessary, and RELEASE (use a new unique prefix per upload).
- Disable workers.dev and preview URLs (already configured); keep the relay disabled initially.

## 2. Stage a reviewed player build

The Worker serves the same /blox/ paths expected by https://github.com/x8rr/webblox-built. Obtain an authorized, audited copy from upstream independently. Confirm distribution permission for its code and Roblox engine assets before staging. Upstream documentation describes preparing its engine and Epoxy client; this repository does not fetch or distribute them. Review the host's session handling and remove unsupported credential collection before any account test. For a real gameplay session, an approved integration is required; Open Cloud OAuth is not equivalent.

To stage a release, run `node scripts/stage-release.mjs <release>` from cloudflare/webblox-worker (after `npx wrangler login`), using a new release name each time, e.g. `preview-2`. It downloads the host page (pinned x8rr/webblox-built commit), epoxy.mjs, and the engine core from setup.rbxcdn.com into staging/<release>/ (gitignored), writes engine/version.json and engine/PinnedFlags.json, and uploads everything with `wrangler r2 object put` under <release>/. A second argument pins an engine build (`version-<16 hex>`). Then set RELEASE in wrangler.toml and redeploy.

Roblox no longer publishes WebClient.metadata.json; the engine's content list is now WebClient.fsindex.txt and its ~2,900 content files are fetched on demand. Any engine/ file not staged in R2 is streamed from the Roblox CDN folder named in the release's engine/version.json (the same fallback as upstream's server/blox.ts), so only the files above need staging. No large assets go through Pages' 25 MiB static-file cap.

## 3. Deploy

From a local clone of DigitBox:
```sh
cd cloudflare/webblox-worker
npm install
npx wrangler login
npm test
npm run deploy
```
The custom domain route creates roblox.digitbox.dev. Verify it is protected by Access; unauthenticated requests must never receive player assets. The Worker independently validates the signed Access JWT and its audience.

Visit https://roblox.digitbox.dev/health after authenticating through Access. Missing assets are listed. Visit https://roblox.digitbox.dev/probe to test direct TLS connections to fixed Roblox hosts. Cloudflare may block raw sockets to Cloudflare-owned IP ranges; HTTPS fetch success is not proof of Wisp support. If probes fail, leave the relay disabled. If they succeed, set ENABLE_RELAY=true and redeploy for a limited test.

The relay supports only Wisp v1 TCP, no UDP, only *.roblox.com and *.rbxcdn.com on port 443, with per-WebSocket limits (32 streams, 4 GiB, 4 hours). One WebSocket carries a whole play session, so the limits must outlast a game; a Cloudflare runtime update can still end a connection after about 20 minutes. Tested locally with wrangler dev: TLS to Roblox API and CDN hosts through the relay works, and other hosts, ports and origins are refused. A full in-browser join is not yet verified. Do not relax it into an unrestricted proxy. Probe results and a full live client test are necessary before expanding.

## 4. Connect Pages

In DigitBox Pages > Settings > Variables and Secrets set WEBBLOX_PLAYER_ORIGIN=https://roblox.digitbox.dev (production and preview as appropriate). Redeploy Pages. In Misc > Webblox, enter a public place ID; the private player button opens the same DigitBox-owned isolated subdomain at /blox/?placeId=... instead of roblox.com. Official Roblox remains an optional fallback. If the variable is absent the self-hosted button is hidden.

## What is still blocked
- No verified upstream build or engine files are staged, and no Cloudflare resources have been provisioned by this PR.
- The Worker is not tested against real Epoxy/Roblox traffic; exact host list and socket limits may need adjustment after a legitimate test.
- A supported, safe gameplay-authentication path is not available in this implementation. Do not expose the upstream session-cookie prompt to public visitors.
- No successful join, game rendering, or multiplayer session is claimed.
- Cloudflare Access is for tester authorization, not a Roblox login.

References: https://github.com/x8rr/webblox-built ; https://github.com/MercuryWorkshop/wisp-protocol/tree/v1 ; https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/

## Dashboard single-file setup alternative
The standalone dashboard Worker uses the existing private DeepForge R2 bucket with binding BUCKET and reads only webblox/preview-1/ (or webblox/<RELEASE>/). Enable Worker-level Cloudflare Access on production and allow selected testers; this version checks ctx.access and does not require ACCESS_TEAM or ACCESS_AUD. Use roblox.digitbox.dev as the custom domain and keep ENABLE_RELAY=false until probes succeed. The modular Wrangler build above uses its own configuration and is a separate deployment option. Do not deploy both to the same custom domain.
