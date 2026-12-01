import { MINECRAFT_REPO, loadCatalog } from "../../../lib/minecraftBuilds";

// GET /api/minecraft/catalog: every build in the public Eaglercraft repository,
// as { files: [{ name, size }], count, backend, truncated }. Index only: no
// game bytes are loaded. `backend` says which source answered ("github-api",
// or "snapshot" when GitHub couldn't be reached; see lib/minecraftBuilds.js),
// so the list still shows when GitHub is rate limited or blocked.
export const config = { runtime: "edge" };

export default async function handler(request) {
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET" } });
  const catalog = await loadCatalog();
  const live = catalog.backend !== "snapshot";
  const body = {
    files: catalog.files,
    count: catalog.files.length,
    truncated: catalog.truncated,
    backend: catalog.backend,
    capturedAt: catalog.capturedAt || undefined,
    source: MINECRAFT_REPO,
  };
  return new Response(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      // A snapshot answer is cached briefly, so the live list comes back soon.
      "Cache-Control": live ? "public, max-age=60, s-maxage=600" : "public, max-age=30, s-maxage=60",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
