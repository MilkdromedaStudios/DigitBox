// DigitBox's Roblox player ("Local" play) in ONE file.
//
// On Cloudflare Pages, cloudflare/pages-entry.js puts this player in front of
// the Next.js site (npm run pages:build), so /blox and /wisp work on every
// site address, digitbox.pages.dev included. There it gets its settings as
// ROBLOX_CACHE, ROBLOX_ENGINE_VERSION, ROBLOX_ACCESS_TEAM and ROBLOX_ACCESS_AUD.
//
// It can also run as its own Worker: paste this file into the Cloudflare
// dashboard (Workers & Pages > Create > Worker > Edit code), then add routes
// such as digitbox.dev/blox* and digitbox.dev/wisp* (see DASHBOARD_SETUP.md).
// Browsing, search and game stats live at /roblox (the Next.js site).
//
//   /                -> redirects to /blox/
//   /blox/           -> the Webblox page (index.html, host.js, host.css, sw.js)
//                       from github.com/x8rr/webblox-built (pinned commit), plus
//                       epoxy.mjs from @mercuryworkshop/epoxy-transport
//   /blox/engine/*   -> Roblox's WebClientApp engine, from setup.rbxcdn.com
//   /blox/cdn/*      -> Roblox's unchanging game files (*.rbxcdn.com), via R2
//   /wisp/           -> Wisp relay that ONLY reaches *.roblox.com and
//                       *.rbxcdn.com on port 443 (never an open proxy)
//   /health          -> "ok"
//
// Optional variables (Worker > Settings > Variables and Secrets):
//   ACCESS_TEAM   your Zero Trust team domain, e.g. myteam.cloudflareaccess.com
//   ACCESS_AUD    the Access application's Audience (AUD) tag
//                 With both set, every request must carry a valid Cloudflare
//                 Access login, so only people you allow can open the player.
//   ENGINE_VERSION  pin a Roblox build, e.g. version-0123456789abcdef
//
// Optional R2 bucket binding (Worker > Settings > Bindings > R2 bucket):
//   CACHE         with this bound, every engine and page file is saved to R2
//                 the first time anyone loads it, and served from R2 after
//                 that, so Roblox's CDN is only asked once per file per build.
//                 Game files (maps, models, textures, sounds) the player asks
//                 /blox/cdn/ for are saved the same way, under
//                 webblox-cache/cdn/.
//
// TLS runs inside the player's browser, so this Worker only ever relays
// encrypted bytes and never sees anyone's Roblox session.

import { connect } from "cloudflare:sockets";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

// Only Roblox-owned hostnames, only HTTPS. Without this, the relay would be an
// open proxy anyone could use for anything. Do not widen it.
const ALLOWED_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*(?:roblox\.com|rbxcdn\.com)$/;
const ALLOWED_PORTS = new Set([443]);
// Limit on TCP streams one browser tab can hold open through one WebSocket.
const MAX_STREAMS = 64;
// Packets a client may send on a stream before it must wait for CONTINUE.
const BUFFER_SIZE = 128;

const CDN = "https://setup.rbxcdn.com/webclient";
const CLIENT_VERSION_URL = "https://clientsettings.roblox.com/v2/client-version/WebClientApp";
const FLAGS_URL = "https://clientsettingscdn.roblox.com/v2/settings/application/WebClientApp";
const VERSION_RE = /^version-[0-9a-f]{16}$/;
// Engine content paths as Roblox's metadata list writes them.
const ENGINE_PATH = /^[A-Za-z0-9_@ .()+-]+(?:\/[A-Za-z0-9_@ .()+-]+)*$/;
// Where the player page comes from. Pinned so an upstream change cannot
// silently change your site; update the commit to take a newer version.
const WEBBLOX = "https://raw.githubusercontent.com/x8rr/webblox-built/2a6ce05ed603c354f0dc6684b082c00ad69ebd6b/webblox";
// R2 keys for page files include the pinned versions, so an update never
// serves an old copy.
const HOST_CACHE_PREFIX = "webblox-cache/host-2a6ce05-epoxy-3.0.1";
const HOST_FILES = {
  "index.html": `${WEBBLOX}/index.html`,
  "host.js": `${WEBBLOX}/host.js`,
  "host.css": `${WEBBLOX}/host.css`,
  "sw.js": `${WEBBLOX}/sw.js`,
  "epoxy.mjs": "https://cdn.jsdelivr.net/npm/@mercuryworkshop/epoxy-transport@3.0.1/dist/index.mjs",
};

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".otf": "font/otf",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
};

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/health") return text("ok");
    if (!(await accessAllowed(request, env))) {
      return text("Private player: sign in through Cloudflare Access first.", 403);
    }

    if (path === "/wisp" || path.startsWith("/wisp/")) return handleWisp(request, env);
    if (path === "/blox" || (path === "/" && url.searchParams.has("placeId"))) {
      return new Response(null, { status: 308, headers: { location: `/blox/${url.search}` } });
    }
    if (path === "/") return new Response(null, { status: 308, headers: { location: "/blox/" } });
    // The back link is relative so it stays on whichever DigitBox address the
    // player was opened from. On a domain of its own there is no /roblox page.
    // Leaving a game goes to /roblox/game/<placeId> (LEAVE_SCRIPT).
    if (path === "/roblox" || /^\/roblox\/game\/[1-9]\d{0,19}$/.test(path)) {
      return Response.redirect(`https://digitbox.dev${path}`, 302);
    }
    if (path.startsWith("/blox/")) return handleBlox(request, env, ctx, path);
    return notFound();
  },
};

// ---------------------------------------------------------------------------
// /blox/: host page and engine
// ---------------------------------------------------------------------------

function isolated(headers = {}) {
  return new Headers({
    ...headers,
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
  });
}

function notFound() {
  return new Response("Not found", {
    status: 404,
    headers: isolated({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }),
  });
}

function text(body, status = 200) {
  return new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

function mimeFor(path) {
  const dot = path.lastIndexOf(".");
  return dot >= 0 ? MIME_TYPES[path.slice(dot).toLowerCase()] : undefined;
}

async function handleBlox(request, env, ctx, pathname) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: isolated({ allow: "GET, HEAD" }) });
  }
  if (pathname.startsWith("/blox/cdn/")) return serveCdn(request, env, ctx, pathname);
  let relative;
  try {
    relative = decodeURIComponent(pathname.slice("/blox/".length));
  } catch {
    return notFound();
  }
  if (relative === "") relative = "index.html";

  if (Object.hasOwn(HOST_FILES, relative)) return serveHostFile(request, env, ctx, relative);
  if (!relative.startsWith("engine/")) return notFound();

  const enginePath = relative.slice("engine/".length);
  if (!ENGINE_PATH.test(enginePath) || enginePath.split("/").some((part) => part === "." || part === "..")) {
    return notFound();
  }
  return serveEngine(request, env, ctx, enginePath);
}

async function serveHostFile(request, env, ctx, name) {
  if (name === "sw.js") return serveServiceWorker(request, env, ctx);
  if (name !== "index.html") return fetchHostFile(request, env, ctx, name);
  // The player page gets a "back to DigitBox" link while it loads or asks
  // for a sign-in. It sits above the sign-in box and hides once a game runs.
  // Ask for the whole file (no If-None-Match): the stored ETag describes the
  // page without the link, and the page is small.
  const plain = new Request(request.url, { method: request.method });
  const response = await fetchHostFile(plain, env, ctx, name);
  if (response.status !== 200 || typeof HTMLRewriter !== "function") return response;
  const headers = new Headers(response.headers);
  headers.delete("etag");
  headers.delete("content-length");
  if (!response.body) return new Response(null, { status: 200, headers });
  return new HTMLRewriter()
    .on("head", {
      element(element) {
        element.prepend(LEAVE_SCRIPT, { html: true });
      },
    })
    .on("body", {
      element(element) {
        element.append(BACK_LINK, { html: true });
      },
    })
    .transform(new Response(response.body, { status: 200, headers }));
}

const BACK_LINK =
  '<a id="digitbox-home" href="/roblox">&larr; DigitBox</a>' +
  "<style>#digitbox-home{position:fixed;top:16px;left:16px;z-index:20;padding:8px 14px;border-radius:999px;" +
  "background:rgba(6,11,26,.72);color:#e5e9ff;font:600 14px/1.2 system-ui,sans-serif;text-decoration:none;" +
  "border:1px solid rgba(138,159,255,.35)}#digitbox-home:hover,#digitbox-home:focus-visible{background:#8b5cf6;color:#fff}" +
  "#loading-overlay.loading-exiting~#digitbox-home,#loading-overlay[hidden]~#digitbox-home{display:none}</style>";

// Roblox's WasmPlayer.js leaves a game (in-game Leave, the loading screen's
// cancel button, Leave on a join error) with
//   window.close(), window.location.replace("about:blank")
// window.close() does nothing in a tab a script didn't open, so the visitor
// ended up on about:blank. This runs before the engine loads: close() sends
// the tab back to the game's DigitBox page and throws, so the about:blank line
// after it never runs. The throw is a marker, kept out of the console.
export const LEAVE_SCRIPT =
  "<script>(()=>{const leaving=new Error(\"digitbox: leaving the player\");" +
  "const id=new URLSearchParams(location.search).get(\"placeId\");" +
  "const home=/^[1-9]\\d{0,19}$/.test(id||\"\")?\"/roblox/game/\"+id:\"/roblox\";" +
  "window.addEventListener(\"error\",(e)=>{if(e.error===leaving)e.preventDefault()});" +
  "window.close=()=>{location.replace(home);throw leaving};})();</script>";

// The player's service worker hands every request for Roblox's servers to the
// page, which fetches it over Wisp, and keeps nothing: each launch downloaded
// every map, model, texture and sound again, through the relay. Files on
// *.rbxcdn.com whose address holds a content hash (or an engine version) never
// change and need no Roblox session, so the patched worker asks /blox/cdn/
// for those instead (serveCdn: R2, else Roblox's CDN once, then saved to R2).
// Anything /blox/cdn/ can't answer goes over Wisp as before. The patch also
// deletes the on-device copies an earlier version kept. If the pinned sw.js
// ever stops matching, it is served unchanged.
const SW_RESPOND = "event.respondWith(crossOrigin(request, event.clientId));";
const SW_CACHE_PATCH = String.raw`

// ---- DigitBox: Roblox's unchanging CDN files come from DigitBox's cache ----
const DBX_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*rbxcdn\.com$/;
const DBX_PATH = /^\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*$/;
const DBX_IMMUTABLE = /(?:^|[\/-])(?:[0-9a-f]{32,64}|version-[0-9a-f]{16})(?=$|[\/.-])/i;

// Copies kept on the device by an earlier version of this patch.
self.addEventListener("activate", (event) => event.waitUntil(caches.delete("digitbox-roblox-cdn-v1").catch(() => {})));

function dbxCacheable(request) {
  if (request.method !== "GET" || request.headers.has("range")) return false;
  const url = new URL(request.url);
  return url.protocol === "https:" && !url.port && !url.search && DBX_HOST.test(url.hostname) &&
    DBX_PATH.test(url.pathname) && DBX_IMMUTABLE.test(url.pathname);
}

async function dbxCrossOrigin(event) {
  const { request, clientId } = event;
  if (dbxCacheable(request)) {
    const url = new URL(request.url);
    try {
      const cached = await fetch(new URL("cdn/" + url.hostname + url.pathname, SCOPE));
      if (cached.status === 200) {
        return reply(200, "OK", [["content-type", cached.headers.get("content-type") || "application/octet-stream"]], await cached.arrayBuffer());
      }
    } catch {}
  }
  return crossOrigin(request, clientId);
}
`;

export function patchServiceWorker(source) {
  if (typeof source !== "string" || source.split(SW_RESPOND).length !== 2) return source;
  return source.replace(SW_RESPOND, "event.respondWith(dbxCrossOrigin(event));") + SW_CACHE_PATCH;
}

async function serveServiceWorker(request, env, ctx) {
  // Whole file every time (no If-None-Match): the stored ETag describes the
  // unpatched file, and it is small.
  const plain = new Request(request.url, { method: "GET" });
  const response = await fetchHostFile(plain, env, ctx, "sw.js");
  if (response.status !== 200) return response;
  const headers = new Headers(response.headers);
  headers.delete("etag");
  headers.delete("content-length");
  const body = patchServiceWorker(await response.text());
  return new Response(request.method === "HEAD" ? null : body, { status: 200, headers });
}

async function fetchHostFile(request, env, ctx, name) {
  const fromR2 = await r2Response(request, env, `${HOST_CACHE_PREFIX}/${name}`, mimeFor(name));
  if (fromR2) return fromR2;
  let upstream;
  try {
    upstream = await fetch(HOST_FILES[name], { cf: { cacheEverything: true, cacheTtl: 86400 } });
  } catch {
    upstream = null;
  }
  if (upstream?.ok && request.method === "GET") saveToR2(env, ctx, `${HOST_CACHE_PREFIX}/${name}`, HOST_FILES[name], mimeFor(name));
  if (!upstream || !upstream.ok) return new Response("Player page unavailable, try again shortly.", { status: 502, headers: isolated({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }) });
  return new Response(request.method === "HEAD" ? null : upstream.body, {
    headers: isolated({ "content-type": mimeFor(name), "cache-control": "no-cache" }),
  });
}

// ---------------------------------------------------------------------------
// Optional Cloudflare Access check
// ---------------------------------------------------------------------------

const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
let accessKeys = null;
async function accessAllowed(request, env) {
  const team = (env.ACCESS_TEAM || "").trim();
  const aud = (env.ACCESS_AUD || "").trim();
  if (!team && !aud) return true; // Access not configured: open to everyone.
  try {
    if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !aud) return false;
    const token = request.headers.get("cf-access-jwt-assertion") || "";
    const parts = token.split(".");
    if (parts.length !== 3 || token.length > 12000) return false;
    const [h, p, sig] = parts;
    const header = JSON.parse(new TextDecoder().decode(b64(h)));
    const claims = JSON.parse(new TextDecoder().decode(b64(p)));
    const now = Date.now() / 1000;
    const issuer = `https://${team}`;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (header.alg !== "RS256" || claims.iss !== issuer || !audiences.includes(aud) || !(claims.exp > now)) return false;
    if (!accessKeys || accessKeys.issuer !== issuer || accessKeys.until < now || !accessKeys.keys.some((k) => k.kid === header.kid)) {
      const res = await fetch(`${issuer}/cdn-cgi/access/certs`, { redirect: "manual" });
      if (!res.ok) return false;
      const { keys } = await res.json();
      accessKeys = { issuer, keys: Array.isArray(keys) ? keys : [], until: now + 300 };
    }
    const jwk = accessKeys.keys.find((k) => k.kid === header.kid && k.kty === "RSA");
    if (!jwk) return false;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64(sig), new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return false;
  }
}

// Which engine build to serve. ENGINE_VERSION pins one (recommended for a
// stable site); otherwise the current production build is used.
let cachedVersion = null;
async function engineVersion(env) {
  const pinned = (env.ENGINE_VERSION || "").trim();
  if (pinned) {
    if (!VERSION_RE.test(pinned)) throw new Error("ENGINE_VERSION must look like version-0123456789abcdef");
    return { upload: pinned, version: null };
  }
  if (cachedVersion && cachedVersion.until > Date.now()) return cachedVersion.value;
  const res = await fetch(CLIENT_VERSION_URL, { cf: { cacheTtl: 300, cacheEverything: true } });
  if (!res.ok) throw new Error(`client-version HTTP ${res.status}`);
  const data = await res.json();
  if (!VERSION_RE.test(data.clientVersionUpload ?? "")) throw new Error("unexpected client-version response");
  const value = { upload: data.clientVersionUpload, version: data.version ?? null };
  cachedVersion = { value, until: Date.now() + 300_000 };
  return value;
}

async function serveEngine(request, env, ctx, enginePath) {
  let version;
  try {
    version = await engineVersion(env);
  } catch (error) {
    return new Response(`Engine version unavailable: ${error.message}`, {
      status: 502,
      headers: isolated({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }),
    });
  }
  const source = `${CDN}/${version.upload}-RobloxWebClient`;

  // The Bun server wrote these two files at download time; build them here.
  if (enginePath === "version.json") {
    return json({ clientVersionUpload: version.upload, version: version.version, source, complete: true });
  }
  if (enginePath === "PinnedFlags.json") {
    const res = await fetch(FLAGS_URL, { cf: { cacheTtl: 300, cacheEverything: true } });
    if (!res.ok) return notFound();
    const flags = await res.json();
    return json({ engine: version.upload, pinnedAt: new Date().toISOString(), applicationSettings: flags.applicationSettings });
  }

  // Everything else: from R2 when it has been saved before, otherwise from
  // Roblox's CDN (and saved to R2 in the background for next time). The URL
  // and the R2 key include the version, so neither cache can go stale.
  const cacheKey = `webblox-cache/engine/${version.upload}/${enginePath}`;
  const sourceUrl = `${source}/${encodeURI(enginePath)}`;
  const fromR2 = await r2Response(request, env, cacheKey, mimeFor(enginePath) || "application/octet-stream");
  if (fromR2) return fromR2;

  const upstreamHeaders = new Headers();
  for (const name of ["if-none-match", "if-modified-since"]) {
    const value = request.headers.get(name);
    if (value) upstreamHeaders.set(name, value);
  }
  let upstream;
  try {
    upstream = await fetch(sourceUrl, {
      method: request.method,
      headers: upstreamHeaders,
      cf: { cacheEverything: true, cacheTtl: 7 * 24 * 3600 },
    });
  } catch {
    return notFound();
  }
  if (upstream.status === 304) {
    const headers = isolated({ "cache-control": "no-cache" });
    const etag = upstream.headers.get("etag");
    if (etag) headers.set("etag", etag);
    return new Response(null, { status: 304, headers });
  }
  if (!upstream.ok) return notFound();
  if (request.method === "GET") saveToR2(env, ctx, cacheKey, sourceUrl, mimeFor(enginePath) || "application/octet-stream");

  const headers = isolated({
    "content-type": mimeFor(enginePath) || upstream.headers.get("content-type") || "application/octet-stream",
    // Paths stay the same across engine versions, so the browser must
    // revalidate: a cached WebClient.js must never outlive its WebClient.wasm.
    "cache-control": "no-cache",
  });
  for (const name of ["etag", "last-modified"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(request.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers });
}

// ---------------------------------------------------------------------------
// /blox/cdn/<host>/<path>: Roblox's unchanging CDN files, kept in R2
// ---------------------------------------------------------------------------

// Only *.rbxcdn.com, only paths that name a content hash or engine version
// (those files never change), no query, plain characters only. Anything else
// is a 404 and the player falls back to fetching it over Wisp.
const CDN_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*rbxcdn\.com$/;
const CDN_PATH = /^\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*$/;
const CDN_IMMUTABLE = /(?:^|[\/-])(?:[0-9a-f]{32,64}|version-[0-9a-f]{16})(?=$|[\/.-])/i;

async function serveCdn(request, env, ctx, pathname) {
  // Only the player's own service worker uses this; browsers on other sites
  // can't hotlink it.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return text("Not available", 403);
  const rest = pathname.slice("/blox/cdn/".length);
  const slash = rest.indexOf("/");
  const host = slash > 0 ? rest.slice(0, slash) : "";
  const path = slash > 0 ? rest.slice(slash) : "";
  if (
    new URL(request.url).search ||
    !CDN_HOST.test(host) ||
    !CDN_PATH.test(path) ||
    path.split("/").some((part) => part === "." || part === "..") ||
    !CDN_IMMUTABLE.test(path)
  ) {
    return notFound();
  }

  const key = `webblox-cache/cdn/${host}${path}`;
  const fromR2 = await r2Response(request, env, key, null);
  if (fromR2) return fromR2;

  const sourceUrl = `https://${host}${path}`;
  let upstream;
  try {
    upstream = await fetch(sourceUrl, {
      method: request.method,
      redirect: "manual",
      cf: { cacheEverything: true, cacheTtl: 30 * 24 * 3600 },
    });
  } catch {
    upstream = null;
  }
  // Not a plain public file (signed, missing, moved): the player asks Roblox
  // itself, over Wisp.
  if (!upstream || upstream.status !== 200) {
    return new Response("Not cached", { status: 502, headers: isolated({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }) });
  }
  const contentType = upstream.headers.get("content-type") || "application/octet-stream";
  if (request.method === "GET") saveToR2(env, ctx, key, sourceUrl, contentType);
  const headers = isolated({ "content-type": contentType, "cache-control": "no-cache" });
  const etag = upstream.headers.get("etag");
  if (etag) headers.set("etag", etag);
  return new Response(request.method === "HEAD" ? null : upstream.body, { status: 200, headers });
}

// ---------------------------------------------------------------------------
// Optional R2 file cache (binding: CACHE)
// ---------------------------------------------------------------------------

const MAX_CACHED_BYTES = 300 * 1024 * 1024;
// R2 multipart: every part except the last must be the same size (>= 5 MiB).
const PART_BYTES = 10 * 1024 * 1024;

// A saved copy, or null when there is no bucket or no copy yet.
async function r2Response(request, env, key, contentType) {
  if (!env.CACHE) return null;
  let object;
  try {
    object = request.method === "HEAD" ? await env.CACHE.head(key) : await env.CACHE.get(key, { onlyIf: request.headers });
  } catch {
    return null; // R2 trouble never breaks the player: fall back to the CDN.
  }
  if (!object) return null;
  const type = contentType || object.httpMetadata?.contentType || "application/octet-stream";
  const headers = isolated({ "content-type": type, "cache-control": "no-cache", etag: object.httpEtag, "x-digitbox-cache": "r2" });
  // onlyIf matched the browser's copy (If-None-Match): no body needed.
  if (request.method === "GET" && !("body" in object)) return new Response(null, { status: 304, headers });
  headers.set("content-length", String(object.size));
  return new Response(request.method === "HEAD" ? null : object.body, { headers });
}

// Saves url to R2 under key after the response is sent. It downloads the file
// a second time (normally from Cloudflare's edge cache) instead of splitting
// the player's stream, and uploads it in 10 MB parts, so the Worker never
// holds more than one part in memory, even for the 100 MB engine.
function saveToR2(env, ctx, key, url, contentType) {
  if (!env.CACHE || !ctx?.waitUntil) return;
  ctx.waitUntil((async () => {
    let upload = null;
    try {
      if (await env.CACHE.head(key)) return; // Someone else saved it already.
      const res = await fetch(url, { cf: { cacheEverything: true, cacheTtl: 7 * 24 * 3600 } });
      if (!res.ok || !res.body) return;
      const options = { httpMetadata: { contentType } };
      const reader = res.body.getReader();
      const parts = [];
      let part = new Uint8Array(PART_BYTES);
      let filled = 0;
      let total = 0;
      const sendPart = async () => {
        upload ??= await env.CACHE.createMultipartUpload(key, options);
        parts.push(await upload.uploadPart(parts.length + 1, part));
        part = new Uint8Array(PART_BYTES);
        filled = 0;
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_CACHED_BYTES) {
          await reader.cancel();
          throw new Error("too large to cache");
        }
        let offset = 0;
        while (offset < value.byteLength) {
          const take = Math.min(PART_BYTES - filled, value.byteLength - offset);
          part.set(value.subarray(offset, offset + take), filled);
          filled += take;
          offset += take;
          if (filled === PART_BYTES) await sendPart();
        }
      }
      if (!upload) {
        // Small file: one plain upload.
        await env.CACHE.put(key, part.subarray(0, filled), options);
        return;
      }
      if (filled > 0) parts.push(await upload.uploadPart(parts.length + 1, part.subarray(0, filled)));
      await upload.complete(parts);
      upload = null;
    } catch {
      // Best effort: nothing half-written is kept, and the next visitor
      // triggers another try.
      if (upload) await upload.abort().catch(() => {});
    }
  })());
}

function json(data) {
  return new Response(JSON.stringify(data), {
    headers: isolated({ "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" }),
  });
}

// ---------------------------------------------------------------------------
// /wisp/: Wisp v1 relay, Roblox only
// ---------------------------------------------------------------------------
//
// Wisp packet: [type u8][stream id u32 LE][payload]
//   0x01 CONNECT  payload: [stream type u8][port u16 LE][hostname utf-8]
//   0x02 DATA     payload: raw bytes
//   0x03 CONTINUE payload: [buffer remaining u32 LE]
//   0x04 CLOSE    payload: [reason u8]
// Spec: https://github.com/MercuryWorkshop/wisp-protocol

const CONNECT = 0x01;
const DATA = 0x02;
const CONTINUE = 0x03;
const CLOSE = 0x04;
const TCP = 0x01;

const REASON = {
  voluntary: 0x02,
  network: 0x03,
  invalid: 0x41,
  unreachable: 0x42,
  blocked: 0x48,
  throttled: 0x49,
};

const decoder = new TextDecoder();

function packet(type, streamId, payload) {
  const length = payload ? payload.byteLength : 0;
  const out = new Uint8Array(5 + length);
  out[0] = type;
  new DataView(out.buffer).setUint32(1, streamId, true);
  if (payload) out.set(payload, 5);
  return out;
}

function u32(value) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

function originAllowed(request, env) {
  const origin = request.headers.get("origin");
  const self = new URL(request.url).origin;
  const extra = (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (extra.includes("*")) return true;
  // Browsers always send Origin on a WebSocket; a missing one is a script.
  if (!origin) return false;
  return origin === self || extra.includes(origin);
}

function handleWisp(request, env) {
  if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") {
    return text("This is a Wisp WebSocket endpoint.", 426);
  }
  if (!originAllowed(request, env)) return text("Origin not allowed", 403);

  const pair = new WebSocketPair();
  const [client, server] = Object.values(pair);
  server.accept();
  try {
    server.binaryType = "arraybuffer";
  } catch {}
  runWisp(server);

  // Echo a subprotocol only if the client asked for one; otherwise the
  // browser would reject the handshake.
  const headers = new Headers();
  const asked = request.headers.get("sec-websocket-protocol");
  if (asked) headers.set("sec-websocket-protocol", asked.split(",")[0].trim());
  return new Response(null, { status: 101, webSocket: client, headers });
}

function runWisp(ws) {
  const streams = new Map();
  let open = true;

  const send = (bytes) => {
    if (!open) return;
    try {
      ws.send(bytes);
    } catch {
      shutdown();
    }
  };

  const closeStream = (id, reason, notify = true) => {
    const stream = streams.get(id);
    if (!stream) return;
    streams.delete(id);
    try {
      stream.socket.close();
    } catch {}
    if (notify) send(packet(CLOSE, id, Uint8Array.of(reason)));
  };

  const shutdown = () => {
    if (!open) return;
    open = false;
    for (const id of [...streams.keys()]) closeStream(id, REASON.voluntary, false);
    try {
      ws.close(1000, "closed");
    } catch {}
  };

  const openStream = (id, payload) => {
    if (payload.byteLength < 3) return send(packet(CLOSE, id, Uint8Array.of(REASON.invalid)));
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    const type = payload[0];
    const port = view.getUint16(1, true);
    const hostname = decoder.decode(payload.subarray(3)).trim().toLowerCase().replace(/\.$/, "");

    if (streams.has(id) || id === 0) return send(packet(CLOSE, id, Uint8Array.of(REASON.invalid)));
    // UDP is not supported by Workers and not needed: game traffic is
    // WebTransport straight from the browser to Roblox.
    if (type !== TCP) return send(packet(CLOSE, id, Uint8Array.of(REASON.invalid)));
    if (hostname.length > 253 || !ALLOWED_HOST.test(hostname) || !ALLOWED_PORTS.has(port)) {
      return send(packet(CLOSE, id, Uint8Array.of(REASON.blocked)));
    }
    if (streams.size >= MAX_STREAMS) return send(packet(CLOSE, id, Uint8Array.of(REASON.throttled)));

    let socket;
    try {
      socket = connect({ hostname, port });
    } catch {
      return send(packet(CLOSE, id, Uint8Array.of(REASON.unreachable)));
    }
    const stream = { socket, writer: socket.writable.getWriter(), queue: Promise.resolve(), inflight: 0, written: 0 };
    streams.set(id, stream);

    socket.opened.catch(() => closeStream(id, REASON.unreachable));

    // Remote -> browser.
    (async () => {
      const reader = socket.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!streams.has(id)) return;
          send(packet(DATA, id, value));
        }
        closeStream(id, REASON.voluntary);
      } catch {
        closeStream(id, REASON.network);
      }
    })();
  };

  // Browser -> remote, in order, with Wisp flow control.
  const writeStream = (id, payload) => {
    const stream = streams.get(id);
    if (!stream) return;
    stream.inflight++;
    stream.queue = stream.queue
      .then(() => stream.writer.write(payload))
      .then(() => {
        stream.inflight--;
        stream.written++;
        if (stream.written >= BUFFER_SIZE / 4 && streams.has(id)) {
          stream.written = 0;
          send(packet(CONTINUE, id, u32(Math.max(0, BUFFER_SIZE - stream.inflight))));
        }
      })
      .catch(() => closeStream(id, REASON.network));
  };

  const handle = (bytes) => {
    if (!open || bytes.byteLength < 5) return;
    const type = bytes[0];
    const id = new DataView(bytes.buffer, bytes.byteOffset, 5).getUint32(1, true);
    const payload = bytes.subarray(5);

    if (type === CONNECT) openStream(id, payload);
    else if (type === DATA) writeStream(id, payload);
    else if (type === CLOSE) closeStream(id, 0, false);
    // CONTINUE from a client and unknown types are ignored.
  };

  // Depending on the compatibility date, binary messages arrive as an
  // ArrayBuffer or a Blob. A Blob needs an await, so messages go through one
  // queue to keep their order.
  let inbox = Promise.resolve();
  ws.addEventListener("message", (event) => {
    const data = event.data;
    if (typeof data === "string") return; // Wisp is binary only.
    if (data instanceof ArrayBuffer) {
      inbox = inbox.then(() => handle(new Uint8Array(data)));
    } else if (ArrayBuffer.isView(data)) {
      inbox = inbox.then(() => handle(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)));
    } else if (data && typeof data.arrayBuffer === "function") {
      const read = data.arrayBuffer();
      inbox = inbox.then(async () => handle(new Uint8Array(await read)));
    }
    inbox = inbox.catch(() => shutdown());
  });
  ws.addEventListener("close", shutdown);
  ws.addEventListener("error", shutdown);

  // Wisp v1 handshake: CONTINUE on stream 0 announces the buffer size.
  send(packet(CONTINUE, 0, u32(BUFFER_SIZE)));
}

