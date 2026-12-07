// Roblox game pictures, served from DigitBox's own address.
//
// /api/roblox/image/<hash>/768/432/Image/Webp/<filter>  ->  the same path on
// https://tr.rbxcdn.com. Visitors on networks that only allow DigitBox still
// see the artwork, and Roblox's image server never sees their browser.
// Only that one host and only Roblox's game-picture paths are reachable, so
// this is not a general proxy.

import { ART_PATH } from "../../../../lib/robloxLinks.js";

export const config = { runtime: "edge" };

const PREFIX = "/api/roblox/image/";
const MAX_BYTES = 2 * 1024 * 1024;
const CACHE_PREFIX = "https://digitbox.dev/__cache/roblox-image/";
// Roblox picture URLs never change content (a new picture gets a new hash).
const CACHE_CONTROL = "public, max-age=604800, immutable";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } });

function imageResponse(body, type) {
  return new Response(body, {
    headers: {
      "Content-Type": type,
      "Cache-Control": CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      // The player page at /blox/ is cross-origin isolated; same-origin is enough here.
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}

const cacheStore = () => {
  try {
    return globalThis.caches?.default ?? null;
  } catch {
    return null;
  }
};

export default async function handler(request) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
  }
  // Only the path counts. (Next adds the route's own ?path= parameters, and
  // no query string is ever passed on to Roblox.)
  const { pathname } = new URL(request.url);
  const path = pathname.startsWith(PREFIX) ? pathname.slice(PREFIX.length) : "";
  if (!ART_PATH.test(path)) return notFound();

  const cache = cacheStore();
  const key = CACHE_PREFIX + path;
  const hit = cache ? await cache.match(key).catch(() => null) : null;
  if (hit) return imageResponse(request.method === "HEAD" ? null : hit.body, hit.headers.get("Content-Type"));

  let upstream;
  try {
    upstream = await fetch(`https://tr.rbxcdn.com/${path}`, {
      credentials: "omit",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return new Response("Picture unavailable", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  const type = (upstream.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (upstream.status !== 200 || !/^image\/(?:webp|png|jpeg)$/.test(type)) {
    await upstream.body?.cancel().catch(() => {});
    return notFound();
  }
  const declared = Number(upstream.headers.get("Content-Length"));
  if (declared > MAX_BYTES) {
    await upstream.body?.cancel().catch(() => {});
    return notFound();
  }
  const bytes = await upstream.arrayBuffer();
  if (bytes.byteLength > MAX_BYTES) return notFound();

  if (cache) await cache.put(key, imageResponse(bytes, type)).catch(() => {});
  return imageResponse(request.method === "HEAD" ? null : bytes, type);
}
