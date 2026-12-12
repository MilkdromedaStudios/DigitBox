import { handleWarRequest } from "../../lib/warVotes.mjs";

export const config = { runtime: "edge" };

// Votes go to the `deepforge` R2 bucket, bound to the Cloudflare Pages
// project as BUCKET. next-on-pages exposes bindings on process.env. Without
// the binding (local dev, Vercel) the route answers 503 and the page says
// voting is not connected.
function deepforgeBucket() {
  const bucket = process.env.BUCKET;
  return bucket && typeof bucket.put === "function" && typeof bucket.list === "function" ? bucket : null;
}

export default async function handler(request) {
  try {
    return await handleWarRequest(request, deepforgeBucket(), { salt: process.env.WAR_IP_SALT || "digitbox-war" });
  } catch (_) {
    return new Response(JSON.stringify({ error: "Voting is busy. Please try again." }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
}
