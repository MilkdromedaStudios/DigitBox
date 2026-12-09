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

function fakeCacheStorage() {
  const stores = new Map();
  return {
    stores,
    async open(name) {
      if (!stores.has(name)) {
        const entries = new Map();
        stores.set(name, {
          entries,
          async match(key) { const hit = entries.get(typeof key === "string" ? key : key.url); return hit ? hit.clone() : undefined; },
          async put(key, response) { entries.delete(key); entries.set(key, response.clone()); },
          async delete(key) { return entries.delete(typeof key === "string" ? key : key.url); },
          async keys() { return [...entries.keys()].map((url) => ({ url })); },
        });
      }
      return stores.get(name);
    },
  };
}

test("the player's service worker keeps only unchanging Roblox CDN files", async () => {
  assert.equal(patchServiceWorker("self.addEventListener('fetch', () => {});"), "self.addEventListener('fetch', () => {});");
  const patched = patchServiceWorker(FAKE_SW);
  assert.match(patched, /event\.respondWith\(dbxCrossOrigin\(event\)\);/);

  let onFetch;
  const relayed = [];
  const sw = {
    location: { origin: "https://roblox.digitbox.dev" },
    passedThrough: [],
    addEventListener: (type, fn) => { if (type === "fetch") onFetch = fn; },
    relayAnswer: (message) => {
      relayed.push(message.url);
      const status = message.url.includes("missing") ? 404 : 200;
      const headers = [["content-type", "application/octet-stream"]];
      if (message.url.includes("private")) headers.push(["cache-control", "private"]);
      return { status, statusText: "", headers, body: new TextEncoder().encode("bytes of " + message.url).buffer };
    },
  };
  const caches = fakeCacheStorage();
  new Function("self", "caches", patched)(sw, caches);

  const pending = [];
  async function request(url, init) {
    let answer;
    onFetch({ request: new Request(url, init), clientId: "page", respondWith: (p) => { answer = p; }, waitUntil: (p) => pending.push(p) });
    const response = await answer;
    await Promise.all(pending);
    return response;
  }

  const asset = "https://c3.rbxcdn.com/0123456789abcdef0123456789abcdef";
  const first = await request(asset);
  assert.equal(await first.text(), "bytes of " + asset);
  const second = await request(asset);
  assert.equal(second.status, 200);
  assert.equal(await second.text(), "bytes of " + asset);
  assert.equal(second.headers.get("x-digitbox-size"), null);
  assert.deepEqual(relayed, [asset], "a kept file is not fetched again");

  // Never kept: failures and private answers (fetched every time), and files
  // without a hash, ranges and anything off *.rbxcdn.com (left to the
  // original handler).
  for (const url of [
    "https://c3.rbxcdn.com/missing/0123456789abcdef0123456789abcdef",
    "https://c3.rbxcdn.com/private/0123456789abcdef0123456789abcdef",
  ]) {
    await request(url);
    await request(url);
    assert.equal(relayed.filter((u) => u === url).length, 2, url);
  }
  await request("https://c3.rbxcdn.com/no-hash-here");
  await request("https://c3.rbxcdn.com/no-hash-here");
  await request(asset, { headers: { range: "bytes=0-1" } });
  await request("https://games.roblox.com/v1/games?universeIds=0123456789abcdef0123456789abcdef");
  await request("https://rbxcdn.com.evil.example/0123456789abcdef0123456789abcdef");
  assert.equal(sw.passedThrough.length, 5);

  const kept = caches.stores.get("digitbox-roblox-cdn-v1").entries;
  assert.deepEqual([...kept.keys()].sort(), [asset, "https://roblox.digitbox.dev/blox/__digitbox-cdn-cache-meta"].sort());
  const meta = await kept.get("https://roblox.digitbox.dev/blox/__digitbox-cdn-cache-meta").clone().json();
  assert.equal(meta.bytes, new TextEncoder().encode("bytes of " + asset).byteLength);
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
