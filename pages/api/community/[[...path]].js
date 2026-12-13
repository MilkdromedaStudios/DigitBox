import { handleCommunity } from "../../../lib/platform/community.mjs";
import { platformEnvFromProcess } from "../../../lib/platform/core.mjs";

// DigitBox 3.0 platform API (see lib/platform/community.mjs and docs/DIGITBOX_3.md).
export const config = { runtime: "edge" };

export default function handler(request) {
  return handleCommunity(request, platformEnvFromProcess());
}
