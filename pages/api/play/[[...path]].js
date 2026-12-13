import { handlePlay } from "../../../lib/platform/play.mjs";
import { platformEnvFromProcess } from "../../../lib/platform/core.mjs";

// DigitBox 3.0 platform API (see lib/platform/play.mjs and docs/DIGITBOX_3.md).
export const config = { runtime: "edge" };

export default function handler(request) {
  return handlePlay(request, platformEnvFromProcess());
}
