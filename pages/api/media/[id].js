import { serveMedia } from "../../../lib/platform/play.mjs";
import { platformEnvFromProcess } from "../../../lib/platform/core.mjs";

// GET /api/media/<id>: an uploaded community or game-page image.
export const config = { runtime: "edge" };

export default function handler(request) {
  return serveMedia(request, platformEnvFromProcess());
}
