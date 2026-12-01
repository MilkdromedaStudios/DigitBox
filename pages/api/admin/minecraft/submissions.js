import { privateJson } from "../../../../lib/apiResponse";
import { SubmissionError, deleteSubmission, listAll, reviewSubmission } from "../../../../lib/minecraftSubmissions";
import { requireAdmin } from "../../../../lib/serverAuth";

// GET    /api/admin/minecraft/submissions          every submission, pending first
// PATCH  /api/admin/minecraft/submissions?id=<id>  JSON { status?, name?,
//                                                  category?, description? }
// DELETE /api/admin/minecraft/submissions?id=<id>  remove it for good
// Admins only (see lib/serverAuth.js).
export const config = { runtime: "edge" };

export default async function handler(request) {
  if (!["GET", "PATCH", "DELETE"].includes(request.method)) return privateJson({ error: "Method not allowed" }, 405);
  const auth = await requireAdmin(request);
  if (auth.response) return auth.response;
  const id = new URL(request.url).searchParams.get("id") || "";
  try {
    if (request.method === "GET") return privateJson({ submissions: await listAll(auth.db) });
    if (request.method === "DELETE") {
      await deleteSubmission(auth.db, id);
      return privateJson({ deleted: true });
    }
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return privateJson({ error: "Send JSON." }, 400);
    const submission = await reviewSubmission(auth.db, id, body, auth.user.display_name || auth.user.email || auth.user.id);
    return privateJson({ submission });
  } catch (error) {
    if (error instanceof SubmissionError) return privateJson({ error: error.message }, error.status);
    return privateJson({ error: "Couldn't update the submission. Try again." }, 500);
  }
}
