// Tests for cloudflare/pages-entry.js, which puts the Roblox player in front
// of the Next.js app on Cloudflare Pages (digitbox.dev and digitbox.pages.dev).
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// Both imports only exist inside the Cloudflare build: fake them.
register(
  "data:text/javascript," +
    encodeURIComponent(`
      export async function resolve(specifier, context, next) {
        if (specifier === "cloudflare:sockets") {
          return { url: "data:text/javascript,export const connect = () => { throw new Error('no sockets in tests'); };", shortCircuit: true };
        }
        if (specifier === "@cloudflare/next-on-pages/fetch-handler") {
          return { url: "data:text/javascript,export default { fetch: (...args) => globalThis.__next(...args) };", shortCircuit: true };
        }
        return next(specifier, context);
      }`)
);

const { default: entry } = await import("../../cloudflare/pages-entry.js");
const SITE = "https://digitbox.pages.dev";
const ctx = { waitUntil() {} };

let nextCalls = [];
globalThis.__next = async (request) => {
  nextCalls.push(new URL(request.url).pathname);
  return new Response("next");
};
globalThis.fetch = async () => new Response("not found", { status: 404 });

const get = (path, init, env = {}) => entry.fetch(new Request(SITE + path, init), env, ctx);

test("only /blox and /wisp go to the player; everything else is Next", async () => {
  nextCalls = [];
  for (const path of ["/", "/roblox", "/roblox/game/920587237", "/api/roblox/home", "/bloxburg", "/wispy", "/v1/health"]) {
    assert.equal(await (await get(path)).text(), "next", path);
  }
  assert.deepEqual(nextCalls, ["/", "/roblox", "/roblox/game/920587237", "/api/roblox/home", "/bloxburg", "/wispy", "/v1/health"]);

  nextCalls = [];
  const blox = await get("/blox?placeId=920587237");
  assert.equal(blox.status, 308);
  assert.equal(blox.headers.get("location"), "/blox/?placeId=920587237");
  assert.equal((await get("/wisp/")).status, 426);
  assert.deepEqual(nextCalls, []);
});

test("site-wide settings never reach the player", async () => {
  // A site variable named like a player setting must not open the relay or
  // lock the player; only the ROBLOX_* names count.
  const siteEnv = { ALLOWED_ORIGINS: "*", ACCESS_TEAM: "x.cloudflareaccess.com", ACCESS_AUD: "aud" };
  const relay = await get("/wisp/", { headers: { upgrade: "websocket", origin: "https://evil.example" } }, siteEnv);
  assert.equal(relay.status, 403);
  assert.equal(await relay.text(), "Origin not allowed");

  const locked = await get("/wisp/", {}, { ROBLOX_ACCESS_TEAM: "x.cloudflareaccess.com", ROBLOX_ACCESS_AUD: "aud" });
  assert.equal(locked.status, 403);
  assert.match(await locked.text(), /Cloudflare Access/);
});
