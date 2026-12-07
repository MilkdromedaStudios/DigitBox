// roblox.digitbox.dev: DigitBox's whole Roblox platform in ONE file.
//
// Paste this file into the Cloudflare dashboard (Workers & Pages > Create >
// Worker > Edit code). No Wrangler, no uploads: everything is fetched on
// demand and cached at Cloudflare's edge (and in R2, if you bind a bucket).
//
// Browse and find games:
//   /                -> home: popular, trending and more, from Roblox's lists
//   /search?q=       -> search every Roblox experience
//   /game/<placeId>  -> one experience: its stats, pictures and Play button
//   /saved           -> games saved in this browser
//   /api/home, /api/search, /api/game/<placeId>, /api/status
//                    -> the JSON those pages use, from Roblox's public APIs
//                       (no cookies, fixed hosts, cached for a few minutes)
//   Lists and search only show experiences Roblox rates Minimal or Mild for
//   all ages, and a game page refuses anything else.
//
// Play in DigitBox:
//   /blox/           -> the Webblox page (index.html, host.js, host.css, sw.js)
//                       from github.com/x8rr/webblox-built (pinned commit), plus
//                       epoxy.mjs from @mercuryworkshop/epoxy-transport
//   /blox/engine/*   -> Roblox's WebClientApp engine, from setup.rbxcdn.com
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
    // Old links (/?placeId=… and /blox) went straight to the player.
    if (path === "/blox" || (path === "/" && url.searchParams.has("placeId"))) {
      return new Response(null, { status: 308, headers: { location: `/blox/${url.search}` } });
    }
    if (path.startsWith("/blox/")) return handleBlox(request, env, ctx, path);
    if (path.startsWith("/api/")) return handleApi(request, env, ctx, url);
    return handleSite(request, path);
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
    .on("body", {
      element(element) {
        element.append(BACK_LINK, { html: true });
      },
    })
    .transform(new Response(response.body, { status: 200, headers }));
}

const BACK_LINK =
  '<a id="digitbox-home" href="/">&larr; DigitBox</a>' +
  "<style>#digitbox-home{position:fixed;top:16px;left:16px;z-index:20;padding:8px 14px;border-radius:999px;" +
  "background:rgba(6,11,26,.72);color:#e5e9ff;font:600 14px/1.2 system-ui,sans-serif;text-decoration:none;" +
  "border:1px solid rgba(138,159,255,.35)}#digitbox-home:hover,#digitbox-home:focus-visible{background:#8b5cf6;color:#fff}" +
  "#loading-overlay.loading-exiting~#digitbox-home,#loading-overlay[hidden]~#digitbox-home{display:none}</style>";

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
  const headers = isolated({ "content-type": contentType, "cache-control": "no-cache", etag: object.httpEtag, "x-digitbox-cache": "r2" });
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

// ---------------------------------------------------------------------------
// /api/: games, search and stats from Roblox's public APIs
// ---------------------------------------------------------------------------
//
// Fixed Roblox hosts only, GET (one POST for the maturity rating), no cookies,
// redirects refused. Every field is checked before it reaches a browser, and
// answers are cached so a busy page does not mean busy Roblox APIs.

const ID = /^[1-9]\d{0,19}$/;
// Only experiences Roblox rates as suitable for everyone.
const ALLOWED_MATURITY = new Set(["minimal", "mild"]);
const ART_URL = /^https:\/\/tr\.rbxcdn\.com\/[A-Za-z0-9-]+\/(?:768\/432|256\/256)\/Image\/Webp\/[A-Za-z0-9-]+$/;
const PAGE_TOKEN = /^[A-Za-z0-9+/=_-]{1,400}$/;
const HOME_SORTS = ["top-playing-now", "top-trending", "up-and-coming", "fun-with-friends", "top-revisited"];
const ROW_GAMES = 24;
const SEARCH_GAMES = 60;
const GAME_IMAGES = 6;

const API = {
  sorts: "https://apis.roblox.com/explore-api/v1/get-sorts",
  search: "https://apis.roblox.com/search-api/omni-search",
  universe: (placeId) => `https://apis.roblox.com/universes/v1/places/${placeId}/universe`,
  games: "https://games.roblox.com/v1/games",
  votes: "https://games.roblox.com/v1/games/votes",
  maturity: "https://apis.roblox.com/experience-guidelines-api/experience-guidelines/get-age-recommendation",
  art: "https://thumbnails.roblox.com/v1/games/multiget/thumbnails",
  icons: "https://thumbnails.roblox.com/v1/games/icons",
};

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function handleApi(request, env, ctx, url) {
  if (request.method !== "GET") return apiJson({ error: "Method not allowed" }, 405);
  const path = url.pathname;
  try {
    if (path === "/api/home") {
      return apiJson(await cached(ctx, "home-v1", 600, loadHome), 200, 120);
    }
    if (path === "/api/search") {
      const query = (url.searchParams.get("q") || "").replace(/\s+/g, " ").trim().slice(0, 80);
      const page = url.searchParams.get("page") || "";
      if (!query) return apiJson({ error: "Type something to search for." }, 400);
      if (page && !PAGE_TOKEN.test(page)) return apiJson({ error: "Invalid page." }, 400);
      const key = `search-v1:${query.toLowerCase()}:${page}`;
      return apiJson(await cached(ctx, key, 600, () => loadSearch(query, page)), 200, 120);
    }
    const game = /^\/api\/game\/([^/]+)$/.exec(path);
    if (game) {
      if (!ID.test(game[1])) return apiJson({ error: "That is not a Roblox place ID." }, 400);
      return apiJson(await cached(ctx, `game-v1:${game[1]}`, 300, () => loadGame(game[1])), 200, 60);
    }
    if (path === "/api/status") return apiJson(await loadStatus(env), 200, 60);
  } catch (error) {
    if (error instanceof ApiError) return apiJson({ error: error.message }, error.status);
    return apiJson({ error: "Roblox didn't answer. Try again in a moment." }, 502);
  }
  return apiJson({ error: "Not found" }, 404);
}

function apiJson(data, status = 200, maxAge = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": status === 200 && maxAge ? `public, max-age=${maxAge}` : "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

async function robloxJson(url, init = {}) {
  const response = await fetch(url, {
    ...init,
    redirect: "manual",
    headers: { accept: "application/json", ...init.headers },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const error = new Error(`Roblox HTTP ${response.status}`);
    error.upstreamStatus = response.status;
    throw error;
  }
  return response.json();
}

// Answers are kept in this Worker's memory and in Cloudflare's edge cache.
// Failures are never cached.
const memo = new Map();
const MEMO_LIMIT = 300;
async function cached(ctx, key, seconds, load) {
  const now = Date.now();
  const hit = memo.get(key);
  if (hit && hit.until > now) return hit.value;
  const cache = globalThis.caches?.default;
  const cacheKey = `https://roblox.digitbox.dev/__api-cache/${encodeURIComponent(key)}`;
  if (cache) {
    try {
      const stored = await cache.match(cacheKey);
      if (stored) {
        const value = await stored.json();
        remember(key, value, seconds);
        return value;
      }
    } catch {}
  }
  const value = await load();
  remember(key, value, seconds);
  if (cache) {
    const put = cache
      .put(cacheKey, new Response(JSON.stringify(value), { headers: { "content-type": "application/json", "cache-control": `max-age=${seconds}` } }))
      .catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(put);
  }
  return value;
}

function remember(key, value, seconds) {
  memo.delete(key);
  memo.set(key, { value, until: Date.now() + seconds * 1000 });
  while (memo.size > MEMO_LIMIT) memo.delete(memo.keys().next().value);
}

const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
const words = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const kidSafe = (minimumAge, maturity) => minimumAge === 0 && ALLOWED_MATURITY.has(maturity);

function likedPercent(up, down) {
  return up !== null && down !== null && up + down > 0 ? Math.round((up * 100) / (up + down)) : null;
}

// One list entry from Roblox's explore or search API, or null to skip it.
function summarize(game) {
  const universeId = String(game?.universeId ?? "");
  const placeId = String(game?.rootPlaceId ?? "");
  if (!ID.test(universeId) || !ID.test(placeId)) return null;
  if (game.isSponsored || !words(game.name, 120)) return null;
  if (!kidSafe(game.minimumAge, game.contentMaturity)) return null;
  return {
    universeId,
    placeId,
    title: words(game.name, 120),
    genre: words(game.genreL1, 40),
    playing: count(game.playerCount),
    rating: likedPercent(count(game.totalUpVotes), count(game.totalDownVotes)),
  };
}

function pick(list, max) {
  const games = [];
  const seen = new Set();
  for (const entry of Array.isArray(list) ? list : []) {
    const game = summarize(entry);
    if (!game || seen.has(game.universeId)) continue;
    seen.add(game.universeId);
    games.push(game);
    if (games.length === max) break;
  }
  return games;
}

// Wide artwork for cards. Optional: cards fall back to a coloured tile.
async function addArtwork(games) {
  const ids = [...new Set(games.map((game) => game.universeId))];
  const art = new Map();
  const batches = [];
  for (let i = 0; i < ids.length; i += 50) batches.push(ids.slice(i, i + 50));
  await Promise.all(
    batches.map(async (batch) => {
      try {
        const query = new URLSearchParams({
          universeIds: batch.join(","),
          countPerUniverse: "1",
          defaults: "true",
          size: "768x432",
          format: "Webp",
          isCircular: "false",
        });
        const { data } = await robloxJson(`${API.art}?${query}`);
        for (const entry of Array.isArray(data) ? data : []) {
          const image = entry?.thumbnails?.[0];
          if (image?.state === "Completed" && ART_URL.test(image.imageUrl ?? "")) art.set(String(entry.universeId), image.imageUrl);
        }
      } catch {}
    })
  );
  for (const game of games) game.thumbnail = art.get(game.universeId) ?? null;
}

async function loadHome() {
  const query = new URLSearchParams({ sessionId: crypto.randomUUID(), device: "computer", country: "all" });
  const data = await robloxJson(`${API.sorts}?${query}`);
  const sorts = Array.isArray(data?.sorts) ? data.sorts : [];
  const rows = [];
  for (const id of HOME_SORTS) {
    const sort = sorts.find((entry) => entry?.sortId === id);
    const games = pick(sort?.games, ROW_GAMES);
    if (games.length) rows.push({ id, title: words(sort.sortDisplayName, 60) || id, games });
  }
  if (!rows.length) throw new Error("No lists returned");
  await addArtwork(rows.flatMap((row) => row.games));
  return { rows };
}

async function loadSearch(query, page) {
  const params = new URLSearchParams({ searchQuery: query, sessionId: crypto.randomUUID(), pageType: "all" });
  if (page) params.set("pageToken", page);
  const data = await robloxJson(`${API.search}?${params}`);
  const results = Array.isArray(data?.searchResults) ? data.searchResults : [];
  const found = results.flatMap((group) => (group?.contentGroupType === "Game" && Array.isArray(group.contents) ? group.contents : []));
  const games = pick(found, SEARCH_GAMES);
  await addArtwork(games);
  const next = typeof data?.nextPageToken === "string" && PAGE_TOKEN.test(data.nextPageToken) ? data.nextPageToken : null;
  return { query, games, next };
}

function isoDate(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}

async function loadGame(placeId) {
  let universeId;
  try {
    universeId = String((await robloxJson(API.universe(placeId)))?.universeId ?? "");
  } catch (error) {
    if (error.upstreamStatus >= 400 && error.upstreamStatus < 500) throw new ApiError(404, "We couldn't find that experience.");
    throw error;
  }
  if (!ID.test(universeId)) throw new ApiError(404, "We couldn't find that experience.");

  const artQuery = new URLSearchParams({
    universeIds: universeId,
    countPerUniverse: String(GAME_IMAGES),
    defaults: "true",
    size: "768x432",
    format: "Webp",
    isCircular: "false",
  });
  const iconQuery = new URLSearchParams({ universeIds: universeId, size: "256x256", format: "Webp", isCircular: "false" });
  const [details, votes, rating, art, icons] = await Promise.all([
    robloxJson(`${API.games}?universeIds=${universeId}`),
    robloxJson(`${API.votes}?universeIds=${universeId}`).catch(() => null),
    robloxJson(API.maturity, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ universeId }),
    }).catch(() => null),
    robloxJson(`${API.art}?${artQuery}`).catch(() => null),
    robloxJson(`${API.icons}?${iconQuery}`).catch(() => null),
  ]);

  const game = Array.isArray(details?.data) ? details.data.find((entry) => String(entry?.id) === universeId) : null;
  if (!game || !words(game.name, 150)) throw new ApiError(404, "We couldn't find that experience.");

  const age = rating?.ageRecommendationDetails?.summary?.ageRecommendation;
  if (!age) throw new ApiError(503, "We couldn't check this experience's age rating. Try again in a moment.");
  if (!kidSafe(age.minimumAge, age.contentMaturity)) {
    throw new ApiError(403, "This experience is rated for older players, so DigitBox doesn't show it.");
  }

  const rootPlaceId = String(game.rootPlaceId ?? "");
  const vote = Array.isArray(votes?.data) ? votes.data.find((entry) => String(entry?.id) === universeId) : null;
  const up = count(vote?.upVotes);
  const down = count(vote?.downVotes);
  const images = [];
  for (const image of art?.data?.[0]?.thumbnails ?? []) {
    if (image?.state === "Completed" && ART_URL.test(image.imageUrl ?? "") && !images.includes(image.imageUrl)) images.push(image.imageUrl);
  }
  const icon = icons?.data?.[0];

  return {
    placeId: ID.test(rootPlaceId) ? rootPlaceId : placeId,
    universeId,
    title: words(game.name, 150),
    description: words(game.description, 2000),
    creator: {
      name: words(game.creator?.name, 100),
      verified: game.creator?.hasVerifiedBadge === true,
      group: game.creator?.type === "Group",
    },
    genre: words(game.genre_l1, 60) || (game.genre && game.genre !== "All" ? words(game.genre, 60) : ""),
    subgenre: words(game.genre_l2, 60),
    maturity: words(age.displayName, 40) || "Minimal",
    playing: count(game.playing),
    visits: count(game.visits),
    favorites: count(game.favoritedCount),
    maxPlayers: count(game.maxPlayers),
    price: count(game.price),
    upVotes: up,
    downVotes: down,
    rating: likedPercent(up, down),
    created: isoDate(game.created),
    updated: isoDate(game.updated),
    icon: icon?.state === "Completed" && ART_URL.test(icon.imageUrl ?? "") ? icon.imageUrl : null,
    images,
  };
}

// DigitBox's own numbers: which engine build the player runs, and whether
// it is already saved in this site's R2 cache.
async function loadStatus(env) {
  let engine = null;
  try {
    engine = (await engineVersion(env)).upload;
  } catch {}
  let engineBytes = null;
  if (engine && env.CACHE) {
    try {
      engineBytes = (await env.CACHE.head(`webblox-cache/engine/${engine}/WebClient.wasm`))?.size ?? null;
    } catch {}
  }
  return { engine, cache: Boolean(env.CACHE), engineCached: engineBytes !== null, engineBytes };
}

// ---------------------------------------------------------------------------
// The site: one page shell, a stylesheet and a script
// ---------------------------------------------------------------------------

const ASSET_VERSION = "2026-12-07";

const SITE_HEADERS = {
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://tr.rbxcdn.com; " +
    "connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
};

function handleSite(request, path) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  const asset = {
    "/app.js": [APP_JS, "text/javascript; charset=utf-8"],
    "/app.css": [APP_CSS, "text/css; charset=utf-8"],
    "/favicon.svg": [FAVICON, "image/svg+xml"],
  }[path];
  if (asset) {
    return new Response(request.method === "HEAD" ? null : asset[0], {
      headers: { ...SITE_HEADERS, "content-type": asset[1], "cache-control": "public, max-age=3600" },
    });
  }
  const page = path === "/" || path === "/search" || path === "/saved" || /^\/game\/[1-9]\d{0,19}$/.test(path);
  return new Response(request.method === "HEAD" ? null : SHELL, {
    status: page ? 200 : 404,
    headers: { ...SITE_HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
  });
}

const FAVICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">' +
  '<stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#4cc9f0"/></linearGradient></defs>' +
  '<rect width="64" height="64" rx="14" fill="url(#g)"/><path d="M32 15 L51 26 L32 37 L13 26 Z" fill="#fff"/>' +
  '<path d="M13 26 L32 37 L32 55 L13 44 Z" fill="#fff" opacity=".6"/><path d="M51 26 L32 37 L32 55 L51 44 Z" fill="#fff" opacity=".8"/></svg>';

const SHELL = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Roblox · DigitBox</title>
<meta name="description" content="Find popular Roblox experiences, see their stats, and play them right in DigitBox.">
<meta name="theme-color" content="#060b1a">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/app.css?v=${ASSET_VERSION}">
<script src="/app.js?v=${ASSET_VERSION}" defer></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <a class="brand" href="/"><img src="/favicon.svg" alt="" width="30" height="30"><span>DigitBox <b>Roblox</b></span></a>
  <form class="search" id="search" role="search" action="/search">
    <label class="sr-only" for="q">Search Roblox experiences, or paste a Roblox game link</label>
    <input id="q" name="q" type="search" placeholder="Search games or paste a roblox.com link" maxlength="200" autocomplete="off" spellcheck="false">
    <button type="submit">Search</button>
  </form>
  <nav class="nav" aria-label="Roblox">
    <a href="/" data-page="home">Home</a>
    <a href="/saved" data-page="saved">Saved</a>
    <a href="https://digitbox.dev/" class="out">digitbox.dev</a>
  </nav>
</header>
<main id="main" tabindex="-1"><p class="loading">Loading…</p></main>
<footer class="foot">
  <p id="status">Games, stats and pictures come from Roblox. Playing in DigitBox signs in with your own Roblox account.</p>
  <p>DigitBox is not made by or affiliated with Roblox Corporation.</p>
</footer>
<noscript><p class="message">This page needs JavaScript.</p></noscript>
</body>
</html>`;

const APP_CSS = `
:root{--bg:#060b1a;--elev:#0b1330;--surface:#121d3f;--soft:#1a2852;--text:#e5e9ff;--muted:#a9b6e3;
--line:rgba(138,159,255,.22);--accent:#8b5cf6;--accent2:#4cc9f0;--good:#34d399;--bad:#f87171;--r:14px;color-scheme:dark}
*{box-sizing:border-box}
html{background:var(--bg)}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;color:var(--text);
font:15px/1.5 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
background:radial-gradient(1200px 500px at 10% -10%,rgba(139,92,246,.18),transparent 60%),
radial-gradient(900px 400px at 100% 0,rgba(76,201,240,.12),transparent 60%),var(--bg)}
a{color:inherit}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;z-index:9;background:var(--accent);padding:8px 12px;border-radius:8px}
:focus-visible{outline:2px solid var(--accent2);outline-offset:2px}
.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:16px;padding:12px clamp(14px,3vw,32px);
background:rgba(6,11,26,.86);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none;font-weight:700;white-space:nowrap}
.brand b{background:linear-gradient(120deg,var(--accent),var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.search{flex:1;display:flex;max-width:620px;margin:0 auto;background:var(--surface);border:1px solid var(--line);border-radius:999px;overflow:hidden}
.search input{flex:1;min-width:0;background:none;border:0;color:var(--text);padding:10px 16px;font:inherit}
.search input:focus{outline:none}.search:focus-within{border-color:var(--accent2)}
.search button{border:0;background:var(--accent);color:#fff;font:600 14px/1 inherit;padding:0 18px;cursor:pointer}
.nav{display:flex;gap:4px}
.nav a{padding:8px 12px;border-radius:999px;text-decoration:none;color:var(--muted);font-weight:600;white-space:nowrap}
.nav a:hover{background:var(--soft);color:var(--text)}
.nav a[aria-current=page]{background:var(--soft);color:var(--text)}
main{flex:1;width:100%;max-width:1400px;margin:0 auto;padding:22px clamp(14px,3vw,32px) 40px}
main:focus{outline:none}
.loading,.message{color:var(--muted);text-align:center;padding:48px 16px}
.message h1,.message h2{color:var(--text);margin:0 0 6px;font-size:22px}
.message .actions{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:16px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:11px 20px;border-radius:999px;border:1px solid var(--line);
background:var(--surface);color:var(--text);font:600 15px/1.1 inherit;text-decoration:none;cursor:pointer}
.btn:hover{background:var(--soft)}
.btn.primary{border:0;background:linear-gradient(120deg,var(--accent),#6d5df6 45%,var(--accent2));color:#fff;box-shadow:0 8px 24px rgba(139,92,246,.35)}
.btn.primary:hover{filter:brightness(1.08)}
.btn[aria-pressed=true]{border-color:#f472b6;color:#f9a8d4}
.hero{position:relative;display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:28px;align-items:center;
padding:22px;margin-bottom:30px;border-radius:22px;background:linear-gradient(135deg,rgba(139,92,246,.18),rgba(76,201,240,.08));border:1px solid var(--line)}
.hero .art{border-radius:16px}
.hero small{color:var(--accent2);font-weight:700;text-transform:uppercase;letter-spacing:.08em}
.hero h1{margin:6px 0 8px;font-size:clamp(24px,3.4vw,38px);line-height:1.15}
.hero p{margin:0 0 18px;color:var(--muted)}
.hero .actions{display:flex;gap:10px;flex-wrap:wrap}
.page-title{margin:0 0 16px;font-size:clamp(20px,2.4vw,26px);overflow-wrap:anywhere}
.section{margin:0 0 30px}
.section-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:12px}
.section h2{margin:0;font-size:20px}
.section-head p{margin:0;color:var(--muted);font-size:14px}
.grid{list-style:none;margin:0;padding:0;display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(210px,1fr))}
.grid.row{grid-auto-flow:column;grid-template-columns:none;grid-auto-columns:minmax(210px,232px);overflow-x:auto;
padding-bottom:10px;scroll-snap-type:x proximity;scrollbar-width:thin}
.grid.row .card{scroll-snap-align:start}
.card{position:relative;display:flex;flex-direction:column;background:var(--elev);border:1px solid var(--line);border-radius:var(--r);overflow:hidden;transition:transform .15s,border-color .15s}
.card:hover{transform:translateY(-2px);border-color:rgba(139,92,246,.6)}
.card-link{display:flex;flex-direction:column;text-decoration:none;flex:1}
.card-title{padding:10px 12px 0;font-weight:650;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.card-meta{padding:4px 12px 0;color:var(--muted);font-size:13px}
.card-play{display:flex;margin:10px 12px 12px;border-radius:999px;overflow:hidden;font-weight:700;font-size:14px;line-height:1.2}
.card-play a,.card-play span{padding:8px 10px;text-align:center;text-decoration:none;color:#fff}
.card-play .split-roblox{flex:1;background:linear-gradient(120deg,var(--accent),var(--accent2))}
.card-play .split-local{flex:none;background:var(--soft);border-left:1px solid rgba(255,255,255,.28)}
.card-play a:hover{filter:brightness(1.15)}
.skeleton .card-play{background:var(--surface);min-height:35px}
.btn.local{border-color:rgba(76,201,240,.6);color:#bdeeff}
.btn.local:hover{background:rgba(76,201,240,.14)}
.art{position:relative;display:block;aspect-ratio:16/9;overflow:hidden;background:
linear-gradient(135deg,hsl(var(--hue,260) 70% 45%),hsl(calc(var(--hue,260) + 50) 70% 30%))}
.art img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.skeleton .art{background:var(--surface);animation:pulse 1.2s ease-in-out infinite}
.skeleton .card-title{color:transparent}
@keyframes pulse{50%{opacity:.5}}
.more{display:flex;justify-content:center;margin-top:20px}
.game-hero{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:26px;align-items:start;margin-bottom:26px}
.game-hero .art{border-radius:18px;border:1px solid var(--line)}
.game-head{display:flex;flex-direction:column;gap:14px}
.title-row{display:flex;gap:14px;align-items:center}
.title-row img{width:72px;height:72px;border-radius:16px;border:1px solid var(--line);flex:none}
.game-head h1{margin:0;font-size:clamp(24px,3vw,34px);line-height:1.15;overflow-wrap:anywhere}
.creator{margin:2px 0 0;color:var(--muted)}
.verified{color:var(--accent2);font-weight:700}
.game-head .actions{display:flex;gap:10px;flex-wrap:wrap}
.note{margin:0;color:var(--muted);font-size:13px}
.stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px;margin:0 0 26px;padding:0}
.stat{background:var(--elev);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px}
.stat dt{color:var(--muted);font-size:13px;font-weight:600}
.stat dd{margin:4px 0 0;font-size:22px;font-weight:750;line-height:1.2;overflow-wrap:anywhere}
.stat dd small{display:block;font-size:13px;font-weight:500;color:var(--muted);margin-top:4px}
.bar{height:6px;border-radius:99px;background:rgba(248,113,113,.55);margin-top:8px;overflow:hidden}
.bar span{display:block;height:100%;background:var(--good)}
.gallery{list-style:none;margin:0;padding:0 0 8px;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(260px,340px);gap:12px;overflow-x:auto}
.gallery .art{border-radius:12px}
.about{background:var(--elev);border:1px solid var(--line);border-radius:var(--r);padding:16px 18px;white-space:pre-line;overflow-wrap:anywhere;color:#cdd5f5}
.foot{border-top:1px solid var(--line);padding:16px clamp(14px,3vw,32px);color:var(--muted);font-size:13px;text-align:center}
.foot p{margin:4px 0}
@media (max-width:860px){
.top{flex-wrap:wrap}.search{order:3;flex-basis:100%;max-width:none}.nav{margin-left:auto}
.hero,.game-hero{grid-template-columns:1fr}
}
@media (max-width:480px){.nav .out{display:none}.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.grid.row{grid-auto-columns:minmax(160px,170px)}.card-title{font-size:14px}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

// The browser side. Written as a function so it is checked like any other
// code, then sent as text. It only builds the page with DOM methods and
// textContent: nothing from Roblox is ever parsed as HTML.
function appMain() {
  const main = document.getElementById("main");
  const form = document.getElementById("search");
  const input = document.getElementById("q");
  const status = document.getElementById("status");
  const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
  const whole = new Intl.NumberFormat("en");
  const day = new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric" });
  const ID = /^[1-9]\d{0,19}$/;
  const ART = /^https:\/\/tr\.rbxcdn\.com\/[A-Za-z0-9-]+\/(?:768\/432|256\/256)\/Image\/Webp\/[A-Za-z0-9-]+$/;
  let current = 0;

  function h(tag, props, ...children) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "class") element.className = value;
      else if (key === "onclick") element.addEventListener("click", value);
      else element.setAttribute(key, value === true ? "" : String(value));
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false || child === "") continue;
      element.append(child instanceof Node ? child : String(child));
    }
    return element;
  }

  // Saved and recently played games stay in this browser only.
  function readList(name) {
    try {
      const list = JSON.parse(localStorage.getItem(`digitbox-roblox-${name}`) || "[]");
      return Array.isArray(list) ? list.filter((game) => ID.test(game?.placeId) && typeof game.title === "string") : [];
    } catch {
      return [];
    }
  }
  function writeList(name, list) {
    try {
      localStorage.setItem(`digitbox-roblox-${name}`, JSON.stringify(list.slice(0, 60)));
    } catch {}
  }
  function slim(game) {
    return {
      placeId: game.placeId,
      universeId: game.universeId,
      title: String(game.title).slice(0, 150),
      genre: game.genre || "",
      thumbnail: ART.test(game.thumbnail || "") ? game.thumbnail : null,
    };
  }
  function addTo(name, game) {
    writeList(name, [slim(game), ...readList(name).filter((entry) => entry.placeId !== game.placeId)]);
  }
  const isSaved = (placeId) => readList("saved").some((entry) => entry.placeId === placeId);
  function toggleSaved(game) {
    if (isSaved(game.placeId)) writeList("saved", readList("saved").filter((entry) => entry.placeId !== game.placeId));
    else addTo("saved", game);
    return isSaved(game.placeId);
  }

  const playUrl = (placeId) => `/blox/?placeId=${placeId}`;
  // Roblox's own web player, with the WebGPU renderer.
  const robloxUrl = (placeId) => `https://play.roblox.com/games/start?placeId=${placeId}&renderer=webgpu`;

  // A place ID, or a roblox.com game link, typed into the search box.
  function placeFrom(text) {
    const value = text.trim();
    if (ID.test(value)) return value;
    try {
      const url = new URL(/^(?:www\.)?roblox\.com\//i.test(value) ? `https://${value}` : value);
      if (url.protocol !== "https:" || !/^(?:www\.)?roblox\.com$/i.test(url.hostname)) return null;
      return /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?games\/([1-9]\d{0,19})(?:\/|$)/i.exec(url.pathname)?.[1] ?? null;
    } catch {
      return null;
    }
  }

  function art(game, src, eager) {
    const box = h("span", { class: "art", "aria-hidden": "true" });
    box.style.setProperty("--hue", String(Number(String(game.universeId || game.placeId).slice(-6)) % 360));
    if (ART.test(src || "")) {
      const image = h("img", { src, alt: "", loading: eager ? "eager" : "lazy", decoding: "async", referrerpolicy: "no-referrer" });
      image.addEventListener("error", () => image.remove());
      box.append(image);
    }
    return box;
  }

  // Play in DigitBox (Local): runs the game on this site, in this tab.
  function playLink(game, className, label) {
    return h("a", { class: className, href: playUrl(game.placeId), onclick: () => addTo("recent", game) }, label);
  }

  // Play: Roblox's own web player, in a new tab.
  function robloxLink(game, className, label) {
    return h("a", { class: className, href: robloxUrl(game.placeId), target: "_blank", rel: "noopener noreferrer", onclick: () => addTo("recent", game) }, label);
  }

  function card(game) {
    const meta = [
      Number.isSafeInteger(game.playing) ? `${compact.format(game.playing)} playing` : "",
      Number.isSafeInteger(game.rating) ? `${game.rating}% liked` : "",
      !Number.isSafeInteger(game.playing) ? game.genre : "",
    ].filter(Boolean).join(" · ");
    const roblox = robloxLink(game, "split-roblox", "▶ Play");
    roblox.setAttribute("aria-label", `Play ${game.title} on Roblox`);
    roblox.setAttribute("title", "Play on Roblox (opens a new tab)");
    const local = playLink(game, "split-local", "Local");
    local.setAttribute("aria-label", `Play ${game.title} in DigitBox (Local)`);
    local.setAttribute("title", "Play in DigitBox (Local)");
    const play = h("div", { class: "card-play" }, roblox, local);
    return h(
      "li",
      { class: "card" },
      h("a", { class: "card-link", href: `/game/${game.placeId}` }, art(game, game.thumbnail), h("span", { class: "card-title" }, game.title), meta && h("span", { class: "card-meta" }, meta)),
      play
    );
  }

  const grid = (games, row) => h("ul", { class: row ? "grid row" : "grid" }, games.map(card));

  function section(title, note, body) {
    return h("section", { class: "section" }, h("div", { class: "section-head" }, h("h2", null, title), note && h("p", null, note)), body);
  }

  function skeleton(count) {
    return h(
      "ul",
      { class: "grid", "aria-hidden": "true" },
      Array.from({ length: count }, () => h("li", { class: "card skeleton" }, h("span", { class: "art" }), h("span", { class: "card-title" }, "Loading"), h("span", { class: "card-play" })))
    );
  }

  function message(title, text, ...actions) {
    return h("div", { class: "message", role: "status" }, h("h1", null, title), text && h("p", null, text), actions.length > 0 && h("div", { class: "actions" }, actions));
  }

  const retry = () => h("button", { class: "btn", type: "button", onclick: () => render() }, "Try again");

  async function getJson(path) {
    const response = await fetch(path, { headers: { accept: "application/json" } });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || "Something went wrong. Try again in a moment.");
    return data;
  }

  function show(...nodes) {
    main.replaceChildren(...nodes.filter(Boolean));
  }

  // --- Home --------------------------------------------------------------
  async function home(run) {
    document.title = "Roblox · DigitBox";
    const recent = readList("recent").slice(0, 12);
    const recentRow = recent.length ? section("Jump back in", "Played in this browser", grid(recent, true)) : null;
    show(recentRow, skeleton(8));
    let data;
    try {
      data = await getJson("/api/home");
    } catch (error) {
      if (run === current) show(recentRow, message("Couldn't load games", error.message, retry()));
      return;
    }
    if (run !== current) return;
    const featured = data.rows[0].games[0];
    const hero = h(
      "section",
      { class: "hero" },
      h("div", null,
        h("small", null, "Most played right now"),
        h("h1", null, featured.title),
        h("p", null, [Number.isSafeInteger(featured.playing) ? `${whole.format(featured.playing)} people playing` : "", featured.genre].filter(Boolean).join(" · ")),
        h("div", { class: "actions" },
          robloxLink(featured, "btn primary", "▶ Play"),
          playLink(featured, "btn local", "Play in DigitBox (Local)"),
          h("a", { class: "btn", href: `/game/${featured.placeId}` }, "Stats & details")
        )
      ),
      h("a", { href: `/game/${featured.placeId}`, "aria-label": `${featured.title} details` }, art(featured, featured.thumbnail, true))
    );
    show(hero, recentRow, ...data.rows.map((row) => section(row.title, `${row.games.length} experiences`, grid(row.games, true))));
  }

  // --- Search ------------------------------------------------------------
  async function search(run, query) {
    input.value = query;
    if (!query.trim()) return show(message("Search Roblox", "Type a game name, or paste a roblox.com game link."));
    document.title = `${query} · Roblox · DigitBox`;
    const heading = h("h1", { class: "page-title" }, `Results for “${query}”`);
    show(heading, skeleton(12));
    const list = h("ul", { class: "grid" });
    let shown = 0;
    const more = h("div", { class: "more" });
    async function load(page) {
      const data = await getJson(`/api/search?${new URLSearchParams(page ? { q: query, page } : { q: query })}`);
      if (run !== current) return;
      shown += data.games.length;
      list.append(...data.games.map(card));
      more.replaceChildren();
      if (data.next) {
        const button = h("button", { class: "btn", type: "button" }, "Show more");
        button.addEventListener("click", async () => {
          button.disabled = true;
          button.textContent = "Loading…";
          try {
            await load(data.next);
          } catch {
            button.disabled = false;
            button.textContent = "Try again";
          }
        });
        more.append(button);
      }
      if (!shown) show(message(`No games found for “${query}”`, "Try a different word. Only experiences rated for all ages are shown."));
    }
    try {
      await load(null);
      if (run === current && shown) show(heading, list, more);
    } catch (error) {
      if (run === current) show(message("Search didn't work", error.message, retry()));
    }
  }

  // --- One game ----------------------------------------------------------
  function stat(label, value, extra, title) {
    return h("div", { class: "stat" }, h("dt", null, label), h("dd", title ? { title } : null, value, extra));
  }

  async function game(run, placeId) {
    show(h("p", { class: "loading" }, "Loading experience…"));
    let data;
    try {
      data = await getJson(`/api/game/${placeId}`);
    } catch (error) {
      if (run === current) show(message("Can't show this experience", error.message, h("a", { class: "btn", href: "/" }, "Back to games")));
      return;
    }
    if (run !== current) return;
    if (data.placeId !== placeId) history.replaceState(null, "", `/game/${data.placeId}`);
    document.title = `${data.title} · Roblox · DigitBox`;

    const saveButton = h("button", { class: "btn", type: "button", "aria-pressed": String(isSaved(data.placeId)) });
    const label = () => (saveButton.textContent = isSaved(data.placeId) ? "♥ Saved" : "♡ Save");
    label();
    saveButton.addEventListener("click", () => {
      saveButton.setAttribute("aria-pressed", String(toggleSaved({ ...data, thumbnail: data.images[0] })));
      label();
    });

    const big = (value) => (Number.isSafeInteger(value) ? compact.format(value) : "—");
    const exact = (value) => (Number.isSafeInteger(value) ? whole.format(value) : undefined);
    let ratingStat = stat("Rating", "—");
    if (Number.isSafeInteger(data.rating)) {
      const bar = h("span");
      bar.style.width = `${data.rating}%`;
      ratingStat = stat("Rating", `${data.rating}% liked`, [h("small", null, `👍 ${big(data.upVotes)} · 👎 ${big(data.downVotes)}`), h("div", { class: "bar", "aria-hidden": "true" }, bar)]);
    }
    const stats = h(
      "dl",
      { class: "stats" },
      stat("Playing now", big(data.playing), null, exact(data.playing)),
      stat("Visits", big(data.visits), null, exact(data.visits)),
      stat("Favorites", big(data.favorites), null, exact(data.favorites)),
      ratingStat,
      stat("Server size", Number.isSafeInteger(data.maxPlayers) ? `${data.maxPlayers} players` : "—"),
      stat("Genre", data.genre || "—", data.subgenre && h("small", null, data.subgenre)),
      stat("Maturity", data.maturity),
      stat("Created", data.created ? day.format(new Date(data.created)) : "—"),
      stat("Updated", data.updated ? day.format(new Date(data.updated)) : "—"),
      data.price > 0 && stat("Paid access", `R$ ${whole.format(data.price)}`)
    );

    show(
      h("article", null,
        h("div", { class: "game-hero" },
          art(data, data.images[0], true),
          h("div", { class: "game-head" },
            h("div", { class: "title-row" },
              ART.test(data.icon || "") && h("img", { src: data.icon, alt: "", width: "72", height: "72", referrerpolicy: "no-referrer" }),
              h("div", null,
                h("h1", null, data.title),
                data.creator.name && h("p", { class: "creator" }, "by ", data.creator.name, data.creator.verified && h("span", { class: "verified", title: "Verified creator" }, " ✓"))
              )
            ),
            h("div", { class: "actions" },
              robloxLink({ ...data, thumbnail: data.images[0] }, "btn primary", "▶ Play"),
              playLink({ ...data, thumbnail: data.images[0] }, "btn local", "Play in DigitBox (Local)"),
              saveButton
            ),
            h("p", { class: "note" }, "▶ Play opens Roblox's web player in a new tab. Play in DigitBox (Local) runs the game right here; you sign in with your own Roblox account.")
          )
        ),
        section("Stats", "Live from Roblox, refreshed every few minutes", stats),
        data.images.length > 1 && section("Pictures", null, h("ul", { class: "gallery" }, data.images.slice(1).map((src) => h("li", null, art(data, src))))),
        data.description && section("About", null, h("div", { class: "about" }, data.description))
      )
    );
  }

  // --- Saved -------------------------------------------------------------
  function saved() {
    document.title = "Saved · Roblox · DigitBox";
    const list = readList("saved");
    const recent = readList("recent");
    show(
      list.length ? section("Saved", `${list.length} saved in this browser`, grid(list)) : message("Nothing saved yet", "Open a game and choose ♡ Save to keep it here.", h("a", { class: "btn", href: "/" }, "Find games")),
      recent.length > 0 && section("Recently played", null, grid(recent.slice(0, 24)))
    );
  }

  // --- Navigation --------------------------------------------------------
  function render() {
    const run = ++current;
    const url = new URL(location.href);
    const path = url.pathname;
    for (const link of document.querySelectorAll(".nav a[data-page]")) {
      const active = (link.dataset.page === "home" && path === "/") || (link.dataset.page === "saved" && path === "/saved");
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (path !== "/search") input.value = "";
    const gameId = /^\/game\/([1-9]\d{0,19})$/.exec(path)?.[1];
    if (path === "/") return home(run);
    if (path === "/search") {
      const query = (url.searchParams.get("q") || "").slice(0, 200);
      const place = placeFrom(query);
      if (place) return go(`/game/${place}`, true);
      return search(run, query);
    }
    if (path === "/saved") return saved();
    if (gameId) return game(run, gameId);
    document.title = "Not found · Roblox · DigitBox";
    show(message("Page not found", null, h("a", { class: "btn", href: "/" }, "Back to games")));
  }

  function go(href, replace) {
    if (replace) history.replaceState(null, "", href);
    else history.pushState(null, "", href);
    render();
    window.scrollTo(0, 0);
    if (!replace) main.focus({ preventScroll: true });
  }

  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[href]");
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (link.target || link.hasAttribute("download")) return;
    const url = new URL(link.href);
    // The player (/blox/) needs a full page load for its isolation headers.
    if (url.origin !== location.origin || url.pathname.startsWith("/blox/") || url.pathname.startsWith("/api/")) return;
    event.preventDefault();
    go(url.pathname + url.search);
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return input.focus();
    const place = placeFrom(value);
    go(place ? `/game/${place}` : `/search?${new URLSearchParams({ q: value })}`);
  });

  window.addEventListener("popstate", render);

  // DigitBox's own player stats in the footer.
  getJson("/api/status")
    .then((info) => {
      if (!info.engine) return;
      const size = info.engineBytes ? ` (${Math.round(info.engineBytes / 1048576)} MB)` : "";
      const where = info.engineCached ? `saved in DigitBox's cache${size}, so it loads fast` : info.cache ? "is saved to DigitBox's cache the first time someone plays" : "downloads from Roblox";
      status.textContent = `Player engine ${info.engine} ${where}. Games, stats and pictures come from Roblox.`;
    })
    .catch(() => {});

  render();
}

// Wrangler's bundler may wrap functions in __name(); the browser needs it too.
const APP_JS = `var __name = (fn) => fn;\n(${appMain.toString()})();\n`;
