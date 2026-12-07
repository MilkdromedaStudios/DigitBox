import { cachedJson } from "../../../lib/edgeCache";
import { loadSearch, PAGE_TOKEN } from "../../../lib/robloxPlatform.mjs";

export const config = { runtime: "edge" };

// Search every Roblox experience (all-ages ones only), 60 results a page.
export default async function handler(request) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") || "").replace(/\s+/g, " ").trim().slice(0, 80);
  const page = url.searchParams.get("page") || "";
  if (!query) return json({ error: "Type something to search for." }, 400);
  if (page && !PAGE_TOKEN.test(page)) return json({ error: "Invalid page." }, 400);
  try {
    const key = `roblox-search-v1-${query.toLowerCase()}-${page}`;
    const result = await cachedJson(key, 10 * 60 * 1000, () => loadSearch(query, page));
    return json(result, 200, "public, max-age=120, s-maxage=300");
  } catch {
    return json({ error: "Roblox search isn't answering. Try again in a moment." }, 502);
  }
}

function json(data, status = 200, cache = "no-store") {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": cache },
  });
}
