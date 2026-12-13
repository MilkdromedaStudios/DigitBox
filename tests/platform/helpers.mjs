// Test harness: a D1-compatible wrapper over real SQLite (node:sqlite), an
// in-memory R2 stand-in, and helpers to create accounts and call handlers.
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";

export class D1 {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
  }
  prepare(sql) {
    const db = this.sqlite;
    let values = [];
    const execute = (method) => {
      const args = [];
      const normalized = sql.replace(/\?(\d+)/g, (_, n) => {
        const v = values[Number(n) - 1];
        args.push(v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v);
        return "?";
      });
      return db.prepare(normalized)[method](...args);
    };
    const statement = {
      bind(...args) { values = args; return statement; },
      async first() { return execute("get") || null; },
      async all() { return { results: execute("all") }; },
      async run() { const meta = execute("run"); return { success: true, meta: { changes: Number(meta.changes) } }; },
      _run() { const meta = execute("run"); return { success: true, meta: { changes: Number(meta.changes) } }; },
    };
    return statement;
  }
  async batch(statements) {
    this.sqlite.exec("BEGIN");
    try {
      const out = statements.map((s) => s._run());
      this.sqlite.exec("COMMIT");
      return out;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
}

export class MemoryR2 {
  constructor() { this.objects = new Map(); }
  async put(key, bytes, options) { this.objects.set(key, { bytes: new Uint8Array(bytes), contentType: options?.httpMetadata?.contentType }); }
  async get(key) {
    const o = this.objects.get(key);
    return o ? { arrayBuffer: async () => o.bytes.buffer.slice(o.bytes.byteOffset, o.bytes.byteOffset + o.bytes.byteLength), httpMetadata: { contentType: o.contentType } } : null;
  }
  async head(key) { return this.objects.has(key) ? {} : null; }
  async delete(keys) { for (const k of [].concat(keys)) this.objects.delete(k); }
  async list() { return { objects: [...this.objects.keys()].map((key) => ({ key })) }; }
}

export function createEnv(extra = {}) {
  const db = new D1();
  db.sqlite.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, display_name TEXT NOT NULL, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE auth_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE billing_accounts (user_id TEXT PRIMARY KEY, stripe_customer_id TEXT, stripe_subscription_id TEXT, stripe_price_id TEXT, status TEXT, cancel_at_period_end INTEGER, current_period_end INTEGER, updated_at INTEGER);
    CREATE TABLE promo_redemptions (user_id TEXT PRIMARY KEY, code_hash TEXT, redeemed_at INTEGER, expires_at INTEGER, is_permanent INTEGER DEFAULT 0);
    CREATE TABLE deepforge_config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  return { DB: db, OWNER_USER_ID: "owner_admin_1", ...extra };
}

let counter = 0;
export function createUser(env, { id, name, vip = false, ageGroup = null } = {}) {
  counter += 1;
  const userId = id || "user_" + counter + "_" + randomBytes(3).toString("hex");
  const token = randomBytes(32).toString("hex");
  const db = env.DB.sqlite;
  db.prepare("INSERT INTO users (id, email, display_name, password_hash, password_salt, created_at) VALUES (?, ?, ?, 'x', 'y', ?)").run(userId, userId + "@example.com", name || "Player " + counter, Date.now());
  db.prepare("INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(createHash("sha256").update(token).digest("hex"), userId, Date.now(), Date.now() + 86400000);
  if (vip) db.prepare("INSERT INTO billing_accounts (user_id, status) VALUES (?, 'active')").run(userId);
  return { id: userId, token, ageGroup };
}

export async function setAge(env, user, group) {
  const { handleCommunity } = await import("../../lib/platform/community.mjs");
  const year = new Date().getUTCFullYear() - { adult: 30, teen: 15, under13: 9 }[group];
  const response = await handleCommunity(req("PUT", "/api/community/me", { birthYear: year }, user), env);
  if (response.status !== 200) throw new Error("setAge failed " + response.status + " " + (await response.text()));
}

export function req(method, path, body, user, headers = {}) {
  const init = { method, headers: { "CF-Connecting-IP": "203.0.113.7", ...headers } };
  if (user) init.headers.Authorization = "Bearer " + user.token;
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    init.headers["Content-Type"] = "application/json";
  }
  return new Request("https://digitbox.dev" + path, init);
}

export async function call(handler, env, method, path, body, user, headers) {
  const response = await handler(req(method, path, body, user, headers), env);
  const type = response.headers.get("Content-Type") || "";
  const data = type.includes("json") ? await response.json() : await response.text();
  return { status: response.status, data, headers: response.headers };
}
