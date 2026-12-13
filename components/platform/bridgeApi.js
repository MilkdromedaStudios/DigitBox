import { getCloudAuthToken } from "../../lib/account";

export { api } from "../../lib/platformClient";

export function getTokenSafe() {
  try {
    return getCloudAuthToken();
  } catch {
    return "";
  }
}
