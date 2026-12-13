import test from "node:test";
import assert from "node:assert/strict";
import { call, createEnv, createUser, MemoryR2, req, setAge } from "./helpers.mjs";
import { handleStudio } from "../../lib/platform/studio.mjs";
import { handlePlay } from "../../lib/platform/play.mjs";
import { handleCommunity } from "../../lib/platform/community.mjs";
import { handleAdmin } from "../../lib/platform/admin.mjs";

const S = (env, ...args) => call(handleStudio, env, ...args);
const P = (env, ...args) => call(handlePlay, env, ...args);

async function newProject(env, user, template = "blank", name = "My game") {
  const r = await S(env, "POST", "/api/studio/projects", { name, template }, user);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.project;
}

test("projects start from templates; premium templates and project counts follow the plan", async () => {
  const env = createEnv({ STUDIO_BUCKET: new MemoryR2() });
  const user = createUser(env);
  const project = await newProject(env, user);
  const detail = await S(env, "GET", `/api/studio/projects/${project.id}`, undefined, user);
  assert.deepEqual(detail.data.files.map((f) => f.path), ["game.js", "index.html", "style.css"]);
  assert.equal((await S(env, "POST", "/api/studio/projects", { name: "Maze", template: "topdown" }, user)).data.code, "vip_required");
  for (let i = 0; i < 4; i += 1) await newProject(env, user, "canvas", "P" + i);
  assert.equal((await S(env, "POST", "/api/studio/projects", { name: "Sixth" }, user)).data.code, "quota_projects");
  const vip = createUser(env, { vip: true });
  assert.equal((await S(env, "POST", "/api/studio/projects", { name: "Maze", template: "topdown" }, vip)).status, 201);
  // Files are content-addressed under the owner's own prefix in R2.
  const keys = [...env.STUDIO_BUCKET.objects.keys()];
  assert.ok(keys.length > 0 && keys.every((k) => /^u\/user_[^/]+\/b\/[a-f0-9]{64}$/.test(k)));
});

test("other accounts can't see or edit a project; collaborators can within their role", async () => {
  const env = createEnv();
  const owner = createUser(env);
  const stranger = createUser(env);
  const helper = createUser(env);
  const project = await newProject(env, owner);
  assert.equal((await S(env, "GET", `/api/studio/projects/${project.id}`, undefined, stranger)).status, 404);
  assert.equal((await S(env, "PUT", `/api/studio/projects/${project.id}/file`, { path: "a.js", content: "x" }, stranger)).status, 404);
  assert.equal((await S(env, "GET", `/api/studio/projects/${project.id}`)).status, 401);
  await S(env, "POST", `/api/studio/projects/${project.id}/collaborators`, { userId: helper.id, role: "viewer" }, owner);
  assert.equal((await S(env, "GET", `/api/studio/projects/${project.id}/file?path=index.html`, undefined, helper)).status, 200);
  assert.equal((await S(env, "PUT", `/api/studio/projects/${project.id}/file`, { path: "a.js", content: "x" }, helper)).data.code, "forbidden");
  // Free plan: one collaborator per project.
  assert.equal((await S(env, "POST", `/api/studio/projects/${project.id}/collaborators`, { userId: stranger.id }, owner)).data.code, "quota_collaborators");
  assert.equal((await S(env, "POST", `/api/studio/projects/${project.id}/publish`, { title: "Nope" }, helper)).data.code, "forbidden");
});

test("uploads are validated: paths, types, real content, size and storage quotas", async () => {
  const env = createEnv();
  const user = createUser(env);
  const project = await newProject(env, user);
  const put = (body) => S(env, "PUT", `/api/studio/projects/${project.id}/file`, body, user);
  for (const path of ["../secret.js", "a/../../b.js", ".env", "x/.hidden.js", "evil.exe", "a\\..\\..\\b.js"]) {
    const r = await put({ path, content: "x" });
    assert.ok(r.status === 400 || r.status === 415, path + " -> " + r.status);
  }
  // Absolute paths are made project-relative, never outside the project.
  assert.equal((await put({ path: "/etc/passwd.txt", content: "x" })).data.file.path, "etc/passwd.txt");
  assert.equal((await put({ path: "fake.png", content: "<script>alert(1)</script>" })).data.code, "content_mismatch");
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64");
  assert.equal((await put({ path: "img/sprite.png", base64: png })).status, 200);
  const big = "x".repeat(5 * 1024 * 1024 + 10);
  assert.equal((await put({ path: "big.txt", content: big })).data.code, "upload_too_large");
  // Lower the free storage quota, then exceed it.
  const admin = createUser(env, { id: "owner_admin_1" });
  await call(handleAdmin, env, "PUT", "/api/platform-admin/config/quotas", { free: { storageBytes: 1024 * 1024 } }, admin);
  assert.equal((await put({ path: "data.json", content: JSON.stringify({ a: "y".repeat(1024 * 1024) }) })).data.code, "storage_quota");
});

test("publishing creates an immutable build: draft edits never reach the live game", async () => {
  const env = createEnv({ STUDIO_BUCKET: new MemoryR2() });
  const user = createUser(env);
  await setAge(env, user, "adult");
  const project = await newProject(env, user);
  const pub = await S(env, "POST", `/api/studio/projects/${project.id}/publish`, { title: "Clicker Hero", slug: "clicker-hero", notes: "v1" }, user);
  assert.equal(pub.status, 201, JSON.stringify(pub.data));
  assert.equal(pub.data.game.url, "/play/clicker-hero");
  assert.ok(pub.data.announcementPostId, "first public release is announced in Community");

  const game = await P(env, "GET", "/api/play/games/clicker-hero");
  const runPath = new URL(game.data.game.runUrl, "https://digitbox.dev").pathname;
  const live1 = await handlePlay(req("GET", runPath), env);
  assert.equal(live1.status, 200);
  const csp = live1.headers.get("Content-Security-Policy");
  assert.match(csp, /^sandbox allow-scripts/);
  assert.doesNotMatch(csp, /allow-same-origin/);
  assert.equal(live1.headers.get("X-Content-Type-Options"), "nosniff");
  const html1 = await live1.text();
  assert.match(html1, /My DigitBox game/);

  // Break the draft: the live build must not change.
  await S(env, "PUT", `/api/studio/projects/${project.id}/file`, { path: "index.html", content: "<h1>BROKEN WIP</h1>" }, user);
  const live2 = await (await handlePlay(req("GET", runPath), env)).text();
  assert.equal(live2, html1);

  // Preview shows the draft, via a token that is not the sign-in token.
  const preview = await S(env, "POST", `/api/studio/projects/${project.id}/preview`, {}, user);
  assert.ok(!preview.data.url.includes(user.token));
  const draft = await handlePlay(req("GET", preview.data.url), env);
  assert.equal(await draft.text(), "<h1>BROKEN WIP</h1>");
  assert.doesNotMatch(draft.headers.get("Content-Security-Policy"), /allow-same-origin/);
  assert.equal((await handlePlay(req("GET", "/api/play/preview/" + "0".repeat(48) + "/index.html"), env)).status, 410);

  // Publish v2, then roll back to v1.
  const pub2 = await S(env, "POST", `/api/studio/projects/${project.id}/publish`, { notes: "v2" }, user);
  const run2 = new URL((await P(env, "GET", "/api/play/games/clicker-hero")).data.game.runUrl, "https://x").pathname;
  assert.equal(await (await handlePlay(req("GET", run2), env)).text(), "<h1>BROKEN WIP</h1>");
  assert.equal((await handlePlay(req("GET", runPath), env)).status, 404, "superseded builds are no longer served");
  await S(env, "POST", `/api/studio/projects/${project.id}/rollback`, { buildId: pub.data.buildId }, user);
  assert.equal(await (await handlePlay(req("GET", runPath), env)).text(), html1);
  assert.notEqual(pub2.data.buildId, pub.data.buildId);

  // Unpublish hides it everywhere.
  await S(env, "POST", `/api/studio/projects/${project.id}/unpublish`, {}, user);
  assert.equal((await P(env, "GET", "/api/play/games/clicker-hero")).status, 404);
  assert.equal((await handlePlay(req("GET", runPath), env)).status, 404);
});

test("versions restore, VIP branching, scheduled releases and test links", async () => {
  const env = createEnv();
  const free = createUser(env);
  const vip = createUser(env, { vip: true });
  const project = await newProject(env, free);
  const v = await S(env, "POST", `/api/studio/projects/${project.id}/versions`, { label: "Good" }, free);
  await S(env, "PUT", `/api/studio/projects/${project.id}/file`, { path: "game.js", content: "oops" }, free);
  await S(env, "POST", `/api/studio/projects/${project.id}/versions/${v.data.version.id}/restore`, {}, free);
  const file = await S(env, "GET", `/api/studio/projects/${project.id}/file?path=game.js`, undefined, free);
  assert.match(file.data.content, /DigitBox.save/);
  const versions = await S(env, "GET", `/api/studio/projects/${project.id}/versions`, undefined, free);
  assert.ok(versions.data.versions.some((x) => x.kind === "restore"), "a restore point is kept before restoring");
  assert.equal((await S(env, "POST", `/api/studio/projects/${project.id}/versions/${v.data.version.id}/branch`, {}, free)).data.code, "vip_required");

  const future = new Date(Date.now() + 3600000).toISOString();
  assert.equal((await S(env, "POST", `/api/studio/projects/${project.id}/publish`, { slug: "later-game", scheduledAt: future }, free)).data.code, "vip_required");

  const vp = await newProject(env, vip, "platformer", "Hopper");
  const branch = await S(env, "POST", `/api/studio/projects/${vp.id}/versions/${(await S(env, "GET", `/api/studio/projects/${vp.id}/versions`, undefined, vip)).data.versions[0].id}/branch`, { name: "Hopper B" }, vip);
  assert.equal(branch.status, 201);
  assert.equal((await S(env, "GET", `/api/studio/projects/${branch.data.project.id}`, undefined, vip)).data.files.length, 2);

  const sched = await S(env, "POST", `/api/studio/projects/${vp.id}/publish`, { slug: "hopper", scheduledAt: future }, vip);
  assert.equal(sched.status, 201);
  assert.equal((await P(env, "GET", "/api/play/games/hopper")).status, 404, "not live before its time");
  env.DB.sqlite.prepare("UPDATE studio_games SET scheduled_at = ? WHERE slug = 'hopper'").run(Date.now() - 1000);
  assert.equal((await P(env, "GET", "/api/play/games/hopper")).status, 200, "promoted when due");

  const link = await S(env, "POST", `/api/studio/projects/${project.id}/test-links`, { label: "Friends" }, free);
  assert.equal(link.status, 201);
  assert.equal((await S(env, "POST", `/api/studio/projects/${project.id}/test-links`, { label: "More" }, free)).data.code, "quota_test_links");
  assert.equal((await handlePlay(req("GET", new URL(link.data.url, "https://x").pathname), env)).status, 200);
});

test("analytics, cloud saves through the bridge API, and VIP-only export", async () => {
  const env = createEnv();
  const creator = createUser(env);
  const player = createUser(env);
  const project = await newProject(env, creator);
  await S(env, "POST", `/api/studio/projects/${project.id}/publish`, { slug: "save-test", announce: false }, creator);
  await P(env, "POST", "/api/play/games/save-test/play", {}, player);
  await P(env, "POST", "/api/play/games/save-test/play", {}, player);
  await P(env, "POST", "/api/play/games/save-test/play", {});
  const stats = await S(env, "GET", `/api/studio/projects/${project.id}/analytics`, undefined, creator);
  assert.equal(stats.data.totals.plays, 3);
  assert.equal(stats.data.totals.players, 2);
  assert.equal(stats.data.retention, null, "retention is VIP");
  assert.equal((await S(env, "GET", `/api/studio/projects/${project.id}/analytics?format=csv`, undefined, creator)).data.code, "vip_required");

  assert.equal((await P(env, "PUT", "/api/play/games/save-test/saves/level", { value: "7" })).status, 401);
  assert.equal((await P(env, "PUT", "/api/play/games/save-test/saves/level", { value: "7" }, player)).status, 200);
  assert.equal((await P(env, "GET", "/api/play/games/save-test/saves/level", undefined, player)).data.value, "7");
  assert.equal((await P(env, "GET", "/api/play/games/save-test/saves/level", undefined, creator)).data.value, null, "saves are per player");
  assert.equal((await P(env, "PUT", "/api/play/games/save-test/saves/bad key!", { value: "1" }, player)).status, 400);
  assert.equal((await P(env, "PUT", "/api/play/games/save-test/saves/big", { value: "x".repeat(70000) }, player)).data.code, "invalid_value");
});

test("deleting a project removes its files from storage and takes the game down", async () => {
  const env = createEnv({ STUDIO_BUCKET: new MemoryR2() });
  const user = createUser(env);
  const project = await newProject(env, user);
  await S(env, "POST", `/api/studio/projects/${project.id}/publish`, { slug: "doomed", announce: false }, user);
  assert.ok(env.STUDIO_BUCKET.objects.size > 0);
  const del = await S(env, "DELETE", `/api/studio/projects/${project.id}`, undefined, user);
  assert.equal(del.status, 200);
  assert.equal(env.STUDIO_BUCKET.objects.size, 0);
  assert.equal((await P(env, "GET", "/api/play/games/doomed")).status, 404);
});

test("moderators can remove a game and the owner can't republish it", async () => {
  const env = createEnv();
  const user = createUser(env);
  const admin = createUser(env, { id: "owner_admin_1" });
  const project = await newProject(env, user);
  const pub = await S(env, "POST", `/api/studio/projects/${project.id}/publish`, { slug: "bad-game", announce: false }, user);
  await call(handleAdmin, env, "POST", `/api/platform-admin/games/${pub.data.game.id}`, { status: "removed" }, admin);
  assert.equal((await P(env, "GET", "/api/play/games/bad-game")).status, 404);
  assert.equal((await S(env, "POST", `/api/studio/projects/${project.id}/publish`, {}, user)).data.code, "removed");
  void handleCommunity;
});
