import test from "node:test";
import assert from "node:assert/strict";
import { handleWarRequest, adjustTally, recount, TALLY_KEY, VOTER_PREFIX, NEW_VOTERS_PER_IP_PER_DAY } from "../../lib/warVotes.mjs";

// In-memory stand-in for an R2 bucket: get/put/head/list, ETags and
// `onlyIf: { etagMatches }` (a failed condition returns null, as R2 does).
function memoryBucket() {
  const store = new Map();
  let n = 0;
  const view = (key, o) => o && ({
    key, etag: o.etag, customMetadata: o.customMetadata,
    text: async () => o.body, json: async () => JSON.parse(o.body),
  });
  return {
    store,
    async get(key) { return view(key, store.get(key)); },
    async head(key) { return view(key, store.get(key)) || null; },
    async put(key, body, opts = {}) {
      const cur = store.get(key);
      if (opts.onlyIf && opts.onlyIf.etagMatches && (!cur || cur.etag !== opts.onlyIf.etagMatches)) return null;
      const o = { body: String(body), etag: "e" + ++n, customMetadata: opts.customMetadata || {} };
      store.set(key, o);
      return view(key, o);
    },
    async delete(key) { store.delete(key); },
    async list({ prefix = "", cursor } = {}) {
      const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = keys.slice(start, start + 2);
      const more = start + 2 < keys.length;
      return { objects: page.map((k) => view(k, store.get(k))), truncated: more, cursor: more ? String(start + 2) : undefined };
    },
  };
}

const SITE = "https://digitbox.dev/api/war";
function post(choice, { cookie, origin = "https://digitbox.dev", ip = "203.0.113.9" } = {}) {
  const headers = { "Content-Type": "application/json", "CF-Connecting-IP": ip };
  if (origin) headers.Origin = origin;
  if (cookie) headers.Cookie = cookie;
  return new Request(SITE, { method: "POST", headers, body: JSON.stringify({ choice }) });
}
const cookieOf = (res) => (res.headers.get("Set-Cookie") || "").split(";")[0];

test("no bucket answers 503", async () => {
  const res = await handleWarRequest(new Request(SITE), null);
  assert.equal(res.status, 503);
});

test("empty bucket reads as zero votes", async () => {
  const res = await handleWarRequest(new Request(SITE), memoryBucket());
  assert.deepEqual(await res.json(), { aerospace: 0, quasoria: 0, total: 0, mine: null });
});

test("a vote is stored, counted, and tied to an HttpOnly cookie", async () => {
  const bucket = memoryBucket();
  const res = await handleWarRequest(post("quasoria"), bucket);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { aerospace: 0, quasoria: 1, total: 1, mine: "quasoria" });
  const setCookie = res.headers.get("Set-Cookie");
  assert.match(setCookie, /^dbx_war=[a-f0-9]{32};.*HttpOnly.*Secure.*SameSite=Lax/);
  const id = cookieOf(res).split("=")[1];
  assert.equal(bucket.store.get(VOTER_PREFIX + id).customMetadata.choice, "quasoria");
  const read = await handleWarRequest(new Request(SITE, { headers: { Cookie: cookieOf(res) } }), bucket);
  assert.equal((await read.json()).mine, "quasoria");
});

test("changing a vote moves it instead of adding one; repeating it changes nothing", async () => {
  const bucket = memoryBucket();
  const first = await handleWarRequest(post("aerospace"), bucket);
  const cookie = cookieOf(first);
  await handleWarRequest(post("aerospace", { cookie }), bucket);
  const moved = await handleWarRequest(post("quasoria", { cookie }), bucket);
  assert.deepEqual(await moved.json(), { aerospace: 0, quasoria: 1, total: 1, mine: "quasoria" });
  assert.equal(moved.headers.get("Set-Cookie"), null);
});

test("bad choices, other methods and cross-site posts are refused", async () => {
  const bucket = memoryBucket();
  assert.equal((await handleWarRequest(post("minecraft"), bucket)).status, 400);
  assert.equal((await handleWarRequest(post("__proto__"), bucket)).status, 400);
  assert.equal((await handleWarRequest(post("aerospace", { origin: "https://evil.example" }), bucket)).status, 403);
  assert.equal((await handleWarRequest(post("aerospace", { origin: null }), bucket)).status, 403);
  assert.equal((await handleWarRequest(new Request(SITE, { method: "DELETE" }), bucket)).status, 405);
  const big = new Request(SITE, { method: "POST", headers: { Origin: "https://digitbox.dev" }, body: JSON.stringify({ choice: "aerospace", pad: "x".repeat(500) }) });
  assert.equal((await handleWarRequest(big, bucket)).status, 400);
  assert.equal(bucket.store.size, 0);
});

test("a forged cookie value is ignored", async () => {
  const bucket = memoryBucket();
  const res = await handleWarRequest(post("aerospace", { cookie: "dbx_war=../../tally.json" }), bucket);
  assert.equal(res.status, 200);
  assert.ok(![...bucket.store.keys()].some((k) => k.includes("..")));
});

test("one network can add only so many new voters a day, and no raw IP is stored", async () => {
  const bucket = memoryBucket();
  for (let i = 0; i < NEW_VOTERS_PER_IP_PER_DAY; i++) {
    assert.equal((await handleWarRequest(post("aerospace", { ip: "198.51.100.7" }), bucket)).status, 200);
  }
  assert.equal((await handleWarRequest(post("aerospace", { ip: "198.51.100.7" }), bucket)).status, 429);
  assert.equal((await handleWarRequest(post("aerospace", { ip: "198.51.100.8" }), bucket)).status, 200);
  assert.ok(![...bucket.store.keys()].some((k) => k.includes("198.51")));
});

test("concurrent votes are all counted", async () => {
  const bucket = memoryBucket();
  await Promise.all(Array.from({ length: 6 }, (_, i) => handleWarRequest(post(i % 3 ? "aerospace" : "quasoria", { ip: "10.0.0." + i }), bucket)));
  const tally = JSON.parse(bucket.store.get(TALLY_KEY).body);
  assert.equal(tally.aerospace, 4);
  assert.equal(tally.quasoria, 2);
});

test("a lost totals file is rebuilt from the voter objects", async () => {
  const bucket = memoryBucket();
  for (const c of ["aerospace", "quasoria", "quasoria"]) await handleWarRequest(post(c), bucket);
  bucket.store.delete(TALLY_KEY);
  assert.deepEqual(await recount(bucket), { aerospace: 1, quasoria: 2 });
  const res = await handleWarRequest(new Request(SITE), bucket);
  assert.equal((await res.json()).total, 3);
  await adjustTally(bucket, "aerospace", null); // rebuild path: counts objects, adds nothing on top
  assert.equal(JSON.parse(bucket.store.get(TALLY_KEY).body).quasoria, 2);
});
