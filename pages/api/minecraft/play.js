import { buildSources, fetchFirst, gameHeaders, isBuildFile } from "../../../lib/minecraftBuilds";
import { getApproved } from "../../../lib/minecraftSubmissions";
import { getD1 } from "../../../lib/serverAuth";

// GET /api/minecraft/play?file=<name>.html  a build from the DigitBox library
// GET /api/minecraft/play?id=<submission>   an approved community build
//
// Streams the standalone HTML over DigitBox with an HTML MIME type, trying
// each backend in turn (lib/minecraftBuilds.js). Never buffers the file (some
// builds are over 90 MB).
export const config = { runtime: "edge" };

function textResponse(message, status, extra) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...extra } });
}

export default async function handler(request) {
  if (request.method !== "GET" && request.method !== "HEAD") return textResponse("Method not allowed", 405, { Allow: "GET, HEAD" });
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  let sources;

  if (id) {
    const db = getD1();
    if (!db) return textResponse("Community builds aren't available on this deployment. Use digitbox.dev.", 503);
    const row = await getApproved(db, id).catch(() => null);
    if (!row) return textResponse("This community build isn't available.", 404);
    // Stored URLs are always raw.githubusercontent.com (lib/minecraftSubmissions.js).
    if (!row.url.startsWith("https://raw.githubusercontent.com/")) return textResponse("This community build isn't available.", 404);
    sources = [{ backend: "community", url: row.url }];
  } else {
    const filename = url.searchParams.get("file") || "";
    if (!isBuildFile(filename)) return textResponse("Invalid game file name.", 400);
    sources = buildSources(filename);
  }

  const result = await fetchFirst(sources, request.method);
  if (!result.response) return textResponse(result.message, result.status);
  const headers = gameHeaders(result.backend, result.response.headers.get("Content-Length"));
  // Community builds come from outside DigitBox, so they run in a unique,
  // isolated origin: no access to DigitBox's cookies, storage or login.
  if (id) headers.set("Content-Security-Policy", "sandbox allow-scripts allow-pointer-lock allow-forms allow-modals allow-downloads allow-popups");
  if (id) headers.set("Cache-Control", "public, max-age=300, s-maxage=300");
  return new Response(request.method === "HEAD" ? null : result.response.body, { status: 200, headers });
}
