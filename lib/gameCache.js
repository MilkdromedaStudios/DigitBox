// digitbox/lib/gameCache.js
//
// Keeps unpacked archive games on this device (Cache Storage) so replaying a
// game does not download its ZIP from the external host again. Only the page
// script uses this cache; the service worker still never caches game files.
//
// Limits: entries expire after 30 days, the whole cache stays under
// MAX_TOTAL_BYTES (least recently played games are evicted first), and games
// that leave the catalogue are purged the next time an archive game opens.

const CACHE_NAME = "digitbox-games-v1";
const INDEX_KEY = "digitbox-game-cache-index";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_TOTAL_BYTES = 600 * 1024 * 1024;
const MAX_ENTRIES = 40;

const supported = () => typeof window !== "undefined" && "caches" in window && window.isSecureContext;
const keyFor = (slug) => "/__digitbox-game-cache/" + encodeURIComponent(slug);

function readIndex() {
  try {
    const value = JSON.parse(localStorage.getItem(INDEX_KEY) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
function writeIndex(index) {
  try { localStorage.setItem(INDEX_KEY, JSON.stringify(index)); } catch {}
}

async function dropEntries(cache, index, slugs) {
  for (const slug of slugs) {
    delete index[slug];
    await cache.delete(keyFor(slug)).catch(() => {});
  }
}

/** Returns the cached HTML for this game, or null. Never throws. */
export async function getCachedGame(game) {
  if (!supported()) return null;
  try {
    const index = readIndex();
    const entry = index[game.slug];
    const cache = await caches.open(CACHE_NAME);
    // A changed source URL or file name means the catalogue entry changed.
    if (!entry || entry.url !== game.url || entry.filename !== game.filename || Date.now() - entry.savedAt > MAX_AGE_MS) {
      if (entry) { await dropEntries(cache, index, [game.slug]); writeIndex(index); }
      return null;
    }
    const response = await cache.match(keyFor(game.slug));
    if (!response) { delete index[game.slug]; writeIndex(index); return null; }
    const html = await response.text();
    index[game.slug] = { ...entry, usedAt: Date.now() };
    writeIndex(index);
    return html;
  } catch {
    return null;
  }
}

/** Stores unpacked game HTML, evicting older games to stay in budget. Never throws. */
export async function putCachedGame(game, html) {
  if (!supported() || typeof html !== "string" || !html) return;
  try {
    const size = new Blob([html]).size;
    if (size > MAX_TOTAL_BYTES / 2) return;
    if (navigator.storage?.estimate) {
      const { quota = 0, usage = 0 } = await navigator.storage.estimate();
      if (quota && quota - usage < size * 1.5) return;
    }
    const cache = await caches.open(CACHE_NAME);
    const index = readIndex();
    delete index[game.slug];
    // Evict least recently played games until the new one fits.
    const byAge = Object.entries(index).sort((a, b) => (a[1].usedAt || 0) - (b[1].usedAt || 0));
    let total = byAge.reduce((sum, [, entry]) => sum + (entry.size || 0), 0);
    const evict = [];
    while (byAge.length && (total + size > MAX_TOTAL_BYTES || byAge.length >= MAX_ENTRIES)) {
      const [slug, entry] = byAge.shift();
      total -= entry.size || 0;
      evict.push(slug);
    }
    await dropEntries(cache, index, evict);
    await cache.put(keyFor(game.slug), new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
    const now = Date.now();
    index[game.slug] = { url: game.url, filename: game.filename, title: game.title, size, savedAt: now, usedAt: now };
    writeIndex(index);
  } catch {}
}

/** Removes cached games whose slug is no longer in the catalogue. */
export async function purgeRemovedGames(validSlugs) {
  if (!supported()) return;
  try {
    const index = readIndex();
    const stale = Object.keys(index).filter((slug) => !validSlugs.has(slug));
    if (!stale.length) return;
    await dropEntries(await caches.open(CACHE_NAME), index, stale);
    writeIndex(index);
  } catch {}
}

/** Lists cached games for the Save Vault, most recently played first. */
export function listCachedGames() {
  if (!supported()) return [];
  return Object.entries(readIndex())
    .map(([slug, entry]) => ({ slug, title: entry.title || slug, size: entry.size || 0, savedAt: entry.savedAt, usedAt: entry.usedAt }))
    .sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0));
}

export async function removeCachedGame(slug) {
  if (!supported()) return;
  const index = readIndex();
  await dropEntries(await caches.open(CACHE_NAME), index, [slug]);
  writeIndex(index);
}

export async function clearGameCache() {
  if (!supported()) return;
  await caches.delete(CACHE_NAME);
  try { localStorage.removeItem(INDEX_KEY); } catch {}
}

export const gameCacheSupported = supported;

// Roblox game files kept by the player's service worker (/blox/sw.js, patched
// in cloudflare/webblox-worker/worker.js). Same origin, so this page can read
// the running total and clear them.
const ROBLOX_CACHE = "digitbox-roblox-cdn-v1";
const robloxMetaUrl = () => new URL("/blox/__digitbox-cdn-cache-meta", window.location.origin).href;

/** Bytes of Roblox game files kept on this device (0 when none). */
export async function robloxCacheBytes() {
  if (!supported() || !(await caches.has(ROBLOX_CACHE))) return 0;
  try {
    const hit = await (await caches.open(ROBLOX_CACHE)).match(robloxMetaUrl());
    const meta = hit ? await hit.json() : null;
    return Number(meta?.bytes) || 0;
  } catch {
    return 0;
  }
}

export async function clearRobloxCache() {
  if (supported()) await caches.delete(ROBLOX_CACHE);
}
