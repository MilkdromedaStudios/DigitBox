// Shared server-side plumbing for the DigitBox 3.0 platform APIs.
//
// Every platform route is an Edge function that calls a handler with
// (request, env). env holds the Cloudflare bindings (DB = D1, STUDIO_BUCKET
// = the digitbox-studio R2 bucket) and server-only variables. Nothing here
// trusts a role, plan, quota or user id sent by the browser: identity comes
// from the Bearer session token (hashed lookup in auth_sessions, the same
// sessions the /v1 account API issues) and entitlements from D1.

import { accountRole, sha256Hex } from "../accountSecurity.js";
import { ensurePlatformSchema } from "./schema.mjs";

// ------------------------------------------------------------------ errors

export class HttpError extends Error {
  constructor(status, message, code = "error", extra = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const fail = (status, message, code, extra) => {
  throw new HttpError(status, message, code, extra);
};

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

export function errorResponse(error) {
  if (error instanceof HttpError) {
    const response = json({ error: error.message, code: error.code, ...(error.extra || {}) }, error.status);
    if (error.status === 429 && error.extra?.retryAfter) response.headers.set("Retry-After", String(error.extra.retryAfter));
    return response;
  }
  console.error("platform error", error && (error.stack || error.message || error));
  return json({ error: "Something went wrong. Please try again.", code: "server_error" }, 500);
}

// ------------------------------------------------------------------ env

function isD1(value) {
  return Boolean(value) && typeof value.prepare === "function" && typeof value.batch === "function" && typeof value.fetch !== "function";
}

function isR2(value) {
  return Boolean(value) && typeof value.get === "function" && typeof value.put === "function" && typeof value.head === "function" && typeof value.list === "function" && typeof value.prepare !== "function";
}

// Builds the platform env from a Next Edge route's process.env (bindings are
// exposed there by next-on-pages). The studio bucket must be bound by name:
// the legacy content bucket is never used for user uploads.
export function platformEnvFromProcess() {
  const source = (typeof process !== "undefined" && process.env) || {};
  let db = isD1(source.DB) ? source.DB : null;
  if (!db) for (const value of Object.values(source)) if (isD1(value)) { db = value; break; }
  return { ...source, DB: db, STUDIO_BUCKET: isR2(source.STUDIO_BUCKET) ? source.STUDIO_BUCKET : null };
}

export async function requireDb(env) {
  if (!env.DB) fail(503, "DigitBox storage isn't available on this deployment. Use digitbox.dev.", "no_storage");
  await ensurePlatformSchema(env.DB);
  return env.DB;
}

// ------------------------------------------------------------------ ids, time

export function newId(prefix = "") {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return prefix + Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20);
}

export function randomToken(bytes = 32) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const now = () => Date.now();
export const dayKey = (time = Date.now()) => new Date(time).toISOString().slice(0, 10);
export const monthKey = (time = Date.now()) => new Date(time).toISOString().slice(0, 7);

// ------------------------------------------------------------------ input

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g;

// Plain text only: control and bidi-override characters are removed, the
// length is enforced after trimming. Output is always rendered as text.
export function cleanText(value, { max = 200, min = 0, multiline = false, field = "text" } = {}) {
  let text = typeof value === "string" ? value : value == null ? "" : String(value);
  text = text.replace(CONTROL, "");
  text = multiline ? text.replace(/\r\n?/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim() : text.replace(/\s+/g, " ").trim();
  if (text.length < min) fail(400, min <= 1 ? `Enter a ${field}.` : `The ${field} must be at least ${min} characters.`, "invalid_" + field.replace(/\W+/g, "_"));
  if (text.length > max) fail(400, `The ${field} can be at most ${max} characters.`, "invalid_" + field.replace(/\W+/g, "_"));
  return text;
}

export function cleanEnum(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

export function cleanId(value, field = "id") {
  const id = String(value || "");
  if (!/^[a-z0-9_-]{4,64}$/i.test(id)) fail(400, `Invalid ${field}.`, "invalid_id");
  return id;
}

export function intParam(value, { min = 0, max = 100, fallback = 0 } = {}) {
  const n = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// Reads a JSON object body, bounded by the bytes actually streamed.
export async function readJson(request, maxBytes = 64 * 1024) {
  if (!request.body) return {};
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      fail(413, "That request is too large.", "too_large");
    }
    chunks.push(value);
  }
  if (!size) return {};
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let body;
  try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { fail(400, "Send a JSON body.", "bad_json"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "Send a JSON object.", "bad_json");
  return body;
}

// Small built-in moderation list; admins extend it with the
// moderation.blockedTerms config value. Matching is on word boundaries.
const BASE_BLOCKED = ["nigger", "faggot", "retard", "kys", "kill yourself", "porn", "nudes", "onlyfans"];

export async function assertAllowedText(db, ...texts) {
  const extra = await getConfig(db, "moderation.blockedTerms", []);
  const terms = [...BASE_BLOCKED, ...(Array.isArray(extra) ? extra : [])].map((t) => String(t).toLowerCase().trim()).filter(Boolean);
  const haystack = texts.join("\n").toLowerCase();
  for (const term of terms) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, "i").test(haystack)) {
      fail(400, "That text breaks the community rules. Please rephrase it.", "blocked_content");
    }
  }
}

// Personal data that shouldn't be posted publicly, especially by minors.
export function containsContactInfo(text) {
  return /[\w.+-]+@[\w-]+\.[\w.]+/.test(text) || /(?:\+?\d[\s().-]?){9,}/.test(text);
}

// ------------------------------------------------------------------ identity

export async function sessionUser(request, db) {
  const match = (request.headers.get("Authorization") || "").match(/^Bearer\s+([a-f0-9]{64})$/i);
  if (!match) return null;
  const row = await db
    .prepare("SELECT u.id, u.email, u.display_name FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?1 AND s.expires_at > ?2")
    .bind(await sha256Hex(match[1]), Date.now())
    .first()
    .catch(() => null);
  return row ? { id: String(row.id), email: String(row.email || ""), name: String(row.display_name || "").trim() || String(row.email || "").split("@")[0] } : null;
}

// The request's account (or null), with role, plan and profile resolved once.
export async function loadViewer(request, env) {
  const db = await requireDb(env);
  const user = await sessionUser(request, db);
  if (!user) return null;
  const role = await accountRole({ ...env, DB: db }, user.id).catch(() => ({ owner: false, admin: false }));
  const plan = await resolvePlan(db, user.id, role.admin);
  const profile = await getMemberProfile(db, user.id);
  return { ...user, admin: role.admin, owner: role.owner, vip: plan.vip, plan, profile };
}

export async function requireViewer(request, env) {
  const viewer = await loadViewer(request, env);
  if (!viewer) fail(401, "Sign in to DigitBox to continue.", "signed_out");
  return viewer;
}

export async function requireAdminViewer(request, env) {
  const viewer = await requireViewer(request, env);
  if (!viewer.admin) fail(403, "This account isn't an admin.", "not_admin");
  return viewer;
}

export function assertNotSuspended(viewer) {
  const until = Number(viewer.profile?.suspended_until || 0);
  if (until > Date.now()) fail(403, "Your account is suspended from community and publishing features until " + new Date(until).toUTCString() + ".", "suspended");
}

// ------------------------------------------------------------------ profiles

export async function getMemberProfile(db, userId) {
  const row = await db.prepare("SELECT * FROM member_profiles WHERE user_id = ?1").bind(userId).first();
  if (row) return { ...row, theme: safeJson(row.theme, {}) };
  // Privacy-protective defaults: unknown age, private profile.
  return { user_id: userId, age_group: "unknown", bio: "", profile_public: 0, show_vip_badge: 1, theme: {}, suspended_until: null, suspended_reason: null };
}

export async function upsertMemberProfile(db, userId, fields) {
  const current = await getMemberProfile(db, userId);
  const next = { ...current, ...fields };
  const t = Date.now();
  await db
    .prepare(
      "INSERT INTO member_profiles (user_id, age_group, bio, profile_public, show_vip_badge, theme, suspended_until, suspended_reason, created_at, updated_at) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9) ON CONFLICT(user_id) DO UPDATE SET age_group = ?2, bio = ?3, profile_public = ?4, " +
        "show_vip_badge = ?5, theme = ?6, suspended_until = ?7, suspended_reason = ?8, updated_at = ?9"
    )
    .bind(userId, next.age_group, next.bio, next.profile_public ? 1 : 0, next.show_vip_badge ? 1 : 0, JSON.stringify(next.theme || {}), next.suspended_until || null, next.suspended_reason || null, t)
    .run();
  return getMemberProfile(db, userId);
}

export function safeJson(text, fallback) {
  try {
    const value = JSON.parse(text);
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

// ------------------------------------------------------------------ config

export async function getConfig(db, key, fallback) {
  const row = await db.prepare("SELECT value FROM platform_config WHERE key = ?1").bind(key).first().catch(() => null);
  return row ? safeJson(row.value, fallback) : fallback;
}

export async function setConfig(db, key, value, actorId) {
  await db
    .prepare("INSERT INTO platform_config (key, value, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ?3, updated_by = ?4")
    .bind(key, JSON.stringify(value), Date.now(), actorId || null)
    .run();
}

const MB = 1024 * 1024;

// Defaults sized for the free tiers DigitBox runs on (R2: 10 GB free, then
// about $0.015/GB-month; AI on Groq). Admins override any number from
// /admin/platform (stored as config "quotas").
export const DEFAULT_QUOTAS = {
  free: {
    storageBytes: 100 * MB,
    maxUploadBytes: 5 * MB,
    maxProjects: 5,
    maxPublishedGames: 3,
    versionsRetained: 20,
    aiCreditsMonthly: 40,
    aiContextChars: 24000,
    aiWholeProject: false,
    collaboratorsPerProject: 1,
    testLinks: 1,
    collections: 3,
    analyticsDays: 7,
  },
  vip: {
    storageBytes: 2048 * MB,
    maxUploadBytes: 50 * MB,
    maxProjects: 50,
    maxPublishedGames: 25,
    versionsRetained: 200,
    aiCreditsMonthly: 800,
    aiContextChars: 120000,
    aiWholeProject: true,
    collaboratorsPerProject: 10,
    testLinks: 10,
    collections: 50,
    analyticsDays: 90,
  },
};

export const QUOTA_LIMITS = {
  storageBytes: [1 * MB, 1024 * 1024 * MB],
  maxUploadBytes: [64 * 1024, 100 * MB],
  maxProjects: [0, 10000],
  maxPublishedGames: [0, 10000],
  versionsRetained: [1, 5000],
  aiCreditsMonthly: [0, 1000000],
  aiContextChars: [2000, 400000],
  collaboratorsPerProject: [0, 100],
  testLinks: [0, 100],
  collections: [0, 1000],
  analyticsDays: [1, 365],
};

export async function getQuotas(db) {
  const stored = await getConfig(db, "quotas", {});
  const merged = {};
  for (const tier of ["free", "vip"]) {
    merged[tier] = { ...DEFAULT_QUOTAS[tier] };
    for (const [key, value] of Object.entries((stored && stored[tier]) || {})) {
      if (key === "aiWholeProject") merged[tier][key] = Boolean(value);
      else if (QUOTA_LIMITS[key] && Number.isFinite(Number(value))) {
        const [lo, hi] = QUOTA_LIMITS[key];
        merged[tier][key] = Math.min(hi, Math.max(lo, Math.round(Number(value))));
      }
    }
  }
  return merged;
}

// ------------------------------------------------------------------ plans

const PRO_STATUSES = new Set(["active", "trialing", "past_due"]);

// VIP = an active Stripe subscription, an unexpired VIP code redemption, an
// admin grant, or an admin account. Existing billing tables are only read.
export async function resolvePlan(db, userId, isAdmin = false) {
  const t = Date.now();
  const [billing, promo, grant] = await Promise.all([
    db.prepare("SELECT status, current_period_end, cancel_at_period_end FROM billing_accounts WHERE user_id = ?1").bind(userId).first().catch(() => null),
    db.prepare("SELECT expires_at, is_permanent FROM promo_redemptions WHERE user_id = ?1").bind(userId).first().catch(() => null),
    db.prepare("SELECT expires_at, note FROM vip_grants WHERE user_id = ?1").bind(userId).first().catch(() => null),
  ]);
  const sources = [];
  if (billing && PRO_STATUSES.has(String(billing.status))) sources.push("subscription");
  if (promo && (Number(promo.is_permanent) === 1 || Number(promo.expires_at) > t)) sources.push("vip_code");
  if (grant && (!grant.expires_at || Number(grant.expires_at) > t)) sources.push("admin_grant");
  if (isAdmin) sources.push("staff");
  const quotas = await getQuotas(db);
  const vip = sources.length > 0;
  return {
    vip,
    tier: vip ? "vip" : "free",
    sources,
    subscriptionStatus: billing ? String(billing.status) : "none",
    currentPeriodEnd: billing?.current_period_end ? Number(billing.current_period_end) : null,
    cancelAtPeriodEnd: Boolean(Number(billing?.cancel_at_period_end || 0)),
    promoExpiresAt: promo && Number(promo.is_permanent) !== 1 ? Number(promo.expires_at) : null,
    grantExpiresAt: grant?.expires_at ? Number(grant.expires_at) : null,
    quotas: quotas[vip ? "vip" : "free"],
  };
}

// Admins can switch a feature off (or limit it to VIP / staff) from
// /admin/platform without a deploy. Staff always keep access.
export async function requireFlag(db, name, viewer, label) {
  if (viewer?.admin) return;
  if (!(await flagEnabled(db, name, viewer))) fail(503, `${label} is paused right now. Please try again later.`, "feature_paused", { flag: name });
}

export function requireVip(viewer, feature) {
  if (!viewer.vip) fail(403, `${feature} is a DigitBox VIP feature.`, "vip_required", { feature });
}

// ------------------------------------------------------------------ flags

export const FLAG_DEFAULTS = {
  studio_ai: { enabled: true, audience: "all" },
  community_posting: { enabled: true, audience: "all" },
  studio_publishing: { enabled: true, audience: "all" },
};

export async function flagEnabled(db, name, viewer) {
  const flag = await getConfig(db, "flag." + name, FLAG_DEFAULTS[name] || null);
  if (!flag || !flag.enabled) return false;
  if (flag.audience === "admin") return Boolean(viewer?.admin);
  if (flag.audience === "vip") return Boolean(viewer?.vip);
  return true;
}

// ------------------------------------------------------------------ rate limits

// Fixed-window counter shared across isolates via D1. Throws 429.
export async function rateLimit(db, key, limit, windowMs, message = "You're doing that too often. Please wait a moment.") {
  const t = Date.now();
  const hashed = await sha256Hex("rl:" + key);
  const row = await db
    .prepare(
      "INSERT INTO platform_rate_limits (key, count, reset_at) VALUES (?1, 1, ?2) " +
        "ON CONFLICT(key) DO UPDATE SET count = CASE WHEN platform_rate_limits.reset_at <= ?3 THEN 1 ELSE platform_rate_limits.count + 1 END, " +
        "reset_at = CASE WHEN platform_rate_limits.reset_at <= ?3 THEN ?2 ELSE platform_rate_limits.reset_at END RETURNING count, reset_at"
    )
    .bind(hashed, t + windowMs, t)
    .first();
  if (row && Number(row.count) > limit) {
    fail(429, message, "rate_limited", { retryAfter: Math.max(1, Math.ceil((Number(row.reset_at) - t) / 1000)) });
  }
  // Opportunistic cleanup, about 1% of calls.
  if (Math.random() < 0.01) await db.prepare("DELETE FROM platform_rate_limits WHERE reset_at <= ?1").bind(t).run().catch(() => {});
}

export function clientIp(request) {
  // Set by Cloudflare's edge; X-Forwarded-For is never trusted.
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

// ------------------------------------------------------------------ audit

export async function audit(db, actorId, action, targetType, targetId, details) {
  await db
    .prepare("INSERT INTO audit_log (id, actor_id, action, target_type, target_id, details, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(newId("a_"), actorId || null, action, targetType || null, targetId || null, details ? JSON.stringify(details).slice(0, 4000) : null, Date.now())
    .run()
    .catch((error) => console.error("audit write failed", error?.message));
}

// ------------------------------------------------------------------ routing

// routes: [[method, "/posts/:id", handler]]; handler(ctx) -> Response | data.
export function router(prefix, routes) {
  const compiled = routes.map(([method, pattern, handler]) => {
    const keys = [];
    const source = pattern.replace(/:([a-zA-Z]+)/g, (_, key) => { keys.push(key); return "([^/]+)"; });
    return { method, regex: new RegExp("^" + source + "/?$"), keys, handler };
  });
  return async function handle(request, env) {
    try {
      const url = new URL(request.url);
      if (!url.pathname.startsWith(prefix)) fail(404, "Not found.", "not_found");
      const path = url.pathname.slice(prefix.length) || "/";
      let methodMismatch = false;
      for (const route of compiled) {
        const match = route.regex.exec(path);
        if (!match) continue;
        if (route.method !== request.method) { methodMismatch = true; continue; }
        const params = {};
        route.keys.forEach((key, index) => {
          try { params[key] = decodeURIComponent(match[index + 1]); } catch { fail(400, "Invalid path.", "bad_path"); }
        });
        const result = await route.handler({ request, env, url, params, query: url.searchParams });
        return result instanceof Response ? result : json(result ?? { ok: true });
      }
      if (methodMismatch) fail(405, "Method not allowed.", "method_not_allowed");
      fail(404, "Not found.", "not_found");
    } catch (error) {
      return errorResponse(error);
    }
  };
}

// Public author card for a user id list: names only, never emails.
export async function authorCards(db, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return {};
  const placeholders = unique.map((_, i) => "?" + (i + 1)).join(",");
  const { results } = await db
    .prepare(`SELECT u.id, u.display_name, p.show_vip_badge, p.profile_public, p.theme FROM users u LEFT JOIN member_profiles p ON p.user_id = u.id WHERE u.id IN (${placeholders})`)
    .bind(...unique)
    .all();
  const vipIds = new Set();
  await Promise.all(
    (results || []).map(async (row) => {
      if (Number(row.show_vip_badge ?? 1) !== 1) return;
      const plan = await resolvePlan(db, String(row.id)).catch(() => null);
      if (plan?.vip && plan.sources.some((s) => s !== "staff")) vipIds.add(String(row.id));
    })
  );
  const cards = {};
  for (const row of results || []) {
    const id = String(row.id);
    const theme = safeJson(row.theme || "{}", {});
    cards[id] = {
      id,
      name: String(row.display_name || "").trim() || "DigitBox member",
      vip: vipIds.has(id),
      accent: vipIds.has(id) && /^#[0-9a-f]{6}$/i.test(theme.accent || "") ? theme.accent : null,
      profilePublic: Number(row.profile_public || 0) === 1,
    };
  }
  return cards;
}
