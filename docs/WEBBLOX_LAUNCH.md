# Webblox alpha
The bottom of /misc contains a separate Experimental section linking to /api/webblox/launch. Visitors can enter a public place ID or game URL, retrieve public game details and a sample of server occupancy, sign in on roblox.com, and open the game there. Private invite query strings are dropped. No account cookies or token exchange are performed by DigitBox. Requests are fixed-host and GET-only; no general-purpose proxy exists. Roblox's Web Play beta may not be available to all accounts and devices.

The existing /api/webblox/lab remains the R2/WASM infrastructure experiment. A fully embedded engine would still need authorized engine distribution, a compatible transport, and a supported gameplay-session integration. Roblox Open Cloud OAuth can establish identity but does not grant a gameplay session. No player engine bundle, game join relay, or embedded login is shipped by this PR.

Run node --test tests/security/roblox-launch.test.mjs and verify the two routes on the Pages preview. Public API endpoints may change; game links remain usable when metadata is unavailable. The launcher is an external handoff, not a claim of self-hosted multiplayer.

## Cloud play (roblox.digitbox.dev)
The private player Worker in `cloudflare/webblox-worker/` serves the Webblox client and a Roblox-only Wisp relay behind Cloudflare Access. Setup steps are in `docs/WEBBLOX_WORKER.md`.
