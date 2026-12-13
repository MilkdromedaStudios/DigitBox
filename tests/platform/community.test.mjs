import test from "node:test";
import assert from "node:assert/strict";
import { call, createEnv, createUser, setAge } from "./helpers.mjs";
import { handleCommunity } from "../../lib/platform/community.mjs";
import { handleAdmin } from "../../lib/platform/admin.mjs";
import { ageGroupFromBirthYear } from "../../lib/platform/community.mjs";

const C = (env, ...args) => call(handleCommunity, env, ...args);
const A = (env, ...args) => call(handleAdmin, env, ...args);

test("age groups round down so a child is never classed older", () => {
  assert.equal(ageGroupFromBirthYear(2013, 2026), "under13");
  assert.equal(ageGroupFromBirthYear(2012, 2026), "teen");
  assert.equal(ageGroupFromBirthYear(2008, 2026), "teen");
  assert.equal(ageGroupFromBirthYear(2007, 2026), "adult");
  assert.throws(() => ageGroupFromBirthYear(1800, 2026));
});

test("posting requires sign-in and a confirmed age; under-13 accounts are read-only", async () => {
  const env = createEnv();
  const kid = createUser(env);
  assert.equal((await C(env, "POST", "/api/community/posts", { title: "Hello", body: "Hi" })).status, 401);
  assert.equal((await C(env, "POST", "/api/community/posts", { title: "Hello", body: "Hi" }, kid)).data.code, "age_required");
  await setAge(env, kid, "under13");
  const r = await C(env, "POST", "/api/community/posts", { title: "Hello", body: "Hi" }, kid);
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "age_restricted");
  // Age can't be changed afterwards by the member.
  const again = await C(env, "PUT", "/api/community/me", { birthYear: 1990 }, kid);
  assert.equal(again.data.code, "age_locked");
  // Under-13 profiles are forced private.
  const prof = await C(env, "PUT", "/api/community/me", { profilePublic: true, bio: "hi" }, kid);
  assert.equal(prof.data.profile.profilePublic, false);
  assert.equal(prof.data.profile.bio, "");
});

test("teens can't post contact details; blocked terms are rejected; text is cleaned", async () => {
  const env = createEnv();
  const teen = createUser(env);
  await setAge(env, teen, "teen");
  const contact = await C(env, "POST", "/api/community/posts", { title: "Add me", body: "email me at kid@example.com" }, teen);
  assert.equal(contact.data.code, "contact_info");
  const blocked = await C(env, "POST", "/api/community/posts", { title: "Rude", body: "kys" }, teen);
  assert.equal(blocked.data.code, "blocked_content");
  const ok = await C(env, "POST", "/api/community/posts", { title: "  My  first‮ game ", body: "Line one\r\nLine two" }, teen);
  assert.equal(ok.status, 201);
  assert.equal(ok.data.post.title, "My first game");
  assert.equal(ok.data.post.body, "Line one\nLine two");
  assert.equal(ok.data.post.author.email, undefined, "emails are never exposed");
});

test("feed, likes, comments, reports, deletion rights and announcements", async () => {
  const env = createEnv();
  const alice = createUser(env, { name: "Alice" });
  const bob = createUser(env, { name: "Bob" });
  await setAge(env, alice, "adult");
  await setAge(env, bob, "adult");
  const post = (await C(env, "POST", "/api/community/posts", { title: "Showcase", body: "Look", kind: "showcase" }, alice)).data.post;
  assert.equal((await C(env, "POST", "/api/community/posts", { title: "News!", body: "x", kind: "announcement" }, alice)).data.code, "not_admin");

  const like = await C(env, "POST", `/api/community/posts/${post.id}/like`, {}, bob);
  assert.deepEqual(like.data, { liked: true, likeCount: 1 });
  const unlike = await C(env, "POST", `/api/community/posts/${post.id}/like`, {}, bob);
  assert.deepEqual(unlike.data, { liked: false, likeCount: 0 });

  const comment = await C(env, "POST", `/api/community/posts/${post.id}/comments`, { body: "Nice!" }, bob);
  assert.equal(comment.status, 201);
  const detail = await C(env, "GET", `/api/community/posts/${post.id}`);
  assert.equal(detail.data.post.commentCount, 1);
  assert.equal(detail.data.comments[0].author.name, "Bob");

  assert.equal((await C(env, "DELETE", `/api/community/posts/${post.id}`, undefined, bob)).status, 403);
  const report = await C(env, "POST", "/api/community/reports", { targetType: "post", targetId: post.id, reason: "spam" }, bob);
  assert.equal(report.status, 201);
  const dup = await C(env, "POST", "/api/community/reports", { targetType: "post", targetId: post.id, reason: "spam" }, bob);
  assert.equal(dup.data.duplicate, true);

  const feed = await C(env, "GET", "/api/community/feed");
  assert.equal(feed.data.posts.length, 1);
  assert.equal(feed.data.viewer, null);

  // Admin moderation hides it from the feed and resolves the report.
  const admin = createUser(env, { id: "owner_admin_1" });
  const reports = await A(env, "GET", "/api/platform-admin/reports", undefined, admin);
  assert.equal(reports.data.reports.length, 1);
  assert.equal((await A(env, "GET", "/api/platform-admin/reports", undefined, bob)).status, 403);
  await A(env, "POST", `/api/platform-admin/reports/${report.data.id}`, { action: "remove" }, admin);
  assert.equal((await C(env, "GET", "/api/community/feed")).data.posts.length, 0);
  const audit = await A(env, "GET", "/api/platform-admin/audit", undefined, admin);
  assert.ok(audit.data.entries.some((e) => e.action === "moderation.remove"));
});

test("suspension, feature flags and rate limits are enforced server-side", async () => {
  const env = createEnv();
  const admin = createUser(env, { id: "owner_admin_1" });
  const user = createUser(env);
  await setAge(env, user, "adult");
  await A(env, "PUT", "/api/platform-admin/flags/community_posting", { enabled: false }, admin);
  assert.equal((await C(env, "POST", "/api/community/posts", { title: "Hello", body: "x" }, user)).data.code, "feature_paused");
  await A(env, "PUT", "/api/platform-admin/flags/community_posting", { enabled: true }, admin);
  for (let i = 0; i < 5; i += 1) assert.equal((await C(env, "POST", "/api/community/posts", { title: "Post " + i, body: "x" }, user)).status, 201);
  const limited = await C(env, "POST", "/api/community/posts", { title: "Post 6", body: "x" }, user);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("Retry-After")) > 0);
  await A(env, "POST", `/api/platform-admin/users/${user.id}/suspend`, { days: 3, reason: "spam" }, admin);
  assert.equal((await C(env, "POST", `/api/community/follow/${admin.id}`, {}, user)).data.code, "suspended");
});

test("VIP-only profile themes and collection quotas", async () => {
  const env = createEnv();
  const free = createUser(env);
  const vip = createUser(env, { vip: true });
  assert.equal((await C(env, "PUT", "/api/community/me", { theme: { accent: "#ff0000" } }, free)).data.code, "vip_required");
  assert.equal((await C(env, "PUT", "/api/community/me", { theme: { accent: "#ff0000", banner: "Hi" } }, vip)).status, 200);
  for (let i = 0; i < 3; i += 1) assert.equal((await C(env, "POST", "/api/community/collections", { name: "C" + i }, free)).status, 201);
  assert.equal((await C(env, "POST", "/api/community/collections", { name: "C4" }, free)).data.code, "quota_collections");
});
