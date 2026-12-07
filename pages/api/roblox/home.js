import { cachedJson } from "../../../lib/edgeCache";
import { loadHome } from "../../../lib/robloxPlatform.mjs";

export const config = { runtime: "edge" };

// Roblox's popular lists for digitbox.dev/roblox, refreshed every 10 minutes.
export default async function handler(request) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  try {
    const { rows } = await cachedJson("roblox-home-v1", 10 * 60 * 1000, () => loadHome());
    return json({ rows }, 200, "public, max-age=120, s-maxage=300");
  } catch {
    return json({ rows: [] }, 200, "public, max-age=30, s-maxage=60");
  }
}

function json(data, status = 200, cache = "no-store") {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": cache },
  });
}
