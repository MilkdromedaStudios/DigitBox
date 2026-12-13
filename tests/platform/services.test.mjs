import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { call, createEnv, createUser, MemoryR2, setAge } from "./helpers.mjs";
import { MIGRATIONS, migrationSql, ensurePlatformSchema } from "../../lib/platform/schema.mjs";
import { handleStudio } from "../../lib/platform/studio.mjs";
import { handleSupport } from "../../lib/platform/support.mjs";
import { handleVip } from "../../lib/platform/vip.mjs";
import { handleAdmin } from "../../lib/platform/admin.mjs";
import { handleCommunity } from "../../lib/platform/community.mjs";
import worker from "../../cloudflare/deepforge-worker/src/index.js";
import { D1 } from "./helpers.mjs";

const S = (env, ...a) => call(handleStudio, env, ...a);

test("the wrangler migration file matches the runtime schema and applies cleanly twice", async () => {
  for (const m of MIGRATIONS) {
    const onDisk = readFileSync(new URL(`../../cloudflare/migrations/${m.name}.sql`, import.meta.url), "utf8");
    assert.equal(onDisk, migrationSql(m), "run: node scripts/platform-migrations.mjs");
    const db = new D1();
    db.sqlite.exec(onDisk);
    db.sqlite.exec(onDisk);
    await ensurePlatformSchema(db); // recorded by the SQL file: no-op
    const tables = db.sqlite.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").get().n;
    assert.ok(tables >= 30);
  }
});

function fakeAi({ fail = false, reply } = {}) {
  const calls = [];
  return {
    calls,
    aiConfigured: () => true,
    findModel: (id) => ({ id, label: id === "pro" ? "Pro model" : "Fast model", model: id }),
    completeOnce: async (model, system, messages) => {
      calls.push({ model: model.id, content: messages[0].content });
      if (fail) throw { status: 429, code: "provider_busy", message: "busy" };
      return { text: reply || JSON.stringify({ summary: "Added a reset button.", files: [{ path: "game.js", content: "// new" }, { path: "../evil.js", content: "x" }], deletes: [] }) };
    },
  };
}

test("Studio AI: proposals only, credit accounting, refunds and VIP-only modes", async () => {
  const ai = fakeAi();
  const env = createEnv({ __studioAiProvider: ai });
  const user = createUser(env);
  const project = (await S(env, "POST", "/api/studio/projects", { name: "AI test" }, user)).data.project;
  const r = await S(env, "POST", `/api/studio/projects/${project.id}/ai`, { mode: "edit", prompt: "Add a reset button", path: "game.js" }, user);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.files.map((f) => f.path), ["game.js"], "unsafe paths in model output are dropped");
  assert.deepEqual(r.data.contextFiles, ["game.js"], "free plan sends only the open file");
  assert.equal(r.data.credits.spent, 1);
  assert.equal(ai.calls[0].model, "fast");
  // Nothing was written: proposals must be applied explicitly.
  assert.match((await S(env, "GET", `/api/studio/projects/${project.id}/file?path=game.js`, undefined, user)).data.content, /DigitBox.save/);
  for (const mode of ["project", "debug", "generate"]) {
    assert.equal((await S(env, "POST", `/api/studio/projects/${project.id}/ai`, { mode, prompt: "x" }, user)).data.code, "vip_required");
  }

  const failing = createEnv({ __studioAiProvider: fakeAi({ fail: true }) });
  const u2 = createUser(failing);
  const p2 = (await S(failing, "POST", "/api/studio/projects", { name: "x" }, u2)).data.project;
  assert.equal((await S(failing, "POST", `/api/studio/projects/${p2.id}/ai`, { mode: "edit", prompt: "x" }, u2)).status, 429);
  const status = await call(handleVip, failing, "GET", "/api/vip/status", undefined, u2);
  assert.equal(status.data.usage.aiCredits, 0, "failed requests are refunded");

  const vipAi = fakeAi();
  const venv = createEnv({ __studioAiProvider: vipAi });
  const vip = createUser(venv, { vip: true });
  const vp = (await S(venv, "POST", "/api/studio/projects", { name: "v" }, vip)).data.project;
  const vr = await S(venv, "POST", `/api/studio/projects/${vp.id}/ai`, { mode: "debug", errors: ["TypeError: x is undefined"] }, vip);
  assert.equal(vr.status, 200);
  assert.equal(vipAi.calls[0].model, "pro");
  assert.equal(vr.data.contextFiles.length, 3, "VIP debug reads the whole project");
  assert.match(vipAi.calls[0].content, /TypeError/);

  // Monthly credit limit.
  const admin = createUser(env, { id: "owner_admin_1" });
  await call(handleAdmin, env, "PUT", "/api/platform-admin/config/quotas", { free: { aiCreditsMonthly: 1 } }, admin);
  assert.equal((await S(env, "POST", `/api/studio/projects/${project.id}/ai`, { mode: "edit", prompt: "more" }, user)).data.code, "ai_credits");
});

test("support tickets: guests need an email, VIP is prioritized, privacy between users, staff replies", async () => {
  const env = createEnv({ SUPPORT_INBOX_EMAIL: "staff@example.com" });
  const T = (...a) => call(handleSupport, env, ...a);
  assert.equal((await T("POST", "/api/support/tickets", { category: "bug", subject: "Broken", message: "It is broken badly" })).data.code, "invalid_email");
  const guest = await T("POST", "/api/support/tickets", { category: "bug", subject: "Broken", message: "It is broken badly", email: "guest@example.com" });
  assert.equal(guest.status, 201);
  assert.equal(guest.data.email.receipt, "no_provider", "no email provider: recorded, not claimed as sent");

  const vip = createUser(env, { vip: true });
  const other = createUser(env);
  const t = await T("POST", "/api/support/tickets", { category: "account", subject: "Help me", message: "I need help with my account" }, vip);
  assert.equal(t.data.ticket.priority, "high");
  assert.equal((await T("GET", `/api/support/tickets/${t.data.ticket.id}`, undefined, other)).status, 404);
  assert.equal((await T("GET", "/api/support/tickets", undefined, vip)).data.tickets.length, 1);

  const admin = createUser(env, { id: "owner_admin_1" });
  const queue = await call(handleAdmin, env, "GET", "/api/platform-admin/tickets", undefined, admin);
  assert.equal(queue.data.tickets[0].priority, "high", "VIP tickets sort first");
  const reply = await T("POST", `/api/support/tickets/${t.data.ticket.id}/messages`, { message: "Fixed it for you.", status: "resolved" }, admin);
  assert.equal(reply.data.status, "resolved");
  const view = await T("GET", `/api/support/tickets/${t.data.ticket.id}`, undefined, vip);
  assert.equal(view.data.messages.at(-1).author, "staff");
  assert.equal(view.data.ticket.email, undefined, "members don't get staff-only fields");
  const outbox = await call(handleAdmin, env, "GET", "/api/platform-admin/email", undefined, admin);
  assert.ok(outbox.data.emails.length >= 3);
  assert.ok(outbox.data.emails.every((e) => e.status === "no_provider"));
  const faq = await T("GET", "/api/support/faq?q=cancel subscription");
  assert.equal(faq.data.results[0].id, "vip-cancel");
});

test("VIP status reflects subscriptions, codes, admin grants and admin quota changes", async () => {
  const env = createEnv();
  const user = createUser(env);
  const admin = createUser(env, { id: "owner_admin_1" });
  const V = () => call(handleVip, env, "GET", "/api/vip/status", undefined, user);
  assert.equal((await V()).data.membership.vip, false);
  assert.equal((await V()).data.quotas.maxProjects, 5);
  env.DB.sqlite.prepare("INSERT INTO promo_redemptions (user_id, expires_at) VALUES (?, ?)").run(user.id, Date.now() + 1000000);
  assert.deepEqual((await V()).data.membership.sources, ["vip_code"]);
  env.DB.sqlite.prepare("DELETE FROM promo_redemptions").run();
  await call(handleAdmin, env, "POST", `/api/platform-admin/users/${user.id}/vip`, { days: 30, note: "contest winner" }, admin);
  const s = (await V()).data;
  assert.equal(s.membership.vip, true);
  assert.deepEqual(s.membership.sources, ["admin_grant"]);
  await call(handleAdmin, env, "PUT", "/api/platform-admin/config/quotas", { vip: { maxProjects: 99, storageBytes: 1 } }, admin);
  const q = (await V()).data.quotas;
  assert.equal(q.maxProjects, 99);
  assert.equal(q.storageBytes, 1024 * 1024, "quotas are clamped to safe bounds");
  await call(handleAdmin, env, "POST", `/api/platform-admin/users/${user.id}/vip`, { grant: false }, admin);
  assert.equal((await V()).data.membership.vip, false);
  assert.equal((await call(handleAdmin, env, "GET", "/api/platform-admin/overview", undefined, user)).status, 403);
  const overview = await call(handleAdmin, env, "GET", "/api/platform-admin/overview", undefined, admin);
  assert.equal(overview.data.health.schemaVersion, 1);
});

test("deleting an account removes its Studio files, posts and tickets", async () => {
  const env = createEnv({ STUDIO_BUCKET: new MemoryR2() });
  // The /v1 worker creates the rest of its schema itself.
  const salt = "a".repeat(32);
  const { passwordHash } = await import("../../lib/accountSecurity.js");
  const user = createUser(env);
  env.DB.sqlite.prepare("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?").run(await passwordHash("hunter22hunter", salt), salt, user.id);
  await setAge(env, user, "adult");
  await S(env, "POST", "/api/studio/projects", { name: "Mine" }, user);
  await call(handleCommunity, env, "POST", "/api/community/posts", { title: "Hello there", body: "hi" }, user);
  await call(handleSupport, env, "POST", "/api/support/tickets", { category: "other", subject: "Question", message: "A question for you" }, user);
  assert.ok(env.STUDIO_BUCKET.objects.size > 0);
  const response = await worker.fetch(new Request("https://digitbox.dev/v1/auth/account", { method: "DELETE", headers: { Authorization: "Bearer " + user.token, "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.1" }, body: JSON.stringify({ password: "hunter22hunter" }) }), env);
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(env.STUDIO_BUCKET.objects.size, 0);
  for (const table of ["studio_projects", "studio_files", "community_posts", "support_tickets", "member_profiles", "studio_blobs"]) {
    assert.equal(env.DB.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
  }
});
