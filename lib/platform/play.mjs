// Public side of Studio games: /api/play/* and /api/media/*
//
//   GET  /api/play/games                  published games (pagination, sort, search)
//   GET  /api/play/games/:slug            one game's page data
//   POST /api/play/games/:slug/play       count a play (analytics)
//   GET|PUT|DELETE /api/play/games/:slug/saves/:key   cloud save (bridge)
//   GET  /api/play/run/:buildId/<path>    a LIVE build's files
//   GET  /api/play/preview/:token/<path>  a draft, with a preview/test token
//   GET  /api/media/:id                   an uploaded image
//
// Untrusted code isolation: every file under /run and /preview is served
// with `Content-Security-Policy: sandbox ...` (no allow-same-origin), so even
// when opened directly it runs in an opaque origin with no access to
// DigitBox's storage, cookies or sign-in token. The player frame adds the
// same sandbox attribute, and STUDIO_RUN_ORIGIN can move all of it to a
// separate hostname as a further layer.

import { authorCards, cleanText, clientIp, dayKey, fail, intParam, json, loadViewer, now, rateLimit, readJson, requireDb, requireViewer, router, safeJson, cleanEnum } from "./core.mjs";
import { getBlob, IMAGE_TYPES, sha256Hex } from "./storage.mjs";
import { gameView, promoteScheduled, runOrigin } from "./studio.mjs";

const SANDBOX =
  "sandbox allow-scripts allow-pointer-lock allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads";

export function runHeaders(contentType, cache) {
  return {
    "Content-Type": contentType,
    "Content-Security-Policy": SANDBOX + "; frame-ancestors 'self' https://digitbox.dev https://www.digitbox.dev https://*.digitbox.pages.dev https://digitbox.pages.dev",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "cross-origin",
    // Resources are fetched by an opaque ("null") origin document.
    "Access-Control-Allow-Origin": "*",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()",
    "Cache-Control": cache,
  };
}

function filePath(url, marker) {
  const index = url.pathname.indexOf(marker);
  let rest = url.pathname.slice(index + marker.length);
  try { rest = decodeURIComponent(rest); } catch { fail(400, "Invalid path.", "bad_path"); }
  const slash = rest.indexOf("/");
  if (slash < 0) return { id: rest, path: "" };
  return { id: rest.slice(0, slash), path: rest.slice(slash + 1) };
}

async function serveFromManifest(env, ownerId, manifest, path, entry, cache) {
  const target = path || entry;
  const item = manifest[target];
  if (!item) return new Response("Not found", { status: 404, headers: runHeaders("text/plain; charset=utf-8", "no-store") });
  const blob = await getBlob(env, ownerId, item.hash);
  if (!blob) return new Response("This file is missing from storage.", { status: 410, headers: runHeaders("text/plain; charset=utf-8", "no-store") });
  return new Response(blob.bytes, { headers: { ...runHeaders(item.type || blob.contentType, cache), ETag: '"' + item.hash + '"' } });
}

// Live build files are immutable (content hash in the manifest), so they
// cache for a long time at the edge and in the browser.
export async function serveRun(request, env) {
  try {
    const db = await requireDb(env);
    const url = new URL(request.url);
    const { id, path } = filePath(url, "/api/play/run/");
    if (!/^b_[a-z0-9]{8,30}$/i.test(id)) fail(404, "Not found.", "not_found");
    const build = await db
      .prepare("SELECT b.*, g.status, g.live_build_id FROM studio_builds b JOIN studio_games g ON g.id = b.game_id WHERE b.id = ?1")
      .bind(id)
      .first();
    if (!build || build.live_build_id !== build.id || !["published", "unlisted"].includes(build.status)) {
      return new Response("This game build isn't live.", { status: 404, headers: runHeaders("text/plain; charset=utf-8", "no-store") });
    }
    return serveFromManifest(env, build.owner_id, safeJson(build.manifest, {}), path, build.entry, "public, max-age=300, s-maxage=86400");
  } catch (error) {
    return new Response(error?.message || "Error", { status: error?.status || 500, headers: runHeaders("text/plain; charset=utf-8", "no-store") });
  }
}

export async function servePreview(request, env) {
  try {
    const db = await requireDb(env);
    const url = new URL(request.url);
    const { id: token, path } = filePath(url, "/api/play/preview/");
    if (!/^[a-f0-9]{48}$/.test(token)) fail(404, "Not found.", "not_found");
    const row = await db
      .prepare("SELECT t.project_id, t.owner_id, p.entry FROM studio_preview_tokens t JOIN studio_projects p ON p.id = t.project_id WHERE t.token_hash = ?1 AND t.expires_at > ?2 AND p.deleted_at IS NULL")
      .bind(await sha256Hex(token), now())
      .first();
    if (!row) return new Response("This preview link has expired. Open a new preview from Studio.", { status: 410, headers: runHeaders("text/plain; charset=utf-8", "no-store") });
    const target = path || row.entry;
    const file = await db.prepare("SELECT blob_hash, size, content_type FROM studio_files WHERE project_id = ?1 AND path = ?2").bind(row.project_id, target).first();
    const manifest = file ? { [target]: { hash: file.blob_hash, size: file.size, type: file.content_type } } : {};
    return serveFromManifest(env, row.owner_id, manifest, target, row.entry, "no-store");
  } catch (error) {
    return new Response(error?.message || "Error", { status: error?.status || 500, headers: runHeaders("text/plain; charset=utf-8", "no-store") });
  }
}

export async function serveMedia(request, env) {
  try {
    const db = await requireDb(env);
    const id = new URL(request.url).pathname.split("/").pop();
    if (!/^m_[a-z0-9]{10,30}$/i.test(id)) fail(404, "Not found.", "not_found");
    const media = await db.prepare("SELECT * FROM media_items WHERE id = ?1").bind(id).first();
    if (!media || !IMAGE_TYPES.has(media.content_type)) fail(404, "Not found.", "not_found");
    const blob = await getBlob(env, media.owner_id, media.blob_hash);
    if (!blob) fail(404, "Not found.", "not_found");
    return new Response(blob.bytes, {
      headers: {
        "Content-Type": media.content_type,
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch (error) {
    return new Response("Not found", { status: error?.status || 404 });
  }
}

// ---------------------------------------------------------------- listing

async function listGames({ request, env, query }) {
  const db = await requireDb(env);
  const sort = cleanEnum(query.get("sort"), ["new", "popular"], "new");
  const page = intParam(query.get("page"), { min: 0, max: 200, fallback: 0 });
  const q = cleanText(query.get("q") || "", { max: 60, field: "search" });
  const featured = query.get("featured") === "1";
  // Promote any scheduled releases that are due (bounded work per request).
  const due = await db.prepare("SELECT * FROM studio_games WHERE pending_build_id IS NOT NULL AND scheduled_at <= ?1 LIMIT 10").bind(now()).all();
  for (const game of due.results || []) await promoteScheduled(db, game);

  const where = ["status = 'published'", "live_build_id IS NOT NULL"];
  const args = [];
  if (featured) where.push("featured = 1");
  if (q) { args.push("%" + q.replace(/[%_]/g, "") + "%"); where.push("(title LIKE ?1 OR description LIKE ?1)"); }
  const order = sort === "popular" ? "play_count DESC, published_at DESC" : "published_at DESC";
  const { results } = await db.prepare(`SELECT * FROM studio_games WHERE ${where.join(" AND ")} ORDER BY featured DESC, ${order} LIMIT 25 OFFSET ${page * 24}`).bind(...args).all();
  const rows = (results || []).slice(0, 24);
  const cards = await authorCards(db, rows.map((g) => g.owner_id));
  return {
    games: rows.map((g) => ({ ...gameView(g), creator: cards[g.owner_id] })),
    nextPage: (results || []).length > 24 ? page + 1 : null,
  };
}

async function loadGame(db, slug) {
  if (!/^[a-z0-9-]{3,48}$/.test(slug)) fail(404, "That game wasn't found.", "not_found");
  const game = await promoteScheduled(db, await db.prepare("SELECT * FROM studio_games WHERE slug = ?1").bind(slug).first());
  if (!game || !["published", "unlisted"].includes(game.status) || !game.live_build_id) fail(404, "That game wasn't found or isn't released yet.", "not_found");
  return game;
}

async function getGame({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await loadViewer(request, env);
  const game = await loadGame(db, params.slug);
  const build = await db.prepare("SELECT entry, notes, created_at FROM studio_builds WHERE id = ?1").bind(game.live_build_id).first();
  const cards = await authorCards(db, [game.owner_id]);
  const theme = safeJson(game.theme, {});
  return {
    game: {
      ...gameView(game),
      theme,
      coverUrl: theme.coverMediaId ? "/api/media/" + theme.coverMediaId : null,
      creator: cards[game.owner_id],
      updatedAt: Number(build?.created_at || game.updated_at),
      releaseNotes: build?.notes || "",
      runUrl: runOrigin(env) + "/api/play/run/" + game.live_build_id + "/" + encodeURI(build?.entry || "index.html"),
      isOwner: viewer?.id === game.owner_id,
    },
    viewer: viewer ? { signedIn: true } : { signedIn: false },
  };
}

// Analytics: one play per page load. Unique players are counted with a
// daily-rotated hash (account id, or network address + browser when signed
// out); the raw address is never stored.
async function trackPlay({ request, env, params }) {
  const db = await requireDb(env);
  const game = await loadGame(db, params.slug);
  const viewer = await loadViewer(request, env);
  const ip = clientIp(request);
  await rateLimit(db, "play:" + ip + ":" + game.id, 30, 60 * 60 * 1000, "Too many plays counted from this network.");
  const day = dayKey();
  const who = viewer ? "u:" + viewer.id : "a:" + ip + ":" + (request.headers.get("User-Agent") || "").slice(0, 200) + ":" + day;
  const playerHash = (await sha256Hex("player:" + game.id + ":" + who)).slice(0, 32);
  const seenToday = await db.prepare("SELECT 1 AS yes FROM game_player_days WHERE game_id = ?1 AND player_hash = ?2 AND day = ?3").bind(game.id, playerHash, day).first();
  let returning = 0;
  if (!seenToday) {
    const before = viewer ? await db.prepare("SELECT 1 AS yes FROM game_player_days WHERE game_id = ?1 AND player_hash = ?2 LIMIT 1").bind(game.id, playerHash).first() : null;
    returning = before ? 1 : 0;
    await db.prepare("INSERT OR IGNORE INTO game_player_days (game_id, player_hash, day) VALUES (?1, ?2, ?3)").bind(game.id, playerHash, day).run();
  }
  await db.batch([
    db
      .prepare(
        "INSERT INTO game_play_daily (game_id, day, plays, players, returning_players) VALUES (?1, ?2, 1, ?3, ?4) " +
          "ON CONFLICT(game_id, day) DO UPDATE SET plays = plays + 1, players = players + ?3, returning_players = returning_players + ?4"
      )
      .bind(game.id, day, seenToday ? 0 : 1, returning),
    db.prepare("UPDATE studio_games SET play_count = play_count + 1 WHERE id = ?1").bind(game.id),
  ]);
  // Anonymous player-day hashes only matter for daily uniqueness; keep 120 days.
  if (Math.random() < 0.01) await db.prepare("DELETE FROM game_player_days WHERE day < ?1").bind(dayKey(now() - 120 * 86400000)).run();
  return { ok: true };
}

// ---------------------------------------------------------------- saves

function cleanKey(value) {
  const key = String(value || "");
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(key)) fail(400, "Save keys are 1-40 letters, numbers, _ or -.", "invalid_key");
  return key;
}

async function getSave({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const game = await loadGame(db, params.slug);
  const row = await db.prepare("SELECT value FROM game_cloud_saves WHERE game_id = ?1 AND user_id = ?2 AND key = ?3").bind(game.id, viewer.id, cleanKey(params.key)).first();
  return { value: row ? row.value : null };
}

async function putSave({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const game = await loadGame(db, params.slug);
  const key = cleanKey(params.key);
  const body = await readJson(request, 80 * 1024);
  if (typeof body.value !== "string" || body.value.length > 65536) fail(400, "Save values are strings up to 64 KB.", "invalid_value");
  await rateLimit(db, "save:" + viewer.id + ":" + game.id, 240, 10 * 60 * 1000, "This game is saving too often.");
  const existing = await db.prepare("SELECT 1 AS yes FROM game_cloud_saves WHERE game_id = ?1 AND user_id = ?2 AND key = ?3").bind(game.id, viewer.id, key).first();
  if (!existing) {
    const count = await db.prepare("SELECT COUNT(*) AS n FROM game_cloud_saves WHERE game_id = ?1 AND user_id = ?2").bind(game.id, viewer.id).first();
    if (Number(count?.n || 0) >= 20) fail(403, "A game can keep 20 save keys per player.", "too_many_keys");
  }
  await db
    .prepare("INSERT INTO game_cloud_saves (game_id, user_id, key, value, updated_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(game_id, user_id, key) DO UPDATE SET value = ?4, updated_at = ?5")
    .bind(game.id, viewer.id, key, body.value, now())
    .run();
  return { ok: true };
}

async function deleteSave({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const game = await loadGame(db, params.slug);
  await db.prepare("DELETE FROM game_cloud_saves WHERE game_id = ?1 AND user_id = ?2 AND key = ?3").bind(game.id, viewer.id, cleanKey(params.key)).run();
  return { ok: true };
}

const api = router("/api/play", [
  ["GET", "/games", listGames],
  ["GET", "/games/:slug", getGame],
  ["POST", "/games/:slug/play", trackPlay],
  ["GET", "/games/:slug/saves/:key", getSave],
  ["PUT", "/games/:slug/saves/:key", putSave],
  ["DELETE", "/games/:slug/saves/:key", deleteSave],
]);

export async function handlePlay(request, env) {
  const { pathname } = new URL(request.url);
  if (request.method === "GET" || request.method === "HEAD") {
    if (pathname.startsWith("/api/play/run/")) return serveRun(request, env);
    if (pathname.startsWith("/api/play/preview/")) return servePreview(request, env);
  }
  return api(request, env);
}

export { json };
