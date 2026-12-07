// Tests for cloudflare/webblox-worker/worker.js (roblox.digitbox.dev): the
// Roblox APIs it calls are replaced with fakes, so nothing leaves this machine.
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

// Routes fake Roblox answers by URL prefix and records every call.
function fakeRoblox(routes) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    for (const [prefix, answer] of Object.entries(routes)) {
      if (String(url).startsWith(prefix)) {
        const value = typeof answer === "function" ? answer(String(url), init) : answer;
        if (value instanceof NodeResponse) return value;
        return new NodeResponse(JSON.stringify(value), { headers: { "content-type": "application/json" } });
      }
    }
    return new NodeResponse("not found", { status: 404 });
  };
  return calls;
}

const get = (path, init) => worker.fetch(new Request(SITE + path, init), {}, ctx);
const ART = (n) => `https://tr.rbxcdn.com/180DAY-${n}/768/432/Image/Webp/noFilter`;
const safe = (n, extra = {}) => ({
  universeId: 1000 + n,
  rootPlaceId: 5000 + n,
  name: `Game ${n}`,
  playerCount: 10 * n,
  totalUpVotes: 90,
  totalDownVotes: 10,
  minimumAge: 0,
  contentMaturity: "minimal",
  isSponsored: false,
  genreL1: "Obby",
  ...extra,
});

test("home lists only all-ages, unsponsored games with checked artwork", async () => {
  const calls = fakeRoblox({
    "https://apis.roblox.com/explore-api/v1/get-sorts": {
      sorts: [
        {
          sortId: "top-playing-now",
          sortDisplayName: "Top Playing Now",
          games: [
            safe(1),
            safe(2, { contentMaturity: "moderate" }),
            safe(3, { minimumAge: 13 }),
            safe(4, { isSponsored: true }),
            safe(5, { universeId: "1 OR 1" }),
            safe(1),
            safe(6, { contentMaturity: "mild" }),
          ],
        },
        { sortId: "something-else", games: [safe(7)] },
      ],
    },
    "https://thumbnails.roblox.com/v1/games/multiget/thumbnails": {
      data: [
        { universeId: 1001, thumbnails: [{ state: "Completed", imageUrl: ART("a") }] },
        { universeId: 1006, thumbnails: [{ state: "Completed", imageUrl: "https://evil.example/x.png" }] },
      ],
    },
  });
  const response = await get("/api/home");
  assert.equal(response.status, 200);
  const { rows } = await response.json();
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].games.map((game) => game.placeId), ["5001", "5006"]);
  assert.equal(rows[0].games[0].thumbnail, ART("a"));
  assert.equal(rows[0].games[1].thumbnail, null);
  assert.equal(rows[0].games[0].rating, 90);
  for (const call of calls) assert.equal(call.init.redirect, "manual");
});

test("search checks its input and filters results", async () => {
  fakeRoblox({
    "https://apis.roblox.com/search-api/omni-search": (url) => {
      assert.equal(new URL(url).searchParams.get("searchQuery"), "tower run");
      return {
        searchResults: [
          { contentGroupType: "Game", contents: [safe(10)] },
          { contentGroupType: "Game", contents: [safe(11, { contentMaturity: "restricted", minimumAge: 17 })] },
          { contentGroupType: "User", contents: [safe(12)] },
        ],
        nextPageToken: "eyJzdGFydCI6NDB9",
      };
    },
    "https://thumbnails.roblox.com/": { data: [] },
  });
  const response = await get("/api/search?q=%20tower%20%20run%20");
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(data.games.map((game) => game.placeId), ["5010"]);
  assert.equal(data.next, "eyJzdGFydCI6NDB9");

  assert.equal((await get("/api/search?q=")).status, 400);
  assert.equal((await get("/api/search?q=a&page=%3Cscript%3E")).status, 400);
  assert.equal((await get("/api/search?q=a", { method: "POST" })).status, 405);
});

function gameRoutes(maturity) {
  return {
    "https://apis.roblox.com/universes/v1/places/": { universeId: 2001 },
    "https://games.roblox.com/v1/games/votes": { data: [{ id: 2001, upVotes: 75, downVotes: 25 }] },
    "https://games.roblox.com/v1/games?": {
      data: [
        {
          id: 2001,
          rootPlaceId: 6001,
          name: "Fun Game",
          description: "<img src=x onerror=alert(1)>",
          creator: { name: "Maker", hasVerifiedBadge: true, type: "Group" },
          playing: 12,
          visits: 3400,
          favoritedCount: 56,
          maxPlayers: 20,
          price: null,
          created: "2020-01-02T03:04:05Z",
          updated: "not a date",
          genre_l1: "Obby",
        },
      ],
    },
    "https://apis.roblox.com/experience-guidelines-api/": maturity,
    "https://thumbnails.roblox.com/v1/games/multiget/thumbnails": {
      data: [{ thumbnails: [{ state: "Completed", imageUrl: ART("b") }, { state: "Completed", imageUrl: "javascript:alert(1)" }] }],
    },
    "https://thumbnails.roblox.com/v1/games/icons": { data: [{ state: "Completed", imageUrl: "https://tr.rbxcdn.com/180DAY-c/256/256/Image/Webp/noFilter" }] },
  };
}
const rated = (contentMaturity, minimumAge = 0) => ({
  ageRecommendationDetails: { summary: { ageRecommendation: { displayName: contentMaturity, minimumAge, contentMaturity } } },
});

test("a game page shows checked stats for an all-ages experience", async () => {
  fakeRoblox(gameRoutes(rated("minimal")));
  const response = await get("/api/game/6001");
  assert.equal(response.status, 200);
  const game = await response.json();
  assert.equal(game.placeId, "6001");
  assert.equal(game.rating, 75);
  assert.equal(game.visits, 3400);
  assert.equal(game.created, "2020-01-02T03:04:05.000Z");
  assert.equal(game.updated, null);
  assert.deepEqual(game.images, [ART("b")]);
  assert.equal(game.creator.verified, true);
  // Text stays text; the page renders it with textContent.
  assert.equal(game.description, "<img src=x onerror=alert(1)>");
});

test("a game page refuses mature or unrated experiences", async () => {
  fakeRoblox(gameRoutes(rated("moderate")));
  assert.equal((await get("/api/game/6002")).status, 403);
  fakeRoblox(gameRoutes(rated("mild", 13)));
  assert.equal((await get("/api/game/6003")).status, 403);
  fakeRoblox(gameRoutes(new NodeResponse("down", { status: 500 })));
  assert.equal((await get("/api/game/6004")).status, 503);
  fakeRoblox({ "https://apis.roblox.com/universes/v1/places/": new NodeResponse("{}", { status: 404 }) });
  assert.equal((await get("/api/game/6005")).status, 404);
  for (const bad of ["abc", "0", "1.5", "123456789012345678901"]) assert.equal((await get(`/api/game/${bad}`)).status, 400);
});

test("site pages carry a strict CSP and old player links still work", async () => {
  fakeRoblox({});
  for (const path of ["/", "/search?q=x", "/game/123", "/saved"]) {
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-security-policy"), /script-src 'self';/);
    assert.equal(response.headers.get("x-frame-options"), "DENY");
  }
  assert.equal((await get("/nope")).status, 404);
  assert.equal((await get("/app.js")).headers.get("content-type"), "text/javascript; charset=utf-8");
  const old = await get("/?placeId=920587237");
  assert.equal(old.status, 308);
  assert.equal(old.headers.get("location"), "/blox/?placeId=920587237");
  for (const path of ["/blox/../worker.js", "/blox/engine/%2e%2e/x", "/blox/other.js", "/blox/engine/a%5cb"]) {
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
