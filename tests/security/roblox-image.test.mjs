// Tests for /api/roblox/image, which serves Roblox game pictures from
// DigitBox's own address. Network calls are fakes.
import test from "node:test";
import assert from "node:assert/strict";

const { default: handler } = await import("../../pages/api/roblox/image/[...path].js");
const { artSrc } = await import("../../lib/robloxLinks.js");

const PATH = "180DAY-0123abcdef/768/432/Image/Webp/noFilter";
const get = (path, init) => handler(new Request("https://digitbox.pages.dev/api/roblox/image/" + path, init));

test("artSrc only rewrites Roblox game pictures", () => {
  assert.equal(artSrc(`https://tr.rbxcdn.com/${PATH}`), `/api/roblox/image/${PATH}`);
  assert.equal(artSrc("https://tr.rbxcdn.com/180DAY-x/256/256/Image/Webp/noFilter"), "/api/roblox/image/180DAY-x/256/256/Image/Webp/noFilter");
  for (const bad of [null, "", "https://evil.example/" + PATH, "http://tr.rbxcdn.com/" + PATH, `https://tr.rbxcdn.com/${PATH}?x=1`, "https://tr.rbxcdn.com/../" + PATH]) {
    assert.equal(artSrc(bad), null, String(bad));
  }
});

test("fetches only tr.rbxcdn.com picture paths, without credentials or redirects", async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "image/webp" } });
  };
  const ok = await get(PATH);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "image/webp");
  assert.match(ok.headers.get("cache-control"), /immutable/);
  assert.deepEqual([...new Uint8Array(await ok.arrayBuffer())], [1, 2, 3]);
  assert.equal(calls[0].url, `https://tr.rbxcdn.com/${PATH}`);
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.redirect, "manual");

  // A query string is never passed on.
  calls.length = 0;
  assert.equal((await get(PATH + "?u=https://evil.example")).status, 200);
  assert.equal(calls[0].url, `https://tr.rbxcdn.com/${PATH}`);

  calls.length = 0;
  for (const bad of ["", "x", "%2e%2e/" + PATH, "?u=https://evil.example", "180DAY-a/1024/1024/Image/Webp/noFilter", "180DAY-a/768/432/Image/Png/noFilter"]) {
    assert.equal((await get(bad)).status, 404, bad);
  }
  assert.equal(calls.length, 0);
  assert.equal((await get(PATH, { method: "POST" })).status, 405);
});

test("refuses anything that isn't a small picture", async () => {
  globalThis.fetch = async () => new Response("<script>", { headers: { "Content-Type": "text/html" } });
  assert.equal((await get(PATH)).status, 404);
  globalThis.fetch = async () => new Response(null, { status: 302, headers: { Location: "https://evil.example" } });
  assert.equal((await get(PATH)).status, 404);
  globalThis.fetch = async () => new Response(new Uint8Array(3 * 1024 * 1024), { headers: { "Content-Type": "image/webp" } });
  assert.equal((await get(PATH)).status, 404);
});
