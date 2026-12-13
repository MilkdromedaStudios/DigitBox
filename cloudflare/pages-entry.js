// Cloudflare Pages entry point for digitbox.dev and digitbox.pages.dev.
//
// Built with:  next-on-pages --custom-entrypoint=cloudflare/pages-entry.js
// (npm run pages:build). next-on-pages swaps the import below for the Next.js
// app it generated, so every page and /api route still goes to Next.
//
// The Roblox player ("Local" play) is the only exception. Its Wisp relay is a
// WebSocket, and next-on-pages cannot pass a WebSocket through a Next route,
// so /blox* and /wisp* go straight to the player instead. That keeps Local
// play on the same site as the rest of DigitBox, including digitbox.pages.dev,
// with no subdomain and no separate Worker.

import nextOnPages from "@cloudflare/next-on-pages/fetch-handler";
import player from "./webblox-worker/worker.js";

const PLAYER_PATH = /^\/(?:blox|wisp)(?:\/|$)/;

// Untrusted Studio games run on their own hostname (STUDIO_RUN_ORIGIN, e.g.
// play.digitbox.dev). That host serves ONLY sandboxed game files and the two
// Studio runtime scripts; every DigitBox page and API answers 404 there, so a
// game can never load the signed-in site in its own origin.
const RUN_HOST_PATH = /^\/(?:api\/play\/(?:run|preview)\/|studio\/(?:bridge|engine)\.js$|favicon\.ico$|robots\.txt$)/;

function runHost(env) {
  try { return env.STUDIO_RUN_ORIGIN ? new URL(env.STUDIO_RUN_ORIGIN).hostname : ""; } catch (_) { return ""; }
}

// The player only sees the settings meant for it, under ROBLOX_* names, so a
// site-wide variable (an ALLOWED_ORIGINS for the account API, say) can never
// widen the Roblox-only relay by accident.
function playerEnv(env) {
  return {
    CACHE: env.ROBLOX_CACHE,
    ENGINE_VERSION: env.ROBLOX_ENGINE_VERSION,
    ACCESS_TEAM: env.ROBLOX_ACCESS_TEAM,
    ACCESS_AUD: env.ROBLOX_ACCESS_AUD,
  };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const gameHost = runHost(env);
    if (gameHost && url.hostname === gameHost) {
      if (url.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n", { headers: { "Content-Type": "text/plain" } });
      if (!RUN_HOST_PATH.test(url.pathname)) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain", "X-Robots-Tag": "noindex" } });
      return nextOnPages.fetch(request, env, ctx);
    }
    if (PLAYER_PATH.test(url.pathname)) {
      return player.fetch(request, playerEnv(env), ctx);
    }
    return nextOnPages.fetch(request, env, ctx);
  },
};
