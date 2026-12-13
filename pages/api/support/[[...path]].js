import { handleSupport } from "../../../lib/platform/support.mjs";
import { platformEnvFromProcess } from "../../../lib/platform/core.mjs";

// DigitBox 3.0 platform API (see lib/platform/support.mjs and docs/DIGITBOX_3.md).
export const config = { runtime: "edge" };

export default function handler(request) {
  return handleSupport(request, platformEnvFromProcess());
}
