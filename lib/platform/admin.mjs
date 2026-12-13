// DigitBox 3.0 admin API: /api/platform-admin/*  (admins only)
// Every change is written to audit_log with the acting admin's id.

import {
  DEFAULT_QUOTAS,
  FLAG_DEFAULTS,
  QUOTA_LIMITS,
  audit,
  authorCards,
  cleanEnum,
  cleanId,
  cleanText,
  getConfig,
  getMemberProfile,
  getQuotas,
  intParam,
  monthKey,
  now,
  newId,
  fail,
  json,
  readJson,
  requireAdminViewer,
  requireDb,
  resolvePlan,
  router,
  safeJson,
  setConfig,
  upsertMemberProfile,
} from "./core.mjs";
import { MIGRATIONS } from "./schema.mjs";
import { cleanupOrphans } from "./storage.mjs";
import { emailProvider, sendEmail } from "./email.mjs";
import { deletePlatformUserData } from "./privacy.mjs";
import { runOrigin } from "./studio.mjs";

const DEFAULT_COSTS = {
  r2StoragePerGbMonth: 0.015,
  r2FreeGb: 10,
  aiCostPerCredit: 0.002,
  vipMonthlyPrice: 1.99,
};

const FLAGS = [
  { name: "studio_ai", description: "Studio AI assistant" },
  { name: "community_posting", description: "New community posts and comments" },
  { name: "studio_publishing", description: "Publishing Studio games" },
];

async function count(db, sql, ...args) {
  const row = await db.prepare(sql).bind(...args).first().catch(() => null);
  return Number(row?.n || 0);
}

async function overview({ request, env }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const weekAgo = now() - 7 * 86400000;
  const [users, newUsers, projects, games, posts, openReports, openTickets, vipTickets, storage, ai, outbox, subs, codes, grants] = await Promise.all([
    count(db, "SELECT COUNT(*) AS n FROM users"),
    count(db, "SELECT COUNT(*) AS n FROM users WHERE created_at > ?1", weekAgo),
    count(db, "SELECT COUNT(*) AS n FROM studio_projects WHERE deleted_at IS NULL"),
    count(db, "SELECT COUNT(*) AS n FROM studio_games WHERE status = 'published' AND live_build_id IS NOT NULL"),
    count(db, "SELECT COUNT(*) AS n FROM community_posts WHERE status = 'visible'"),
    count(db, "SELECT COUNT(*) AS n FROM community_reports WHERE status = 'open'"),
    count(db, "SELECT COUNT(*) AS n FROM support_tickets WHERE status IN ('open','pending')"),
    count(db, "SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open' AND priority = 'high'"),
    db.prepare("SELECT COALESCE(SUM(size),0) AS bytes, COUNT(*) AS n, COUNT(DISTINCT owner_id) AS owners FROM studio_blobs").first(),
    db.prepare("SELECT COALESCE(SUM(credits),0) AS credits, COALESCE(SUM(requests),0) AS requests, COUNT(*) AS users FROM ai_credit_usage WHERE month = ?1").bind(monthKey()).first(),
    db.prepare("SELECT status, COUNT(*) AS n FROM email_outbox WHERE created_at > ?1 GROUP BY status").bind(weekAgo).all(),
    count(db, "SELECT COUNT(*) AS n FROM billing_accounts WHERE status IN ('active','trialing','past_due')"),
    count(db, "SELECT COUNT(*) AS n FROM promo_redemptions WHERE is_permanent = 1 OR expires_at > ?1", now()),
    count(db, "SELECT COUNT(*) AS n FROM vip_grants WHERE expires_at IS NULL OR expires_at > ?1", now()),
  ]);
  const costs = { ...DEFAULT_COSTS, ...(await getConfig(db, "costs", {})) };
  const gb = Number(storage?.bytes || 0) / 1024 ** 3;
  const migrations = await db.prepare("SELECT MAX(version) AS v FROM platform_migrations").first();
  return {
    counts: { users, newUsers, projects, games, posts, openReports, openTickets, vipTickets, subscriptions: subs, vipCodes: codes, vipGrants: grants },
    storage: { bytes: Number(storage?.bytes || 0), blobs: Number(storage?.n || 0), owners: Number(storage?.owners || 0) },
    ai: { month: monthKey(), credits: Number(ai?.credits || 0), requests: Number(ai?.requests || 0), users: Number(ai?.users || 0) },
    email: Object.fromEntries((outbox.results || []).map((r) => [r.status, Number(r.n)])),
    costs: {
      assumptions: costs,
      storageMonthly: Math.max(0, gb - costs.r2FreeGb) * costs.r2StoragePerGbMonth,
      aiMonthToDate: Number(ai?.credits || 0) * costs.aiCostPerCredit,
      vipRevenueMonthly: subs * costs.vipMonthlyPrice,
    },
    health: {
      database: true,
      schemaVersion: Number(migrations?.v || 0),
      latestSchema: MIGRATIONS[MIGRATIONS.length - 1].version,
      studioBucket: Boolean(env.STUDIO_BUCKET),
      storageBackend: env.STUDIO_BUCKET ? "R2 digitbox-studio" : "D1 fallback (bind STUDIO_BUCKET)",
      emailProvider: emailProvider(env) || "none (outbound email is recorded, not sent)",
      supportInbox: Boolean(String(env.SUPPORT_INBOX_EMAIL || "").trim()),
      aiConfigured: Boolean(String(env.GROQ_API_KEY || env.AI_API_KEY || "").trim()),
      runOrigin: runOrigin(env) || "same origin (sandboxed)",
      checkedAt: now(),
    },
  };
}

// ---------------------------------------------------------------- users

async function users({ request, env, query }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const q = cleanText(query.get("q") || "", { max: 120, field: "search" });
  const page = intParam(query.get("page"), { min: 0, max: 1000, fallback: 0 });
  const args = [];
  let where = "";
  if (q) { args.push("%" + q.replace(/[%_]/g, "") + "%", q); where = "WHERE u.email LIKE ?1 OR u.display_name LIKE ?1 OR u.id = ?2"; }
  const { results } = await db
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.created_at, (SELECT COUNT(*) FROM studio_projects p WHERE p.owner_id = u.id AND p.deleted_at IS NULL) AS projects, ` +
        `(SELECT COALESCE(SUM(size),0) FROM studio_blobs b WHERE b.owner_id = u.id) AS storage FROM users u ${where} ORDER BY u.created_at DESC LIMIT 51 OFFSET ${page * 50}`
    )
    .bind(...args)
    .all();
  const rows = (results || []).slice(0, 50);
  const list = [];
  for (const u of rows) {
    const [plan, profile] = await Promise.all([resolvePlan(db, u.id), getMemberProfile(db, u.id)]);
    list.push({
      id: u.id,
      email: u.email,
      name: u.display_name,
      createdAt: Number(u.created_at),
      projects: Number(u.projects),
      storage: Number(u.storage),
      vip: plan.vip,
      vipSources: plan.sources,
      ageGroup: profile.age_group,
      suspendedUntil: profile.suspended_until ? Number(profile.suspended_until) : null,
    });
  }
  return { users: list, nextPage: (results || []).length > 50 ? page + 1 : null };
}

async function vipGrant({ request, env, params }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const userId = cleanId(params.id, "user");
  const body = await readJson(request, 2048);
  if (body.grant === false) {
    await db.prepare("DELETE FROM vip_grants WHERE user_id = ?1").bind(userId).run();
    await audit(db, admin.id, "vip.revoke", "user", userId, {});
    return { ok: true };
  }
  const days = intParam(body.days, { min: 0, max: 3650, fallback: 30 });
  const note = cleanText(body.note || "", { max: 200, field: "note" });
  const expires = days ? now() + days * 86400000 : null;
  await db
    .prepare("INSERT INTO vip_grants (user_id, granted_by, note, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(user_id) DO UPDATE SET granted_by = ?2, note = ?3, expires_at = ?4, created_at = ?5")
    .bind(userId, admin.id, note, expires, now())
    .run();
  await audit(db, admin.id, "vip.grant", "user", userId, { days, note });
  return { ok: true, expiresAt: expires };
}

async function suspend({ request, env, params }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const userId = cleanId(params.id, "user");
  if (userId === admin.id) fail(400, "You can't suspend yourself.", "invalid_user");
  const body = await readJson(request, 2048);
  const days = intParam(body.days, { min: 0, max: 3650, fallback: 7 });
  const reason = cleanText(body.reason || "", { max: 300, field: "reason" });
  await upsertMemberProfile(db, userId, { suspended_until: days ? now() + days * 86400000 : null, suspended_reason: days ? reason : null });
  await audit(db, admin.id, days ? "user.suspend" : "user.unsuspend", "user", userId, { days, reason });
  return { ok: true };
}

async function setAge({ request, env, params }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const userId = cleanId(params.id, "user");
  const body = await readJson(request, 1024);
  const group = cleanEnum(body.ageGroup, ["unknown", "under13", "teen", "adult"], "");
  if (!group) fail(400, "Invalid age group.", "invalid_age");
  const fields = { age_group: group };
  if (group === "under13") Object.assign(fields, { profile_public: false, bio: "" });
  await upsertMemberProfile(db, userId, fields);
  await audit(db, admin.id, "user.age_group", "user", userId, { group });
  return { ok: true };
}

async function purgeUserContent({ request, env, params }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const userId = cleanId(params.id, "user");
  const body = await readJson(request, 1024);
  if (body.confirm !== userId) fail(400, "Confirm by sending the account id.", "confirm_required");
  const result = await deletePlatformUserData(env, userId);
  await audit(db, admin.id, "user.purge_platform_data", "user", userId, result);
  return { ok: true, ...result };
}

// ---------------------------------------------------------------- moderation

async function reports({ request, env, query }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const status = cleanEnum(query.get("status"), ["open", "resolved", "dismissed"], "open");
  const { results } = await db.prepare("SELECT * FROM community_reports WHERE status = ?1 ORDER BY created_at DESC LIMIT 100").bind(status).all();
  const list = [];
  for (const r of results || []) {
    let preview = null;
    if (r.target_type === "post") preview = await db.prepare("SELECT title, body, author_id, status FROM community_posts WHERE id = ?1").bind(r.target_id).first();
    if (r.target_type === "comment") preview = await db.prepare("SELECT body, author_id, status, post_id FROM community_comments WHERE id = ?1").bind(r.target_id).first();
    if (r.target_type === "game") preview = await db.prepare("SELECT title, description AS body, owner_id AS author_id, status, slug FROM studio_games WHERE id = ?1").bind(r.target_id).first();
    if (r.target_type === "user") preview = await db.prepare("SELECT display_name AS title, id AS author_id FROM users WHERE id = ?1").bind(r.target_id).first();
    list.push({ id: r.id, targetType: r.target_type, targetId: r.target_id, reason: r.reason, details: r.details, status: r.status, action: r.action, createdAt: Number(r.created_at), reporterId: r.reporter_id, target: preview });
  }
  return { reports: list };
}

async function hideTarget(db, type, id, status) {
  if (type === "post") await db.prepare("UPDATE community_posts SET status = ?2, updated_at = ?3 WHERE id = ?1").bind(id, status, now()).run();
  if (type === "comment") await db.prepare("UPDATE community_comments SET status = ?2 WHERE id = ?1").bind(id, status).run();
  if (type === "game") await db.prepare("UPDATE studio_games SET status = 'removed', updated_at = ?2 WHERE id = ?1").bind(id, now()).run();
}

async function authorOf(db, type, id) {
  if (type === "post") return (await db.prepare("SELECT author_id AS a FROM community_posts WHERE id = ?1").bind(id).first())?.a;
  if (type === "comment") return (await db.prepare("SELECT author_id AS a FROM community_comments WHERE id = ?1").bind(id).first())?.a;
  if (type === "game") return (await db.prepare("SELECT owner_id AS a FROM studio_games WHERE id = ?1").bind(id).first())?.a;
  if (type === "user") return id;
  return null;
}

async function resolveReport({ request, env, params }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const report = await db.prepare("SELECT * FROM community_reports WHERE id = ?1").bind(cleanId(params.id, "report")).first();
  if (!report) fail(404, "That report wasn't found.", "not_found");
  const body = await readJson(request, 2048);
  const action = cleanEnum(body.action, ["dismiss", "hide", "remove", "suspend_author"], "");
  if (!action) fail(400, "Choose an action.", "invalid_action");
  if (action === "hide" || action === "remove") await hideTarget(db, report.target_type, report.target_id, action === "hide" ? "hidden" : "removed");
  if (action === "suspend_author") {
    const author = await authorOf(db, report.target_type, report.target_id);
    if (author) await upsertMemberProfile(db, author, { suspended_until: now() + intParam(body.days, { min: 1, max: 3650, fallback: 7 }) * 86400000, suspended_reason: "Community report " + report.id });
    await hideTarget(db, report.target_type, report.target_id, "removed");
  }
  const status = action === "dismiss" ? "dismissed" : "resolved";
  // Resolve every open report about the same target together.
  await db
    .prepare("UPDATE community_reports SET status = ?3, action = ?4, resolved_by = ?5, resolved_at = ?6 WHERE target_type = ?1 AND target_id = ?2 AND status = 'open'")
    .bind(report.target_type, report.target_id, status, action, admin.id, now())
    .run();
  await audit(db, admin.id, "moderation." + action, report.target_type, report.target_id, { report: report.id });
  return { ok: true };
}

async function posts({ request, env, query }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const status = cleanEnum(query.get("status"), ["visible", "hidden", "removed"], "visible");
  const { results } = await db.prepare("SELECT * FROM community_posts WHERE status = ?1 ORDER BY pinned DESC, created_at DESC LIMIT 100").bind(status).all();
  const cards = await authorCards(db, (results || []).map((p) => p.author_id));
  return { posts: (results || []).map((p) => ({ id: p.id, title: p.title, kind: p.kind, status: p.status, pinned: Number(p.pinned) === 1, likes: Number(p.like_count), comments: Number(p.comment_count), createdAt: Number(p.created_at), author: cards[p.author_id] })) };
}

async function updatePost({ request, env, params }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const id = cleanId(params.id, "post");
  const body = await readJson(request, 1024);
  if (body.status) await db.prepare("UPDATE community_posts SET status = ?2, updated_at = ?3 WHERE id = ?1").bind(id, cleanEnum(body.status, ["visible", "hidden", "removed"], "visible"), now()).run();
  if (body.pinned !== undefined) await db.prepare("UPDATE community_posts SET pinned = ?2 WHERE id = ?1").bind(id, body.pinned ? 1 : 0).run();
  await audit(db, admin.id, "community.update_post", "post", id, body);
  return { ok: true };
}

// ---------------------------------------------------------------- studio

async function games({ request, env, query }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const q = cleanText(query.get("q") || "", { max: 60, field: "search" });
  const args = q ? ["%" + q.replace(/[%_]/g, "") + "%"] : [];
  const { results } = await db.prepare(`SELECT * FROM studio_games ${q ? "WHERE title LIKE ?1 OR slug LIKE ?1" : ""} ORDER BY updated_at DESC LIMIT 100`).bind(...args).all();
  const cards = await authorCards(db, (results || []).map((g) => g.owner_id));
  return { games: (results || []).map((g) => ({ id: g.id, slug: g.slug, title: g.title, status: g.status, featured: Number(g.featured) === 1, plays: Number(g.play_count), live: Boolean(g.live_build_id), scheduledAt: g.scheduled_at ? Number(g.scheduled_at) : null, owner: cards[g.owner_id], updatedAt: Number(g.updated_at) })) };
}

async function updateGame({ request, env, params }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const id = cleanId(params.id, "game");
  const body = await readJson(request, 1024);
  if (body.featured !== undefined) await db.prepare("UPDATE studio_games SET featured = ?2 WHERE id = ?1").bind(id, body.featured ? 1 : 0).run();
  if (body.status) {
    const status = cleanEnum(body.status, ["removed", "unpublished"], "");
    if (!status) fail(400, "Admins can remove or unpublish games.", "invalid_status");
    await db.prepare("UPDATE studio_games SET status = ?2, updated_at = ?3 WHERE id = ?1").bind(id, status, now()).run();
  }
  if (body.restore) await db.prepare("UPDATE studio_games SET status = 'unpublished', updated_at = ?2 WHERE id = ?1 AND status = 'removed'").bind(id, now()).run();
  await audit(db, admin.id, "studio.admin_update_game", "game", id, body);
  return { ok: true };
}

async function projects({ request, env, query }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const q = cleanText(query.get("q") || "", { max: 60, field: "search" });
  const args = q ? ["%" + q.replace(/[%_]/g, "") + "%"] : [];
  const { results } = await db
    .prepare(`SELECT p.id, p.name, p.owner_id, p.engine, p.updated_at, (SELECT COUNT(*) FROM studio_files f WHERE f.project_id = p.id) AS files, (SELECT COALESCE(SUM(size),0) FROM studio_files f WHERE f.project_id = p.id) AS bytes FROM studio_projects p WHERE p.deleted_at IS NULL ${q ? "AND p.name LIKE ?1" : ""} ORDER BY p.updated_at DESC LIMIT 100`)
    .bind(...args)
    .all();
  const cards = await authorCards(db, (results || []).map((p) => p.owner_id));
  return { projects: (results || []).map((p) => ({ id: p.id, name: p.name, engine: p.engine, files: Number(p.files), bytes: Number(p.bytes), owner: cards[p.owner_id], updatedAt: Number(p.updated_at) })) };
}

// ---------------------------------------------------------------- support

async function tickets({ request, env, query }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const status = cleanEnum(query.get("status"), ["open", "pending", "resolved", "closed", "active"], "active");
  const where = status === "active" ? "status IN ('open','pending')" : "status = ?1";
  const { results } = await db
    .prepare(`SELECT * FROM support_tickets WHERE ${where} ORDER BY CASE priority WHEN 'high' THEN 0 ELSE 1 END, updated_at DESC LIMIT 200`)
    .bind(...(status === "active" ? [] : [status]))
    .all();
  return { tickets: (results || []).map((t) => ({ id: t.id, subject: t.subject, category: t.category, status: t.status, priority: t.priority, source: t.source, email: t.email, userId: t.user_id, assignedTo: t.assigned_to, updatedAt: Number(t.updated_at), createdAt: Number(t.created_at) })) };
}

async function assignTicket({ request, env, params }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const id = cleanId(params.id, "ticket");
  const body = await readJson(request, 1024);
  const priority = cleanEnum(body.priority, ["normal", "high"], "");
  await db.prepare("UPDATE support_tickets SET assigned_to = ?2, priority = COALESCE(?3, priority), updated_at = ?4 WHERE id = ?1").bind(id, body.unassign ? null : admin.id, priority || null, now()).run();
  await audit(db, admin.id, "support.assign", "ticket", id, { priority });
  return { ok: true };
}

async function emailLog({ request, env }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const { results } = await db.prepare("SELECT id, to_addr, subject, status, provider, error, ref, created_at FROM email_outbox ORDER BY created_at DESC LIMIT 100").all();
  return { provider: emailProvider(env), emails: (results || []).map((e) => ({ ...e, createdAt: Number(e.created_at) })) };
}

async function testEmail({ request, env }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const body = await readJson(request, 1024);
  const to = cleanText(body.to || env.SUPPORT_INBOX_EMAIL || admin.email, { min: 5, max: 254, field: "email" });
  const result = await sendEmail(env, { to, subject: "DigitBox support email test", text: "This is a test message from the DigitBox admin dashboard.", ref: "test" });
  await audit(db, admin.id, "email.test", "email", null, { status: result.status });
  return result;
}

// ---------------------------------------------------------------- config

async function getConfigView({ request, env }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const flags = [];
  for (const f of FLAGS) flags.push({ ...f, ...(await getConfig(db, "flag." + f.name, FLAG_DEFAULTS[f.name])) });
  return {
    quotas: await getQuotas(db),
    defaults: DEFAULT_QUOTAS,
    limits: QUOTA_LIMITS,
    costs: { ...DEFAULT_COSTS, ...(await getConfig(db, "costs", {})) },
    flags,
    blockedTerms: await getConfig(db, "moderation.blockedTerms", []),
  };
}

async function putQuotas({ request, env }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const body = await readJson(request, 8192);
  const next = {};
  for (const tier of ["free", "vip"]) {
    next[tier] = {};
    for (const [key, value] of Object.entries(body[tier] || {})) {
      if (key === "aiWholeProject") next[tier][key] = Boolean(value);
      else if (QUOTA_LIMITS[key] && Number.isFinite(Number(value))) {
        const [lo, hi] = QUOTA_LIMITS[key];
        next[tier][key] = Math.min(hi, Math.max(lo, Math.round(Number(value))));
      }
    }
  }
  await setConfig(db, "quotas", next, admin.id);
  await audit(db, admin.id, "config.quotas", "config", "quotas", next);
  return { quotas: await getQuotas(db) };
}

async function putCosts({ request, env }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const body = await readJson(request, 2048);
  const next = {};
  for (const key of Object.keys(DEFAULT_COSTS)) if (Number.isFinite(Number(body[key])) && Number(body[key]) >= 0) next[key] = Number(body[key]);
  await setConfig(db, "costs", next, admin.id);
  await audit(db, admin.id, "config.costs", "config", "costs", next);
  return { costs: { ...DEFAULT_COSTS, ...next } };
}

async function putFlag({ request, env, params }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  if (!FLAGS.some((f) => f.name === params.name)) fail(404, "Unknown feature flag.", "not_found");
  const body = await readJson(request, 1024);
  const value = { enabled: Boolean(body.enabled), audience: cleanEnum(body.audience, ["all", "vip", "admin"], "all") };
  await setConfig(db, "flag." + params.name, value, admin.id);
  await audit(db, admin.id, "config.flag", "flag", params.name, value);
  return { flag: { name: params.name, ...value } };
}

async function putBlockedTerms({ request, env }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const body = await readJson(request, 16384);
  const terms = (Array.isArray(body.terms) ? body.terms : []).map((t) => cleanText(t, { max: 60, field: "term" }).toLowerCase()).filter(Boolean).slice(0, 500);
  await setConfig(db, "moderation.blockedTerms", terms, admin.id);
  await audit(db, admin.id, "config.blocked_terms", "config", "moderation", { count: terms.length });
  return { blockedTerms: terms };
}

// ---------------------------------------------------------------- events

async function listEvents({ request, env }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const { results } = await db.prepare("SELECT * FROM community_events ORDER BY starts_at DESC LIMIT 100").all();
  return { events: (results || []).map((e) => ({ id: e.id, title: e.title, description: e.description, startsAt: Number(e.starts_at), endsAt: Number(e.ends_at), vipOnly: Number(e.vip_only) === 1, featured: Number(e.featured) === 1 })) };
}

async function createEvent({ request, env }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const body = await readJson(request, 8192);
  const title = cleanText(body.title, { min: 3, max: 100, field: "title" });
  const description = cleanText(body.description, { min: 1, max: 2000, multiline: true, field: "description" });
  const startsAt = new Date(body.startsAt).getTime();
  const endsAt = new Date(body.endsAt).getTime();
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) fail(400, "Enter a start and an end after it.", "invalid_dates");
  const id = newId("ev_");
  await db
    .prepare("INSERT INTO community_events (id, title, description, starts_at, ends_at, vip_only, featured, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)")
    .bind(id, title, description, startsAt, endsAt, body.vipOnly ? 1 : 0, body.featured ? 1 : 0, admin.id, now())
    .run();
  await audit(db, admin.id, "community.create_event", "event", id, { title });
  return json({ id }, 201);
}

async function deleteEvent({ request, env, params }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const id = cleanId(params.id, "event");
  await db.prepare("DELETE FROM community_events WHERE id = ?1").bind(id).run();
  await audit(db, admin.id, "community.delete_event", "event", id, {});
  return { ok: true };
}

// ---------------------------------------------------------------- usage, audit

async function aiUsage({ request, env }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const month = monthKey();
  const { results } = await db.prepare("SELECT user_id, credits, requests, input_chars FROM ai_credit_usage WHERE month = ?1 ORDER BY credits DESC LIMIT 50").bind(month).all();
  const history = await db.prepare("SELECT month, SUM(credits) AS credits, SUM(requests) AS requests FROM ai_credit_usage GROUP BY month ORDER BY month DESC LIMIT 12").all();
  const cards = await authorCards(db, (results || []).map((r) => r.user_id));
  const costs = { ...DEFAULT_COSTS, ...(await getConfig(db, "costs", {})) };
  return {
    month,
    top: (results || []).map((r) => ({ user: cards[r.user_id] || { id: r.user_id }, credits: Number(r.credits), requests: Number(r.requests), inputChars: Number(r.input_chars), cost: Number(r.credits) * costs.aiCostPerCredit })),
    history: (history.results || []).map((h) => ({ month: h.month, credits: Number(h.credits), requests: Number(h.requests), cost: Number(h.credits) * costs.aiCostPerCredit })),
  };
}

async function storageUsage({ request, env }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const { results } = await db.prepare("SELECT owner_id, SUM(size) AS bytes, COUNT(*) AS blobs FROM studio_blobs GROUP BY owner_id ORDER BY bytes DESC LIMIT 50").all();
  const cards = await authorCards(db, (results || []).map((r) => r.owner_id));
  return { top: (results || []).map((r) => ({ user: cards[r.owner_id] || { id: r.owner_id }, bytes: Number(r.bytes), blobs: Number(r.blobs) })) };
}

async function storageCleanup({ request, env }) {
  const db = await requireDb(env);
  const admin = await requireAdminViewer(request, env);
  const { results } = await db.prepare("SELECT DISTINCT owner_id FROM studio_blobs LIMIT 200").all();
  let deleted = 0;
  let freed = 0;
  for (const row of results || []) {
    const r = await cleanupOrphans(env, row.owner_id);
    deleted += r.deleted;
    freed += r.freed;
  }
  const expired = await db.prepare("DELETE FROM studio_preview_tokens WHERE expires_at <= ?1").bind(now()).run();
  await db.prepare("DELETE FROM platform_rate_limits WHERE reset_at <= ?1").bind(now()).run();
  await audit(db, admin.id, "storage.cleanup", "storage", null, { deleted, freed });
  return { owners: (results || []).length, deleted, freed, expiredTokens: Number(expired?.meta?.changes || 0) };
}

async function auditLog({ request, env, query }) {
  const db = await requireDb(env);
  await requireAdminViewer(request, env);
  const before = intParam(query.get("before"), { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: Number.MAX_SAFE_INTEGER });
  const { results } = await db.prepare("SELECT * FROM audit_log WHERE created_at < ?1 ORDER BY created_at DESC LIMIT 100").bind(before).all();
  const cards = await authorCards(db, (results || []).map((r) => r.actor_id));
  return {
    entries: (results || []).map((r) => ({ id: r.id, actor: cards[r.actor_id] || (r.actor_id ? { id: r.actor_id } : null), action: r.action, targetType: r.target_type, targetId: r.target_id, details: safeJson(r.details || "null", null), createdAt: Number(r.created_at) })),
    nextBefore: (results || []).length === 100 ? Number(results[results.length - 1].created_at) : null,
  };
}

export const handleAdmin = router("/api/platform-admin", [
  ["GET", "/overview", overview],
  ["GET", "/users", users],
  ["POST", "/users/:id/vip", vipGrant],
  ["POST", "/users/:id/suspend", suspend],
  ["POST", "/users/:id/age", setAge],
  ["POST", "/users/:id/purge", purgeUserContent],
  ["GET", "/reports", reports],
  ["POST", "/reports/:id", resolveReport],
  ["GET", "/posts", posts],
  ["POST", "/posts/:id", updatePost],
  ["GET", "/games", games],
  ["POST", "/games/:id", updateGame],
  ["GET", "/projects", projects],
  ["GET", "/tickets", tickets],
  ["POST", "/tickets/:id/assign", assignTicket],
  ["GET", "/email", emailLog],
  ["POST", "/email/test", testEmail],
  ["GET", "/config", getConfigView],
  ["PUT", "/config/quotas", putQuotas],
  ["PUT", "/config/costs", putCosts],
  ["PUT", "/config/blocked-terms", putBlockedTerms],
  ["PUT", "/flags/:name", putFlag],
  ["GET", "/events", listEvents],
  ["POST", "/events", createEvent],
  ["DELETE", "/events/:id", deleteEvent],
  ["GET", "/ai-usage", aiUsage],
  ["GET", "/storage", storageUsage],
  ["POST", "/storage/cleanup", storageCleanup],
  ["GET", "/audit", auditLog],
]);
