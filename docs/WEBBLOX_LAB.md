# Roblox Cloudflare compatibility prototype

Open /api/webblox/lab in a top-level tab on the Pages preview deployment. This is a real infrastructure lab, not a playable Roblox client. It uses the same DIGITBOX_GAMES R2 binding as the existing games endpoint and adds no package dependency or new hosting account.

## Run checks
- The page checks secure context, COOP/COEP isolation, shared WebAssembly memory, and WebTransport browser support (not a game-server connection).
- It fetches and runs a real, original 41-byte WASM add function, expecting 42.
- The Edge API checks the existing R2 bucket for webblox/engine/WebClient.wasm, and makes a credential-free request to Roblox's public client-version endpoint.
- If authorized to store and serve the engine, put the uncompressed WebClient.wasm at that exact R2 key and explicitly set WEBBLOX_ENGINE_TEST=true in the **preview** environment. The optional compile button streams the engine and compiles it; it does not instantiate the game. Do not enable on production without verifying distribution rights and access controls.
- Missing assets or bindings are reported, not treated as success.

## Remaining work
Webblox uses a service worker, browser-side TLS through Epoxy/Wisp, and direct WebTransport multiplayer. Cloudflare Pages does not provide the original Bun server. Workers TCP connect prohibits certain destinations (including Cloudflare IPs); connectivity needs a real deployed experiment before committing to a Wisp port. Next-on-Pages WebSocket upgrades may need a standalone Worker. A successful HTTPS version check is not evidence of Wisp compatibility.

No session cookies, proxy, sign-in or upstream proprietary assets are included. Do not ask players to paste .ROBLOSECURITY credentials. Confirm permission, safe authentication, isolation on a separate origin, and network compatibility before adding a playable client or publishing to the public game catalog.

Upstream: https://github.com/x8rr/webblox-built
Cloudflare TCP documentation: https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/
