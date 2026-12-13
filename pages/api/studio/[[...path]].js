import { handleStudio } from "../../../lib/platform/studio.mjs";
import { platformEnvFromProcess } from "../../../lib/platform/core.mjs";

// DigitBox 3.0 platform API (see lib/platform/studio.mjs and docs/DIGITBOX_3.md).
export const config = { runtime: "edge" };

export default function handler(request) {
  return handleStudio(request, platformEnvFromProcess());
}
