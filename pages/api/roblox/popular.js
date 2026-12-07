import { cachedJson } from "../../../lib/edgeCache";
import { loadPopular } from "../../../lib/robloxPopular.mjs";

export const config = { runtime: "edge" };

// The self-hosted player is only linked once its Worker is set up.
const PLAYER_ORIGIN = "https://roblox.digitbox.dev";

export default async function handler(request) {
  if (request.method !== "GET") {
    return new Response(null, { status: 405, headers: { Allow: "GET", "Cache-Control": "no-store" } });
  }
  const games = await cachedJson("roblox-popular-v1", 15 * 60 * 1000, () => loadPopular()).catch(() => []);
  const playerOrigin = process.env.WEBBLOX_PLAYER_ORIGIN === PLAYER_ORIGIN ? PLAYER_ORIGIN : null;
  return new Response(JSON.stringify({ games, playerOrigin }), {
    headers: {
      "Content-Type": "application/json",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": games.length ? "public, max-age=300, s-maxage=900" : "public, max-age=30, s-maxage=60",
    },
  });
}
