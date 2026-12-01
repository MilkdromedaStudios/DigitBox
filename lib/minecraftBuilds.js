// digitbox/lib/minecraftBuilds.js
//
// Where the Minecraft page gets its builds from. Each build is one standalone
// HTML file in the public MilkdromedaStudios/all-of-eaglercraft repository.
// Several "backends" can serve that repository, tried in order, so the page
// keeps working when one of them is rate limited, down or blocked:
//
//   Catalog (the list of builds)
//     1. GitHub's API (uses GITHUB_TOKEN when set: 5,000 requests an hour
//        instead of 60 shared by every visitor on the same edge IP)
//     2. data/minecraft-builds.json, a snapshot bundled with the site
//
//   Game files (one build's HTML)
//     1. MINECRAFT_MIRROR_URL, an optional mirror of the repository's files,
//        e.g. a public Cloudflare R2 bucket (see docs/MINECRAFT_PROJECTS.md)
//     2. raw.githubusercontent.com
//     3. github.com/<repo>/raw/<branch>/..., GitHub's second address for the
//        same file, which some networks allow when the first is blocked
//
// Edge runtime only (Cloudflare Pages / Vercel Edge).

import snapshot from "../data/minecraft-builds.json";

export const MINECRAFT_REPO = "MilkdromedaStudios/all-of-eaglercraft";
export const MINECRAFT_BRANCH = "main";
export const MINECRAFT_REPO_URL = "https://github.com/" + MINECRAFT_REPO;

// The build the Minecraft page spotlights. Matched by file name, so a renamed
// file falls back to the first file whose name contains "Aerospace".
export const FEATURED_BUILD = "Aerospace Client 26.3.html";

// No arbitrary URLs, parent directories, path separators, or dotfiles.
const BUILD_FILE = /^[a-z0-9][a-z0-9_(). -]{0,240}\.html$/i;

export function isBuildFile(name) {
  return typeof name === "string" && BUILD_FILE.test(name) && !name.includes("..");
}

function githubHeaders() {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "DigitBox" };
  const token = (process.env && process.env.GITHUB_TOKEN) || "";
  if (token) headers.Authorization = "Bearer " + token;
  return headers;
}

async function fromGitHubApi() {
  const url = "https://api.github.com/repos/" + MINECRAFT_REPO + "/git/trees/" + MINECRAFT_BRANCH + "?recursive=1";
  const response = await fetch(url, { headers: githubHeaders(), cf: { cacheTtl: 600, cacheEverything: true } });
  if (!response.ok) throw new Error("GitHub API answered HTTP " + response.status);
  const result = await response.json();
  if (!Array.isArray(result.tree)) throw new Error("GitHub returned an invalid file list");
  const files = result.tree
    .filter((entry) => entry.type === "blob" && isBuildFile(entry.path))
    .map((entry) => ({ name: entry.path, size: entry.size || 0 }));
  if (!files.length) throw new Error("GitHub returned no builds");
  return { files, truncated: Boolean(result.truncated) };
}

function fromSnapshot() {
  const files = (snapshot.files || []).filter((file) => isBuildFile(file.name));
  return { files, truncated: false, capturedAt: snapshot.captured_at || "" };
}

// { files: [{ name, size }], backend, truncated, capturedAt?, warnings }
export async function loadCatalog() {
  const warnings = [];
  try {
    return { ...(await fromGitHubApi()), backend: "github-api", warnings };
  } catch (error) {
    warnings.push("github-api: " + (error && error.message ? error.message : "unavailable"));
  }
  return { ...fromSnapshot(), backend: "snapshot", warnings };
}

// The URLs one build can be fetched from, best first.
export function buildSources(file) {
  const encoded = encodeURIComponent(file);
  const sources = [];
  const mirror = String((process.env && process.env.MINECRAFT_MIRROR_URL) || "").trim().replace(/\/+$/, "");
  if (/^https:\/\//i.test(mirror)) sources.push({ backend: "mirror", url: mirror + "/" + encoded });
  sources.push({ backend: "github-raw", url: "https://raw.githubusercontent.com/" + MINECRAFT_REPO + "/" + MINECRAFT_BRANCH + "/" + encoded });
  sources.push({ backend: "github", url: "https://github.com/" + MINECRAFT_REPO + "/raw/" + MINECRAFT_BRANCH + "/" + encoded });
  return sources;
}

// Headers for a build streamed to the browser as a page of DigitBox.
export function gameHeaders(backend, length) {
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Content-Disposition": "inline",
    "Cache-Control": "public, max-age=600, s-maxage=3600",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-DigitBox-Backend": backend,
  });
  if (length) headers.set("Content-Length", length);
  return headers;
}

// Fetch the first source that has the file. Resolves to
// { response, backend } or { status, message } when none could serve it.
export async function fetchFirst(sources, method) {
  let notFound = 0;
  for (const source of sources) {
    try {
      const upstream = await fetch(source.url, { method, redirect: "follow", cf: { cacheTtl: 3600, cacheEverything: true } });
      if (upstream.ok) return { response: upstream, backend: source.backend };
      if (upstream.status === 404) notFound += 1;
      if (upstream.body) upstream.body.cancel().catch(() => {});
    } catch {
      // Try the next backend.
    }
  }
  if (notFound === sources.length) return { status: 404, message: "Game not found in the public repository." };
  return { status: 502, message: "None of DigitBox's game sources could serve this build right now. Try again shortly." };
}
