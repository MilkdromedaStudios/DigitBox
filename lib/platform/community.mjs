// DigitBox Community API: /api/community/*
//
// Safety model (enforced here, not in the UI):
//   * Reading is public. Posting, commenting, liking, following and
//     reporting need a signed-in account.
//   * Before posting, members confirm a birth year once. Only the derived age
//     group is stored (never the year). Under-13 accounts are read-only, so
//     DigitBox collects no public content from children; 13-17 accounts can't
//     post email addresses or phone numbers and their profiles stay private.
//   * There are no private messages. Everything social is public and
//     reportable; admins act on reports from /admin/platform.
//   * Text is plain text (rendered without HTML), length-limited, filtered
//     against a blocked-terms list and rate limited per account.

import {
  assertAllowedText,
  assertNotSuspended,
  audit,
  authorCards,
  cleanEnum,
  cleanId,
  cleanText,
  containsContactInfo,
  fail,
  getMemberProfile,
  intParam,
  json,
  loadViewer,
  newId,
  now,
  rateLimit,
  readJson,
  requireDb,
  requireFlag,
  requireViewer,
  router,
  safeJson,
  upsertMemberProfile,
} from "./core.mjs";
import { decodeBase64, IMAGE_TYPES, putBlob, contentTypeFor } from "./storage.mjs";

const PAGE = 20;

export function ageGroupFromBirthYear(year, current = new Date().getUTCFullYear()) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < current - 120 || y > current) fail(400, "Enter a valid birth year.", "invalid_birth_year");
  // Without a birthday the true age may be one less, so round down: someone
  // born 13 years ago could still be 12, someone born 18 years ago 17.
  const age = current - y;
  if (age <= 13) return "under13";
  if (age <= 18) return "teen";
  return "adult";
}

// Gate for anything that publishes text other people can read.
export function assertCanPost(viewer) {
  assertNotSuspended(viewer);
  const group = viewer.profile?.age_group || "unknown";
  if (group === "unknown") fail(428, "Confirm your age once before posting in the community.", "age_required");
  if (group === "under13") fail(403, "Community posting isn't available for accounts under 13. You can still read, play and use Studio.", "age_restricted");
}

function assertTextForViewer(viewer, ...texts) {
  if (viewer.profile?.age_group !== "adult" && texts.some((t) => containsContactInfo(t))) {
    fail(400, "For your safety, don't share email addresses or phone numbers in public posts.", "contact_info");
  }
}

function publicPost(row, cards, extra = {}) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    gameId: row.game_id || null,
    game: row.game_slug ? { slug: row.game_slug, title: row.game_title } : null,
    mediaUrl: row.media_id ? "/api/media/" + row.media_id : null,
    pinned: Number(row.pinned) === 1,
    likeCount: Number(row.like_count || 0),
    commentCount: Number(row.comment_count || 0),
    createdAt: Number(row.created_at),
    author: cards[row.author_id] || { id: row.author_id, name: "DigitBox member", vip: false },
    status: row.status,
    ...extra,
  };
}

const POST_SELECT =
  "SELECT p.*, g.slug AS game_slug, g.title AS game_title FROM community_posts p LEFT JOIN studio_games g ON g.id = p.game_id AND g.status IN ('published','unlisted')";

async function loadPost(db, id) {
  return db.prepare(POST_SELECT + " WHERE p.id = ?1").bind(id).first();
}

async function likedSet(db, viewer, ids) {
  if (!viewer || !ids.length) return new Set();
  const placeholders = ids.map((_, i) => "?" + (i + 2)).join(",");
  const { results } = await db.prepare(`SELECT post_id FROM community_reactions WHERE user_id = ?1 AND post_id IN (${placeholders})`).bind(viewer.id, ...ids).all();
  return new Set((results || []).map((r) => r.post_id));
}

// Used by Studio when a creator publishes with "announce" on.
export async function createReleasePost(db, { authorId, gameId, title, body }) {
  const id = newId("p_");
  const t = now();
  await db
    .prepare("INSERT INTO community_posts (id, author_id, kind, title, body, game_id, created_at, updated_at) VALUES (?1, ?2, 'release', ?3, ?4, ?5, ?6, ?6)")
    .bind(id, authorId, title.slice(0, 120), body.slice(0, 4000), gameId, t)
    .run();
  return id;
}

// ------------------------------------------------------------------ handlers

async function feed({ request, env, query }) {
  const db = await requireDb(env);
  const viewer = await loadViewer(request, env);
  const before = intParam(query.get("before"), { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: 0 });
  const kind = cleanEnum(query.get("kind"), ["post", "release", "announcement", "showcase"], "");
  const author = query.get("author") ? cleanId(query.get("author"), "author") : "";
  const following = query.get("following") === "1" && viewer;
  const q = cleanText(query.get("q") || "", { max: 80, field: "search" });

  const where = ["p.status = 'visible'"];
  const args = [];
  const arg = (value) => { args.push(value); return "?" + args.length; };
  if (before) where.push("p.created_at < " + arg(before));
  if (kind) where.push("p.kind = " + arg(kind));
  if (author) where.push("p.author_id = " + arg(author));
  if (following) where.push(`p.author_id IN (SELECT creator_id FROM community_follows WHERE follower_id = ${arg(viewer.id)})`);
  if (q) where.push(`(p.title LIKE ${arg("%" + q.replace(/[%_]/g, "") + "%")} OR p.body LIKE ?${args.length})`);
  const order = !before && !kind && !author && !following && !q ? "p.pinned DESC, p.created_at DESC" : "p.created_at DESC";
  const { results } = await db.prepare(`${POST_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ${PAGE + 1}`).bind(...args).all();
  const rows = (results || []).slice(0, PAGE);
  const cards = await authorCards(db, rows.map((r) => r.author_id));
  const liked = await likedSet(db, viewer, rows.map((r) => r.id));
  const unpinned = rows.filter((r) => Number(r.pinned) !== 1);
  return {
    posts: rows.map((r) => publicPost(r, cards, { liked: liked.has(r.id), mine: viewer?.id === r.author_id })),
    nextBefore: (results || []).length > PAGE && unpinned.length ? Number(unpinned[unpinned.length - 1].created_at) : null,
    viewer: viewer ? { id: viewer.id, ageGroup: viewer.profile.age_group, admin: viewer.admin, vip: viewer.vip, suspended: Number(viewer.profile.suspended_until || 0) > now() } : null,
  };
}

async function createPost({ request, env }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  assertCanPost(viewer);
  await requireFlag(db, "community_posting", viewer, "Community posting");
  const body = await readJson(request, 16 * 1024);
  const title = cleanText(body.title, { min: 3, max: 120, field: "title" });
  const text = cleanText(body.body, { min: 1, max: 4000, multiline: true, field: "post" });
  const kind = cleanEnum(body.kind, ["post", "showcase", "announcement"], "post");
  if (kind === "announcement" && !viewer.admin) fail(403, "Only DigitBox staff can post announcements.", "not_admin");
  assertTextForViewer(viewer, title, text);
  await assertAllowedText(db, title, text);
  await rateLimit(db, "post:" + viewer.id, viewer.vip ? 10 : 5, 10 * 60 * 1000, "You can post a few times every 10 minutes. Please wait a moment.");

  let gameId = null;
  if (body.gameSlug) {
    const game = await db.prepare("SELECT id FROM studio_games WHERE slug = ?1 AND status IN ('published','unlisted')").bind(String(body.gameSlug)).first();
    if (!game) fail(404, "That game isn't published.", "game_not_found");
    gameId = game.id;
  }
  let mediaId = null;
  if (body.mediaId) {
    const media = await db.prepare("SELECT id FROM media_items WHERE id = ?1 AND owner_id = ?2 AND kind = 'attachment'").bind(cleanId(body.mediaId, "image"), viewer.id).first();
    if (!media) fail(404, "That image wasn't found.", "media_not_found");
    mediaId = media.id;
  }
  const id = newId("p_");
  const t = now();
  await db
    .prepare("INSERT INTO community_posts (id, author_id, kind, title, body, game_id, media_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)")
    .bind(id, viewer.id, kind, title, text, gameId, mediaId, t)
    .run();
  if (kind === "announcement") await audit(db, viewer.id, "community.announce", "post", id, { title });
  const row = await loadPost(db, id);
  return json({ post: publicPost(row, await authorCards(db, [viewer.id]), { liked: false, mine: true }) }, 201);
}

async function getPost({ request, env, params, query }) {
  const db = await requireDb(env);
  const viewer = await loadViewer(request, env);
  const row = await loadPost(db, cleanId(params.id, "post"));
  if (!row || (row.status !== "visible" && !viewer?.admin && viewer?.id !== row.author_id)) fail(404, "That post wasn't found.", "not_found");
  const after = intParam(query.get("after"), { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: 0 });
  const { results } = await db
    .prepare("SELECT * FROM community_comments WHERE post_id = ?1 AND status = 'visible' AND created_at > ?2 ORDER BY created_at ASC LIMIT 51")
    .bind(row.id, after)
    .all();
  const comments = (results || []).slice(0, 50);
  const cards = await authorCards(db, [row.author_id, ...comments.map((c) => c.author_id)]);
  const liked = await likedSet(db, viewer, [row.id]);
  return {
    post: publicPost(row, cards, { liked: liked.has(row.id), mine: viewer?.id === row.author_id }),
    comments: comments.map((c) => ({ id: c.id, body: c.body, createdAt: Number(c.created_at), author: cards[c.author_id], mine: viewer?.id === c.author_id })),
    nextAfter: (results || []).length > 50 ? Number(comments[comments.length - 1].created_at) : null,
  };
}

async function deletePost({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const row = await loadPost(db, cleanId(params.id, "post"));
  if (!row || row.status === "removed") fail(404, "That post wasn't found.", "not_found");
  if (row.author_id !== viewer.id && !viewer.admin) fail(403, "You can only delete your own posts.", "forbidden");
  await db.prepare("UPDATE community_posts SET status = 'removed', updated_at = ?2 WHERE id = ?1").bind(row.id, now()).run();
  if (row.author_id !== viewer.id) await audit(db, viewer.id, "community.remove_post", "post", row.id, { author: row.author_id });
  return { ok: true };
}

async function addComment({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  assertCanPost(viewer);
  await requireFlag(db, "community_posting", viewer, "Community posting");
  const post = await loadPost(db, cleanId(params.id, "post"));
  if (!post || post.status !== "visible") fail(404, "That post wasn't found.", "not_found");
  const body = await readJson(request, 8 * 1024);
  const text = cleanText(body.body, { min: 1, max: 1000, multiline: true, field: "comment" });
  assertTextForViewer(viewer, text);
  await assertAllowedText(db, text);
  await rateLimit(db, "comment:" + viewer.id, 20, 10 * 60 * 1000);
  const id = newId("c_");
  const t = now();
  await db.batch([
    db.prepare("INSERT INTO community_comments (id, post_id, author_id, body, created_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(id, post.id, viewer.id, text, t),
    db.prepare("UPDATE community_posts SET comment_count = comment_count + 1 WHERE id = ?1").bind(post.id),
  ]);
  const cards = await authorCards(db, [viewer.id]);
  return json({ comment: { id, body: text, createdAt: t, author: cards[viewer.id], mine: true } }, 201);
}

async function deleteComment({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const row = await db.prepare("SELECT * FROM community_comments WHERE id = ?1").bind(cleanId(params.id, "comment")).first();
  if (!row || row.status === "removed") fail(404, "That comment wasn't found.", "not_found");
  if (row.author_id !== viewer.id && !viewer.admin) fail(403, "You can only delete your own comments.", "forbidden");
  await db.batch([
    db.prepare("UPDATE community_comments SET status = 'removed' WHERE id = ?1").bind(row.id),
    db.prepare("UPDATE community_posts SET comment_count = MAX(comment_count - 1, 0) WHERE id = ?1").bind(row.post_id),
  ]);
  if (row.author_id !== viewer.id) await audit(db, viewer.id, "community.remove_comment", "comment", row.id, { author: row.author_id });
  return { ok: true };
}

async function toggleLike({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  assertNotSuspended(viewer);
  const post = await loadPost(db, cleanId(params.id, "post"));
  if (!post || post.status !== "visible") fail(404, "That post wasn't found.", "not_found");
  await rateLimit(db, "like:" + viewer.id, 120, 10 * 60 * 1000);
  const removed = await db.prepare("DELETE FROM community_reactions WHERE post_id = ?1 AND user_id = ?2").bind(post.id, viewer.id).run();
  const wasLiked = Number(removed?.meta?.changes || 0) > 0;
  if (wasLiked) {
    await db.prepare("UPDATE community_posts SET like_count = MAX(like_count - 1, 0) WHERE id = ?1").bind(post.id).run();
  } else {
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO community_reactions (post_id, user_id, created_at) VALUES (?1, ?2, ?3)").bind(post.id, viewer.id, now()),
      db.prepare("UPDATE community_posts SET like_count = like_count + 1 WHERE id = ?1").bind(post.id),
    ]);
  }
  const row = await db.prepare("SELECT like_count FROM community_posts WHERE id = ?1").bind(post.id).first();
  return { liked: !wasLiked, likeCount: Number(row?.like_count || 0) };
}

const REPORT_REASONS = ["spam", "harassment", "inappropriate", "personal_info", "cheating", "copyright", "self_harm", "other"];

async function report({ request, env }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const body = await readJson(request, 8 * 1024);
  const targetType = cleanEnum(body.targetType, ["post", "comment", "game", "user"], "");
  if (!targetType) fail(400, "Choose what you're reporting.", "invalid_target");
  const targetId = cleanId(body.targetId, "target");
  const reason = cleanEnum(body.reason, REPORT_REASONS, "");
  if (!reason) fail(400, "Choose a reason.", "invalid_reason");
  const details = cleanText(body.details || "", { max: 1000, multiline: true, field: "details" });
  await rateLimit(db, "report:" + viewer.id, 10, 60 * 60 * 1000);
  const table = { post: "community_posts", comment: "community_comments", game: "studio_games", user: "users" }[targetType];
  const exists = await db.prepare(`SELECT id FROM ${table} WHERE id = ?1`).bind(targetId).first();
  if (!exists) fail(404, "That item wasn't found.", "not_found");
  const duplicate = await db
    .prepare("SELECT id FROM community_reports WHERE reporter_id = ?1 AND target_type = ?2 AND target_id = ?3 AND status = 'open'")
    .bind(viewer.id, targetType, targetId)
    .first();
  if (duplicate) return { ok: true, id: duplicate.id, duplicate: true };
  const id = newId("r_");
  await db
    .prepare("INSERT INTO community_reports (id, target_type, target_id, reporter_id, reason, details, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(id, targetType, targetId, viewer.id, reason, details, now())
    .run();
  return json({ ok: true, id }, 201);
}

async function events({ request, env }) {
  const db = await requireDb(env);
  const viewer = await loadViewer(request, env);
  const { results } = await db
    .prepare("SELECT * FROM community_events WHERE ends_at > ?1 ORDER BY featured DESC, starts_at ASC LIMIT 30")
    .bind(now())
    .all();
  return {
    events: (results || []).map((e) => {
      const locked = Number(e.vip_only) === 1 && !viewer?.vip;
      return {
        id: e.id,
        title: e.title,
        description: locked ? "A DigitBox VIP community event." : e.description,
        startsAt: Number(e.starts_at),
        endsAt: Number(e.ends_at),
        vipOnly: Number(e.vip_only) === 1,
        featured: Number(e.featured) === 1,
        locked,
        live: Number(e.starts_at) <= now(),
      };
    }),
  };
}

async function toggleFollow({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  assertNotSuspended(viewer);
  const creatorId = cleanId(params.id, "creator");
  if (creatorId === viewer.id) fail(400, "You can't follow yourself.", "invalid_follow");
  const exists = await db.prepare("SELECT id FROM users WHERE id = ?1").bind(creatorId).first();
  if (!exists) fail(404, "That creator wasn't found.", "not_found");
  await rateLimit(db, "follow:" + viewer.id, 60, 10 * 60 * 1000);
  const removed = await db.prepare("DELETE FROM community_follows WHERE follower_id = ?1 AND creator_id = ?2").bind(viewer.id, creatorId).run();
  const following = Number(removed?.meta?.changes || 0) === 0;
  if (following) await db.prepare("INSERT OR IGNORE INTO community_follows (follower_id, creator_id, created_at) VALUES (?1, ?2, ?3)").bind(viewer.id, creatorId, now()).run();
  return { following };
}

// A creator's public portfolio: published games and posts. The bio and
// theme only appear when the creator made their profile public; follower
// lists are never exposed, only a count.
async function creator({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await loadViewer(request, env);
  const id = cleanId(params.id, "creator");
  const cards = await authorCards(db, [id]);
  if (!cards[id]) fail(404, "That creator wasn't found.", "not_found");
  const profile = await getMemberProfile(db, id);
  const isPublic = Number(profile.profile_public) === 1 && profile.age_group !== "under13";
  const [games, posts, followers, following] = await Promise.all([
    db.prepare("SELECT slug, title, description, theme, play_count, published_at FROM studio_games WHERE owner_id = ?1 AND status = 'published' AND live_build_id IS NOT NULL ORDER BY published_at DESC LIMIT 50").bind(id).all(),
    db.prepare(POST_SELECT + " WHERE p.author_id = ?1 AND p.status = 'visible' ORDER BY p.created_at DESC LIMIT 20").bind(id).all(),
    db.prepare("SELECT COUNT(*) AS n FROM community_follows WHERE creator_id = ?1").bind(id).first(),
    viewer ? db.prepare("SELECT 1 AS yes FROM community_follows WHERE follower_id = ?1 AND creator_id = ?2").bind(viewer.id, id).first() : null,
  ]);
  const theme = cards[id].vip && isPublic ? profile.theme || {} : {};
  return {
    creator: {
      ...cards[id],
      bio: isPublic ? profile.bio : "",
      banner: typeof theme.banner === "string" ? theme.banner : "",
      followers: Number(followers?.n || 0),
      following: Boolean(following),
      isSelf: viewer?.id === id,
    },
    games: (games.results || []).map((g) => ({ slug: g.slug, title: g.title, description: g.description, plays: Number(g.play_count || 0), theme: safeJson(g.theme, {}), publishedAt: Number(g.published_at || 0) })),
    posts: (posts.results || []).map((r) => publicPost(r, cards)),
  };
}

async function myProfile({ request, env }) {
  const viewer = await requireViewer(request, env);
  return { profile: profileView(viewer.profile), vip: viewer.vip, name: viewer.name, id: viewer.id };
}

function profileView(p) {
  return {
    ageGroup: p.age_group,
    bio: p.bio,
    profilePublic: Number(p.profile_public) === 1,
    showVipBadge: Number(p.show_vip_badge) === 1,
    theme: p.theme || {},
    suspendedUntil: p.suspended_until ? Number(p.suspended_until) : null,
  };
}

async function updateProfile({ request, env }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const body = await readJson(request, 8 * 1024);
  const fields = {};
  if (body.birthYear !== undefined) {
    if (viewer.profile.age_group !== "unknown") fail(409, "Your age is already confirmed. Contact support to correct it.", "age_locked");
    fields.age_group = ageGroupFromBirthYear(body.birthYear);
  }
  const group = fields.age_group || viewer.profile.age_group;
  if (body.bio !== undefined) {
    const bio = cleanText(body.bio, { max: 300, multiline: true, field: "bio" });
    if (group !== "adult" && containsContactInfo(bio)) fail(400, "For your safety, don't share contact details in your bio.", "contact_info");
    await assertAllowedText(db, bio);
    fields.bio = bio;
  }
  if (body.profilePublic !== undefined) fields.profile_public = Boolean(body.profilePublic);
  if (body.showVipBadge !== undefined) fields.show_vip_badge = Boolean(body.showVipBadge);
  if (body.theme !== undefined) {
    if (!viewer.vip) fail(403, "Custom profile themes are a DigitBox VIP feature.", "vip_required");
    const accent = /^#[0-9a-f]{6}$/i.test(body.theme?.accent || "") ? body.theme.accent : "";
    const banner = cleanText(body.theme?.banner || "", { max: 80, field: "banner" });
    await assertAllowedText(db, banner);
    fields.theme = { accent, banner };
  }
  if (group === "under13") {
    fields.profile_public = false;
    fields.bio = "";
  }
  await rateLimit(db, "profile:" + viewer.id, 30, 10 * 60 * 1000);
  const profile = await upsertMemberProfile(db, viewer.id, fields);
  return { profile: profileView(profile) };
}

// ---------------------------------------------------------------- collections

async function listCollections({ request, env }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { results } = await db.prepare("SELECT * FROM game_collections WHERE owner_id = ?1 ORDER BY created_at DESC").bind(viewer.id).all();
  const collections = [];
  for (const c of results || []) {
    const items = await db
      .prepare("SELECT g.slug, g.title FROM game_collection_items i JOIN studio_games g ON g.id = i.game_id WHERE i.collection_id = ?1 AND g.status IN ('published','unlisted') ORDER BY i.added_at DESC LIMIT 100")
      .bind(c.id)
      .all();
    collections.push({ id: c.id, name: c.name, games: items.results || [] });
  }
  return { collections, limit: viewer.plan.quotas.collections };
}

async function createCollection({ request, env }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const body = await readJson(request, 2048);
  const name = cleanText(body.name, { min: 1, max: 60, field: "name" });
  await assertAllowedText(db, name);
  const count = await db.prepare("SELECT COUNT(*) AS n FROM game_collections WHERE owner_id = ?1").bind(viewer.id).first();
  if (Number(count?.n || 0) >= viewer.plan.quotas.collections) fail(403, `You can have ${viewer.plan.quotas.collections} collections on your plan.`, "quota_collections");
  const id = newId("col_");
  await db.prepare("INSERT INTO game_collections (id, owner_id, name, created_at) VALUES (?1, ?2, ?3, ?4)").bind(id, viewer.id, name, now()).run();
  return json({ collection: { id, name, games: [] } }, 201);
}

async function collectionItem({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const collection = await db.prepare("SELECT * FROM game_collections WHERE id = ?1 AND owner_id = ?2").bind(cleanId(params.id, "collection"), viewer.id).first();
  if (!collection) fail(404, "That collection wasn't found.", "not_found");
  const body = await readJson(request, 2048);
  const game = await db.prepare("SELECT id FROM studio_games WHERE slug = ?1 AND status IN ('published','unlisted')").bind(String(body.gameSlug || "")).first();
  if (!game) fail(404, "That game wasn't found.", "not_found");
  if (body.remove) {
    await db.prepare("DELETE FROM game_collection_items WHERE collection_id = ?1 AND game_id = ?2").bind(collection.id, game.id).run();
    return { ok: true, added: false };
  }
  const count = await db.prepare("SELECT COUNT(*) AS n FROM game_collection_items WHERE collection_id = ?1").bind(collection.id).first();
  if (Number(count?.n || 0) >= 100) fail(403, "A collection can hold 100 games.", "quota_collection_items");
  await db.prepare("INSERT OR IGNORE INTO game_collection_items (collection_id, game_id, added_at) VALUES (?1, ?2, ?3)").bind(collection.id, game.id, now()).run();
  return { ok: true, added: true };
}

async function deleteCollection({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const id = cleanId(params.id, "collection");
  const result = await db.prepare("DELETE FROM game_collections WHERE id = ?1 AND owner_id = ?2").bind(id, viewer.id).run();
  if (!Number(result?.meta?.changes || 0)) fail(404, "That collection wasn't found.", "not_found");
  await db.prepare("DELETE FROM game_collection_items WHERE collection_id = ?1").bind(id).run();
  return { ok: true };
}

// Images for posts (attachment) and game pages (cover, banner). Stored in
// the uploader's Studio storage, so they count toward the same quota.
async function uploadMedia({ request, env }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  assertNotSuspended(viewer);
  const body = await readJson(request, Math.ceil(viewer.plan.quotas.maxUploadBytes * 1.4) + 2048);
  const kind = cleanEnum(body.kind, ["attachment", "cover", "banner"], "");
  if (!kind) fail(400, "Choose what the image is for.", "invalid_kind");
  if (kind === "attachment") assertCanPost(viewer);
  const ext = String(body.filename || "").toLowerCase().match(/\.(png|jpe?g|gif|webp)$/);
  if (!ext) fail(415, "Upload a PNG, JPEG, GIF or WebP image.", "unsupported_type");
  const path = "upload." + ext[1];
  if (!IMAGE_TYPES.has(contentTypeFor(path))) fail(415, "Upload a PNG, JPEG, GIF or WebP image.", "unsupported_type");
  await rateLimit(db, "media:" + viewer.id, 30, 60 * 60 * 1000);
  const bytes = decodeBase64(body.base64);
  const blob = await putBlob(env, viewer.id, path, bytes, viewer.plan.quotas);
  const id = newId("m_");
  await db
    .prepare("INSERT INTO media_items (id, owner_id, blob_hash, kind, content_type, size, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(id, viewer.id, blob.hash, kind, blob.contentType, blob.size, now())
    .run();
  return json({ media: { id, url: "/api/media/" + id, size: blob.size } }, 201);
}

export const handleCommunity = router("/api/community", [
  ["GET", "/feed", feed],
  ["POST", "/posts", createPost],
  ["GET", "/posts/:id", getPost],
  ["DELETE", "/posts/:id", deletePost],
  ["POST", "/posts/:id/comments", addComment],
  ["POST", "/posts/:id/like", toggleLike],
  ["DELETE", "/comments/:id", deleteComment],
  ["POST", "/reports", report],
  ["GET", "/events", events],
  ["POST", "/follow/:id", toggleFollow],
  ["GET", "/creators/:id", creator],
  ["GET", "/me", myProfile],
  ["PUT", "/me", updateProfile],
  ["GET", "/collections", listCollections],
  ["POST", "/collections", createCollection],
  ["POST", "/collections/:id/items", collectionItem],
  ["DELETE", "/collections/:id", deleteCollection],
  ["POST", "/media", uploadMedia],
]);
