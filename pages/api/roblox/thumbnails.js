import { ROBLOX_EXPERIENCES } from "../../../data/roblox-experiences";
import { cachedJson } from "../../../lib/edgeCache";

export const config = { runtime: "edge" };

const UNIVERSE_IDS = new Set(ROBLOX_EXPERIENCES.map(({ universeId }) => universeId));
const THUMBNAIL_PARAMS = new URLSearchParams({
  universeIds: [...UNIVERSE_IDS].join(","),
  countPerUniverse: "1",
  defaults: "true",
  size: "768x432",
  format: "Webp",
  isCircular: "false",
});
const THUMBNAIL_URL = "https://thumbnails.roblox.com/v1/games/multiget/thumbnails?" + THUMBNAIL_PARAMS;
const ARTWORK_URL = /^https:\/\/tr\.rbxcdn\.com\/[A-Za-z0-9-]+\/768\/432\/Image\/Webp\/[A-Za-z0-9-]+$/;

async function loadThumbnails() {
  const response = await fetch(THUMBNAIL_URL, {
    credentials: "omit",
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Roblox thumbnails are unavailable");

  const { data } = await response.json();
  if (!Array.isArray(data)) throw new Error("Invalid Roblox thumbnails response");

  const thumbnails = {};
  for (const entry of data) {
    if (!UNIVERSE_IDS.has(entry?.universeId)) continue;
    const thumbnail = entry.thumbnails?.[0];
    if (thumbnail?.state === "Completed" && typeof thumbnail.imageUrl === "string" && ARTWORK_URL.test(thumbnail.imageUrl)) {
      thumbnails[entry.universeId] = thumbnail.imageUrl;
    }
  }
  if (!Object.keys(thumbnails).length) throw new Error("No Roblox thumbnails were returned");
  return thumbnails;
}

export default async function handler(request) {
  if (request.method !== "GET") {
    return new Response(null, { status: 405, headers: { Allow: "GET", "Cache-Control": "no-store" } });
  }

  const thumbnails = await cachedJson("roblox-thumbnails-v1-" + THUMBNAIL_PARAMS.get("universeIds"), 30 * 60 * 1000, loadThumbnails)
    .catch(() => ({}));
  return new Response(JSON.stringify({ thumbnails }), {
    headers: {
      "Content-Type": "application/json",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": Object.keys(thumbnails).length ? "public, max-age=300, s-maxage=900" : "public, max-age=30, s-maxage=60",
    },
  });
}
