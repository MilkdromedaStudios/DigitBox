// Tests for lib/robloxPlatform.mjs (digitbox.dev/roblox data). Roblox's APIs
// are replaced with fakes, so nothing leaves this machine.
import test from "node:test";
import assert from "node:assert/strict";
import { loadGame, loadHome, loadSearch, RobloxError } from "../../lib/robloxPlatform.mjs";

// Answers by URL prefix and records every call.
function fakeRoblox(routes) {
  const calls = [];
  const request = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    for (const [prefix, answer] of Object.entries(routes)) {
      if (String(url).startsWith(prefix)) {
        const value = typeof answer === "function" ? answer(String(url), init) : answer;
        if (value instanceof Response) return value;
        return new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
      }
    }
    return new Response("not found", { status: 404 });
  };
  return { request, calls };
}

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
  const { request, calls } = fakeRoblox({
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
  const { rows } = await loadHome(request);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].games.map((game) => game.placeId), ["5001", "5006"]);
  assert.equal(rows[0].games[0].thumbnail, ART("a"));
  assert.equal(rows[0].games[1].thumbnail, null);
  assert.equal(rows[0].games[0].rating, 90);
  for (const call of calls) {
    assert.equal(call.init.redirect, "manual");
    assert.equal(call.init.credentials, "omit");
  }
});

test("search filters results and passes a checked page token", async () => {
  const { request } = fakeRoblox({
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
  const data = await loadSearch("tower run", "", request);
  assert.deepEqual(data.games.map((game) => game.placeId), ["5010"]);
  assert.equal(data.next, "eyJzdGFydCI6NDB9");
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

test("a game's stats are checked before they reach the page", async () => {
  const game = await loadGame("6001", fakeRoblox(gameRoutes(rated("minimal"))).request);
  assert.equal(game.placeId, "6001");
  assert.equal(game.rating, 75);
  assert.equal(game.visits, 3400);
  assert.equal(game.created, "2020-01-02T03:04:05.000Z");
  assert.equal(game.updated, null);
  assert.deepEqual(game.images, [ART("b")]);
  assert.equal(game.creator.verified, true);
  // Text stays text; React renders it escaped.
  assert.equal(game.description, "<img src=x onerror=alert(1)>");
});

test("a game page refuses mature, unrated, unknown or invalid places", async () => {
  const status = (promise) => promise.then(() => 200, (error) => (error instanceof RobloxError ? error.status : "other"));
  assert.equal(await status(loadGame("6002", fakeRoblox(gameRoutes(rated("moderate"))).request)), 403);
  assert.equal(await status(loadGame("6003", fakeRoblox(gameRoutes(rated("mild", 13))).request)), 403);
  assert.equal(await status(loadGame("6004", fakeRoblox(gameRoutes(new Response("down", { status: 500 }))).request)), 503);
  const missing = fakeRoblox({ "https://apis.roblox.com/universes/v1/places/": new Response("{}", { status: 404 }) });
  assert.equal(await status(loadGame("6005", missing.request)), 404);
  for (const bad of ["abc", "0", "1.5", "123456789012345678901", "1/../2"]) {
    const { request, calls } = fakeRoblox({});
    assert.equal(await status(loadGame(bad, request)), 400);
    assert.equal(calls.length, 0);
  }
});

test("a redirect from Roblox is never followed", async () => {
  const { request } = fakeRoblox({
    "https://apis.roblox.com/explore-api/": new Response(null, { status: 302, headers: { location: "https://evil.example/" } }),
  });
  await assert.rejects(loadHome(request));
});
