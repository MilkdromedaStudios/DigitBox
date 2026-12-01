import { privateJson } from "../../../lib/apiResponse";
import { SubmissionError, createSubmission, listApproved, submitterHash, validateSubmission } from "../../../lib/minecraftSubmissions";
import { getD1 } from "../../../lib/serverAuth";

// GET  /api/minecraft/submissions  approved community builds, newest first:
//                                  { available, builds: [...] }
// POST /api/minecraft/submissions  submit a build for review, from JSON
//                                  { name, url, category, description?,
//                                  author?, contact?, agree: true }
// Submissions stay private until an admin approves them (/admin/minecraft).
export const config = { runtime: "edge" };

export default async function handler(request) {
  if (request.method !== "GET" && request.method !== "POST") return privateJson({ error: "Method not allowed" }, 405);
  const db = getD1();

  if (request.method === "GET") {
    if (!db) return privateJson({ available: false, builds: [] });
    try {
      const builds = await listApproved(db);
      return new Response(JSON.stringify({ available: true, builds }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=30, s-maxage=60", "Access-Control-Allow-Origin": "*" },
      });
    } catch {
      return privateJson({ available: true, builds: [], error: "unavailable" }, 503);
    }
  }

  if (!db) return privateJson({ error: "Submissions aren't open on this deployment. Use digitbox.dev.", code: "no_storage" }, 503);
  if (!(request.headers.get("Content-Type") || "").includes("application/json")) return privateJson({ error: "Send JSON." }, 415);
  const body = await request.json().catch(() => null);
  const { value, errors } = validateSubmission(body);
  if (errors) return privateJson({ error: Object.values(errors)[0], fields: errors }, 400);
  try {
    const result = await createSubmission(db, value, await submitterHash(request));
    return privateJson({ submission: result }, 201);
  } catch (error) {
    if (error instanceof SubmissionError) return privateJson({ error: error.message, fields: error.field ? { [error.field]: error.message } : undefined }, error.status);
    return privateJson({ error: "Couldn't send your build. Try again." }, 500);
  }
}
