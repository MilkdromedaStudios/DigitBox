// Downloads the Webblox host page and the epoxy Wisp client into public/blox/,
// where wrangler uploads them as static assets. The Roblox engine itself is
// NOT downloaded: the Worker streams it from Roblox's CDN on demand.
//
// Run from cloudflare/webblox-worker:   node scripts/fetch-client.mjs
// Needs Node 18 or newer.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Pinned so a change upstream cannot silently change what you deploy.
// To update, replace with a newer commit from github.com/x8rr/webblox-built.
const WEBBLOX_COMMIT = "2a6ce05ed603c354f0dc6684b082c00ad69ebd6b";
const EPOXY_VERSION = "3.0.1";

const FILES = [
  ["index.html", `https://raw.githubusercontent.com/x8rr/webblox-built/${WEBBLOX_COMMIT}/webblox/index.html`],
  ["host.js", `https://raw.githubusercontent.com/x8rr/webblox-built/${WEBBLOX_COMMIT}/webblox/host.js`],
  ["host.css", `https://raw.githubusercontent.com/x8rr/webblox-built/${WEBBLOX_COMMIT}/webblox/host.css`],
  ["sw.js", `https://raw.githubusercontent.com/x8rr/webblox-built/${WEBBLOX_COMMIT}/webblox/sw.js`],
  ["epoxy.mjs", `https://cdn.jsdelivr.net/npm/@mercuryworkshop/epoxy-transport@${EPOXY_VERSION}/dist/index.mjs`],
];

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "blox");

await mkdir(OUT, { recursive: true });
for (const [name, url] of FILES) {
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`Failed to download ${name}: HTTP ${res.status} from ${url}`);
    process.exit(1);
  }
  const body = Buffer.from(await res.arrayBuffer());
  await writeFile(join(OUT, name), body);
  console.log(`saved public/blox/${name} (${(body.length / 1024).toFixed(0)} KB)`);
}
console.log("Done. Next: npx wrangler deploy");
