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

const { default: worker } = await import("../../cloudflare/webblox-worker/worker.js");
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
