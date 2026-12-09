// Tests for cloudflare/webblox-worker/worker.js, DigitBox's Roblox player.
// Network calls are replaced with fakes, so nothing leaves this machine.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// worker.js imports cloudflare:sockets, which only exists on Cloudflare.
register(
  "data:text/javascript," +
    encodeURIComponent(`
      export async function resolve(specifier, context, next) {
        if (specifier === "cloudflare:sockets") {
          return { url: "data:text/javascript,export const connect = (...args) => globalThis.__connect(...args);", shortCircuit: true };
        }
        return next(specifier, context);
      }`)
);

// Workers can answer a WebSocket upgrade with status 101; Node's Response cannot.
const NodeResponse = globalThis.Response;
globalThis.Response = class extends NodeResponse {
  constructor(body, init = {}) {
    if (init.status === 101) {
      super(null, { ...init, status: 200 });
      this.webSocket = init.webSocket;
      this.upgraded = true;
    } else super(body, init);
  }
};

class FakeSocket extends EventTarget {
  sent = [];
  accept() {}
  send(data) {
    this.sent.push(new Uint8Array(data));
  }
  close() {}
}
let lastServer = null;
globalThis.WebSocketPair = function () {
  const client = new FakeSocket();
  lastServer = new FakeSocket();
  return { 0: client, 1: lastServer };
};

const { default: worker, patchServiceWorker, LEAVE_SCRIPT } = await import("../../cloudflare/webblox-worker/worker.js");
const ctx = { waitUntil() {} };
const SITE = "https://roblox.digitbox.dev";

const get = (path, init) => worker.fetch(new Request(SITE + path, init), {}, ctx);

test("the worker is only the player: routes and path checks", async () => {
  globalThis.fetch = async () => new NodeResponse("not found", { status: 404 });
  const home = await get("/");
  assert.equal(home.status, 308);
  assert.equal(home.headers.get("location"), "/blox/");
  const old = await get("/?placeId=920587237");
  assert.equal(old.status, 308);
  assert.equal(old.headers.get("location"), "/blox/?placeId=920587237");
  assert.equal((await get("/blox")).headers.get("location"), "/blox/");
  // The back link is relative; on a domain of its own, /roblox goes home.
  const back = await get("/roblox");
  assert.equal(back.status, 302);
  assert.equal(back.headers.get("location"), "https://digitbox.dev/roblox");
  assert.equal(await (await get("/health")).text(), "ok");
  for (const path of ["/api/home", "/search", "/game/1", "/blox/../worker.js", "/blox/engine/%2e%2e/x", "/blox/other.js", "/blox/engine/a%5cb"]) {
    assert.equal((await get(path)).status, 404, path);
  }
});

// Wisp: [type u8][stream u32 LE][payload]; CONNECT payload [tcp=1][port u16 LE][host].
function connectPacket(id, host, port = 443, type = 1) {
  const name = new TextEncoder().encode(host);
  const out = new Uint8Array(8 + name.length);
  out[0] = 1;
  new DataView(out.buffer).setUint32(1, id, true);
  out[5] = type;
  new DataView(out.buffer).setUint16(6, port, true);
  out.set(name, 8);
  return out.buffer;
}

test("the relay only opens Roblox hosts on port 443", async () => {
  const opened = [];
  globalThis.__connect = ({ hostname, port }) => {
    opened.push(`${hostname}:${port}`);
    return { opened: Promise.resolve(), readable: new ReadableStream(), writable: new WritableStream(), close() {} };
  };
  const upgrade = (origin) => get("/wisp/", { headers: { upgrade: "websocket", ...(origin ? { origin } : {}) } });

  assert.equal((await upgrade("https://evil.example")).status, 403);
  assert.equal((await upgrade(null)).status, 403);
  const response = await upgrade(SITE);
  assert.equal(response.upgraded, true);
  const server = lastServer;

  const hosts = [
    ["gamejoin.roblox.com", 443, true],
    ["tr.rbxcdn.com", 443, true],
    ["roblox.com.evil.com", 443, false],
    ["evilroblox.com", 443, false],
    ["127.0.0.1", 443, false],
    ["localhost", 443, false],
    ["auth.roblox.com", 80, false],
  ];
  let id = 1;
  for (const [host, port] of hosts) {
    server.dispatchEvent(Object.assign(new Event("message"), { data: connectPacket(id++, host, port) }));
  }
  server.dispatchEvent(Object.assign(new Event("message"), { data: connectPacket(id++, "gamejoin.roblox.com", 443, 2) }));
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.deepEqual(opened, ["gamejoin.roblox.com:443", "tr.rbxcdn.com:443"]);
  const closes = server.sent.filter((bytes) => bytes[0] === 4).map((bytes) => [new DataView(bytes.buffer).getUint32(1, true), bytes[5]]);
  assert.deepEqual(closes, [[3, 0x48], [4, 0x48], [5, 0x48], [6, 0x48], [7, 0x48], [8, 0x41]]);
});

// A stand-in for the pinned player sw.js: the same fetch hook and helpers.
const FAKE_SW = `const SCOPE = new URL("https://roblox.digitbox.dev/blox/");
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (!/^https?:/.test(request.url) || new URL(request.url).origin === self.location.origin) return;
  event.respondWith(crossOrigin(request, event.clientId));
});
async function crossOrigin(request, clientId) { self.passedThrough.push(request.url); return new Response("live"); }
function reply(status, statusText, headers, body) { return new Response(body, { status, statusText, headers }); }
async function relay(clientId, message) { return self.relayAnswer(message); }`;

test("the player's service worker gets unchanging Roblox CDN files from /blox/cdn/", async () => {
  assert.equal(patchServiceWorker("self.addEventListener('fetch', () => {});"), "self.addEventListener('fetch', () => {});");
  const patched = patchServiceWorker(FAKE_SW);
  assert.match(patched, /event\.respondWith\(dbxCrossOrigin\(event\)\);/);

  const listeners = {};
  const asked = [];
  const deleted = [];
  const sw = {
    location: { origin: "https://roblox.digitbox.dev" },
    passedThrough: [],
    addEventListener: (type, fn) => { listeners[type] = fn; },
  };
  const cacheStorage = { delete: async (name) => { deleted.push(name); return true; } };
  const swFetch = async (url) => {
    asked.push(String(url));
    return String(url).includes("missing") ? new NodeResponse("Not cached", { status: 502 }) : new NodeResponse("bytes", { headers: { "content-type": "image/png" } });
  };
  new Function("self", "caches", "fetch", patched)(sw, cacheStorage, swFetch);

  // The on-device copies an earlier version kept are deleted.
  const waits = [];
  listeners.activate({ waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.deepEqual(deleted, ["digitbox-roblox-cdn-v1"]);

  const request = async (url, init) => {
    let answer;
    listeners.fetch({ request: new Request(url, init), clientId: "page", respondWith: (p) => { answer = p; } });
    return answer;
  };
  const asset = "https://c3.rbxcdn.com/0123456789abcdef0123456789abcdef";
  const hit = await request(asset);
  assert.equal(await hit.text(), "bytes");
  assert.equal(hit.headers.get("content-type"), "image/png");
  assert.deepEqual(asked, ["https://roblox.digitbox.dev/blox/cdn/c3.rbxcdn.com/0123456789abcdef0123456789abcdef"]);
  assert.deepEqual(sw.passedThrough, []);

  // /blox/cdn/ can't answer: over Wisp as before.
  await request("https://c3.rbxcdn.com/missing/0123456789abcdef0123456789abcdef");
  assert.equal(asked.length, 2);
  // Never asked of /blox/cdn/: no hash, a query, a range, roblox.com, look-alikes.
  for (const [url, init] of [
    ["https://c3.rbxcdn.com/no-hash-here"],
    ["https://c3.rbxcdn.com/0123456789abcdef0123456789abcdef?x=1"],
    [asset, { headers: { range: "bytes=0-1" } }],
    ["https://games.roblox.com/v1/0123456789abcdef0123456789abcdef"],
    ["https://rbxcdn.com.evil.example/0123456789abcdef0123456789abcdef"],
    [asset, { method: "POST", body: "x" }],
  ]) {
    await request(url, init);
  }
  assert.equal(asked.length, 2);
  assert.equal(sw.passedThrough.length, 7);
});

function fakeBucket() {
  const objects = new Map();
  const view = (key) => {
    const { bytes, contentType } = objects.get(key);
    return { size: bytes.byteLength, httpEtag: '"r2"', httpMetadata: { contentType }, body: new NodeResponse(bytes).body };
  };
  return {
    objects,
    async head(key) { return objects.has(key) ? view(key) : null; },
    async get(key) { return objects.has(key) ? view(key) : null; },
    async put(key, bytes, options) { objects.set(key, { bytes: new Uint8Array(bytes), contentType: options?.httpMetadata?.contentType }); },
  };
}

test("/blox/cdn/ keeps only unchanging Roblox CDN files in R2", async () => {
  const fetched = [];
  globalThis.fetch = async (url) => {
    fetched.push(String(url));
    if (String(url).includes("signed")) return new NodeResponse("denied", { status: 403 });
    return new NodeResponse("mesh bytes", { headers: { "content-type": "application/octet-stream", etag: '"cdn"' } });
  };
  const env = { CACHE: fakeBucket() };
  const waits = [];
  const cdn = (path, init) => worker.fetch(new Request(SITE + "/blox/cdn/" + path, init), env, { waitUntil: (p) => waits.push(p) });
  const hash = "0123456789abcdef0123456789abcdef";

  const first = await cdn("c3.rbxcdn.com/" + hash, { headers: { "sec-fetch-site": "same-origin" } });
  assert.equal(first.status, 200);
  assert.equal(await first.text(), "mesh bytes");
  assert.equal(first.headers.get("cross-origin-embedder-policy"), "require-corp");
  await Promise.all(waits);
  assert.ok(env.CACHE.objects.has("webblox-cache/cdn/c3.rbxcdn.com/" + hash));

  fetched.length = 0;
  const second = await cdn("c3.rbxcdn.com/" + hash);
  assert.equal(second.headers.get("x-digitbox-cache"), "r2");
  assert.equal(second.headers.get("content-type"), "application/octet-stream");
  assert.equal(await second.text(), "mesh bytes");
  assert.deepEqual(fetched, [], "served from R2 without asking Roblox");

  // Roblox refuses (signed or private file): not kept, and the player falls back.
  const refused = await cdn("c3.rbxcdn.com/signed/" + hash);
  assert.equal(refused.status, 502);
  await Promise.all(waits);
  assert.equal(env.CACHE.objects.size, 1);

  // Other sites can't hotlink it.
  assert.equal((await cdn("c3.rbxcdn.com/" + hash, { headers: { "sec-fetch-site": "cross-site" } })).status, 403);

  fetched.length = 0;
  for (const path of [
    "roblox.com/" + hash,
    "rbxcdn.com.evil.example/" + hash,
    "c3.rbxcdn.com:8443/" + hash,
    "c3.rbxcdn.com/no-hash-here",
    "c3.rbxcdn.com/" + hash + "?x=1",
    "c3.rbxcdn.com/a%2f..%2f" + hash,
    "c3.rbxcdn.com/" + hash + "/%00",
    "c3.rbxcdn.com",
  ]) {
    assert.equal((await cdn(path)).status, 404, path);
  }
  assert.deepEqual(fetched, [], "nothing else is fetched");
  assert.equal((await cdn("c3.rbxcdn.com/" + hash, { method: "POST" })).status, 405);
});

test("the player serves sw.js patched, and leaving a game goes back to DigitBox", async () => {
  globalThis.fetch = async (url) => new NodeResponse(String(url).endsWith("/sw.js") ? FAKE_SW : "x", { headers: { etag: '"upstream"' } });
  const sw = await get("/blox/sw.js", { headers: { "if-none-match": '"upstream"' } });
  assert.equal(sw.status, 200);
  assert.equal(sw.headers.get("etag"), null);
  assert.equal(sw.headers.get("cross-origin-embedder-policy"), "require-corp");
  assert.match(await sw.text(), /dbxCrossOrigin/);

  const game = await get("/roblox/game/920587237");
  assert.equal(game.status, 302);
  assert.equal(game.headers.get("location"), "https://digitbox.dev/roblox/game/920587237");
  assert.equal((await get("/roblox/game/abc")).status, 404);

  // The engine leaves with window.close(), window.location.replace("about:blank").
  const leave = (search) => {
    const went = [];
    const listeners = {};
    const win = { addEventListener: (type, fn) => { listeners[type] = fn; } };
    const location = { search, replace: (url) => went.push(url) };
    new Function("window", "location", LEAVE_SCRIPT.replace(/^<script>|<\/script>$/g, ""))(win, location);
    let thrown;
    try {
      win.close();
      location.replace("about:blank");
    } catch (error) {
      thrown = error;
    }
    let prevented = false;
    listeners.error({ error: thrown, preventDefault: () => { prevented = true; } });
    return { went, prevented };
  };
  assert.deepEqual(leave("?placeId=920587237"), { went: ["/roblox/game/920587237"], prevented: true });
  assert.deepEqual(leave(""), { went: ["/roblox"], prevented: true });
  assert.deepEqual(leave("?placeId=1%22%3Balert(1)"), { went: ["/roblox"], prevented: true });
});
