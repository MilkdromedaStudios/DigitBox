import { handleAdmin } from "../../../lib/platform/admin.mjs";
import { platformEnvFromProcess } from "../../../lib/platform/core.mjs";

// DigitBox 3.0 platform API (see lib/platform/admin.mjs and docs/DIGITBOX_3.md).
export const config = { runtime: "edge" };

export default function handler(request) {
  return handleAdmin(request, platformEnvFromProcess());
}
