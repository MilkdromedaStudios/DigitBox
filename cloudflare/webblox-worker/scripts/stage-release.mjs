// Stages a Webblox player release into the private R2 bucket the Worker reads.
//
// Run from cloudflare/webblox-worker (after `npx wrangler login`):
//   node scripts/stage-release.mjs preview-2
//   node scripts/stage-release.mjs preview-2 version-0123456789abcdef   (pin a build)
//   add --local to put the files in `wrangler dev`'s local R2 instead
//
// It downloads, into staging/<release>/:
//   index.html, host.js, host.css, sw.js  from x8rr/webblox-built (pinned commit)
//   epoxy.mjs                             from @mercuryworkshop/epoxy-transport
//   engine/WasmPlayer.js, WebClient.js, WebClient.wasm, WebClient.fsindex.txt,
//   audio-processor-fast.js
//                                         from Roblox's CDN (setup.rbxcdn.com)
//   engine/version.json, engine/PinnedFlags.json  (written here)
// then uploads every file to r2://<bucket>/<release>/... with wrangler.
// Other engine files are streamed from Roblox's CDN by the Worker on demand.
// Afterwards set RELEASE = "<release>" in wrangler.toml and redeploy.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WEBBLOX_COMMIT = "2a6ce05ed603c354f0dc6684b082c00ad69ebd6b";
const EPOXY_VERSION = "3.0.1";
const CLIENT_VERSION_URL = "https://clientsettings.roblox.com/v2/client-version/WebClientApp";
const FLAGS_URL = "https://clientsettingscdn.roblox.com/v2/settings/application/WebClientApp";
const CDN = "https://setup.rbxcdn.com/webclient";
const ENGINE_CORE = ["WasmPlayer.js", "WebClient.js", "WebClient.wasm", "WebClient.fsindex.txt", "audio-processor-fast.js"];
const RELEASE_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const VERSION_RE = /^version-[0-9a-f]{16}$/;
const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json", txt: "text/plain; charset=utf-8", wasm: "application/wasm" };

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const local = args.includes("--local");
const [release, pinned] = args.filter((arg) => arg !== "--local");
if (!RELEASE_RE.test(release || "")) {
  console.error("Usage: node scripts/stage-release.mjs <release-name> [version-xxxxxxxxxxxxxxxx]");
  console.error("Use a new release name each time, for example preview-2.");
  process.exit(1);
}
if (pinned !== undefined && !VERSION_RE.test(pinned)) {
  console.error(`"${pinned}" is not a Roblox engine version (version-<16 hex>).`);
  process.exit(1);
}

const toml = await readFile(join(ROOT, "wrangler.toml"), "utf8");
const bucket = /bucket_name\s*=\s*"([^"]+)"/.exec(toml)?.[1];
if (!bucket) {
  console.error("Could not find bucket_name in wrangler.toml.");
  process.exit(1);
}

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

const out = join(ROOT, "staging", release);
const files = [];
async function save(path, body) {
  await mkdir(dirname(join(out, path)), { recursive: true });
  await writeFile(join(out, path), body);
  files.push(path);
  console.log(`saved ${path} (${(body.length / 1024 / 1024).toFixed(1)} MB)`);
}

const raw = `https://raw.githubusercontent.com/x8rr/webblox-built/${WEBBLOX_COMMIT}/webblox`;
for (const name of ["index.html", "host.js", "host.css", "sw.js"]) await save(name, await download(`${raw}/${name}`));
await save("epoxy.mjs", await download(`https://cdn.jsdelivr.net/npm/@mercuryworkshop/epoxy-transport@${EPOXY_VERSION}/dist/index.mjs`));

let upload = pinned;
let version = null;
if (!upload) {
  const live = JSON.parse((await download(CLIENT_VERSION_URL)).toString("utf8"));
  upload = live.clientVersionUpload;
  version = live.version ?? null;
  if (!VERSION_RE.test(upload || "")) throw new Error("Unexpected client-version response from Roblox.");
}
const source = `${CDN}/${upload}-RobloxWebClient`;
console.log(`engine ${upload}`);
for (const name of ENGINE_CORE) await save(`engine/${name}`, await download(`${source}/${name}`));
const flags = JSON.parse((await download(FLAGS_URL)).toString("utf8"));
const pinnedAt = new Date().toISOString();
await save("engine/PinnedFlags.json", Buffer.from(JSON.stringify({ engine: upload, pinnedAt, applicationSettings: flags.applicationSettings })));
await save("engine/version.json", Buffer.from(JSON.stringify({ clientVersionUpload: upload, version, source, complete: true, fetchedAt: pinnedAt }, null, 2)));

console.log(`\nUploading ${files.length} files to r2://${bucket}/${release}/`);
let failures = 0;
for (const path of files) {
  const type = TYPES[path.split(".").pop()] || "application/octet-stream";
  const result = spawnSync(
    "npx",
    ["wrangler", "r2", "object", "put", `${bucket}/${release}/${path}`, "--file", join(out, path), "--content-type", type, local ? "--local" : "--remote"],
    { stdio: "inherit", cwd: ROOT, shell: process.platform === "win32" }
  );
  if (result.status !== 0) {
    console.error(`FAILED ${path}`);
    failures++;
  }
}
if (failures) {
  console.error(`${failures} upload(s) failed. Fix the error above and run the script again.`);
  process.exit(1);
}
console.log(`\nDone. Set RELEASE = "${release}" in wrangler.toml, then run: npm run deploy`);
