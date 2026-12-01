// digitbox/lib/minecraftSubmissions.js
//
// Community Minecraft (Eaglercraft) builds that visitors submit from the
// Minecraft page. A submission is only a link to a standalone .html build on
// GitHub; DigitBox stores the link, not the file. Nothing a visitor submits is
// shown to anyone else until an admin approves it at /admin/minecraft.
//
// Stored in the Cloudflare D1 database the site already uses for accounts:
//
//   minecraft_submissions  one row per submission (see SCHEMA)
//
// Only GitHub links are accepted, and they're turned into
// raw.githubusercontent.com URLs. That keeps the play endpoint from being used
// to fetch arbitrary hosts, and every approved build has public source.

import { MINECRAFT_REPO } from "./minecraftBuilds.js";

export const CATEGORIES = ["Vanilla", "WASM", "Clients", "Modpacks", "Classic"];
export const STATUSES = ["pending", "approved", "rejected"];
export const LIMITS = { name: 80, description: 300, author: 60, contact: 120, url: 400 };
// Per visitor per day, and pending submissions waiting for review in total.
const DAILY_LIMIT = 5;
const PENDING_LIMIT = 300;
// The rate-limit hash is cleared once it's no longer needed.
const HASH_TTL_MS = 2 * 24 * 60 * 60 * 1000;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS minecraft_submissions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    source_url TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT '',
    contact TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    submitter_hash TEXT NOT NULL DEFAULT '',
    reviewed_by TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS minecraft_submissions_status ON minecraft_submissions (status, updated_at)`,
  `CREATE INDEX IF NOT EXISTS minecraft_submissions_hash ON minecraft_submissions (submitter_hash, created_at)`,
];

let schemaReady = null;
export function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

export class SubmissionError extends Error {
  constructor(message, status = 400, field = "") {
    super(message);
    this.status = status;
    this.field = field;
  }
}

const SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;

// A GitHub link to an .html file, as its raw.githubusercontent.com URL, or "".
// Accepts github.com/<owner>/<repo>/blob/<ref>/<path>.html,
// github.com/<owner>/<repo>/raw/<ref>/<path>.html and
// raw.githubusercontent.com/<owner>/<repo>/<ref>/<path>.html.
export function toRawGitHubUrl(input) {
  let url;
  try {
    url = new URL(String(input || "").trim());
  } catch {
    return "";
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
  const host = url.hostname.toLowerCase();
  let parts;
  try {
    parts = url.pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
  } catch {
    return "";
  }
  let owner, repo, rest;
  if (host === "github.com" || host === "www.github.com") {
    if (parts.length < 5 || (parts[2] !== "blob" && parts[2] !== "raw")) return "";
    [owner, repo] = parts;
    rest = parts.slice(3);
  } else if (host === "raw.githubusercontent.com") {
    if (parts.length < 4) return "";
    [owner, repo] = parts;
    rest = parts.slice(2);
  } else {
    return "";
  }
  if (!SEGMENT.test(owner) || !SEGMENT.test(repo)) return "";
  if (rest.some((part) => !part || part === "." || part === ".." || /[\\\u0000-\u001f]/.test(part))) return "";
  if (!/\.html?$/i.test(rest[rest.length - 1])) return "";
  return "https://raw.githubusercontent.com/" + [owner, repo, ...rest].map(encodeURIComponent).join("/");
}

function text(value, max) {
  return String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

// { value } or { errors: { field: message } }
export function validateSubmission(body) {
  const errors = {};
  const input = body && typeof body === "object" ? body : {};
  const name = text(input.name, LIMITS.name + 1);
  const sourceUrl = String(input.url || "").trim();
  const url = sourceUrl.length <= LIMITS.url ? toRawGitHubUrl(sourceUrl) : "";
  const category = CATEGORIES.includes(input.category) ? input.category : "";
  const description = text(input.description, LIMITS.description + 1);
  const author = text(input.author, LIMITS.author + 1);
  const contact = text(input.contact, LIMITS.contact + 1);

  if (name.length < 3) errors.name = "Give the build a name (at least 3 characters).";
  else if (name.length > LIMITS.name) errors.name = "Keep the name under " + LIMITS.name + " characters.";
  if (!url) errors.url = "Paste a GitHub link to an .html build, like github.com/you/repo/blob/main/build.html.";
  else if (url.toLowerCase().startsWith(("https://raw.githubusercontent.com/" + MINECRAFT_REPO + "/").toLowerCase())) {
    errors.url = "That build is already in the DigitBox library.";
  }
  if (!category) errors.category = "Pick a category.";
  if (description.length > LIMITS.description) errors.description = "Keep the description under " + LIMITS.description + " characters.";
  if (author.length > LIMITS.author) errors.author = "Keep the creator name under " + LIMITS.author + " characters.";
  if (contact.length > LIMITS.contact) errors.contact = "Keep the contact under " + LIMITS.contact + " characters.";
  if (input.agree !== true) errors.agree = "Confirm you have the right to share this build.";
  if (Object.keys(errors).length) return { errors };
  return { value: { name, url, sourceUrl, category, description, author, contact } };
}

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(9)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function isSubmissionId(id) {
  return typeof id === "string" && /^[a-f0-9]{18}$/.test(id);
}

function rowToPublic(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    description: row.description,
    author: row.author,
    size: row.size,
    sourceUrl: row.source_url,
    approvedAt: row.updated_at,
  };
}

function rowToAdmin(row) {
  return { ...rowToPublic(row), url: row.url, contact: row.contact, status: row.status, reviewedBy: row.reviewed_by, createdAt: row.created_at, updatedAt: row.updated_at };
}

// Approved builds, newest first, for everyone.
export async function listApproved(db) {
  await ensureSchema(db);
  const { results } = await db.prepare("SELECT * FROM minecraft_submissions WHERE status = 'approved' ORDER BY updated_at DESC LIMIT 500").all();
  return (results || []).map(rowToPublic);
}

export async function listAll(db) {
  await ensureSchema(db);
  const { results } = await db
    .prepare("SELECT * FROM minecraft_submissions ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, created_at DESC LIMIT 1000")
    .all();
  return (results || []).map(rowToAdmin);
}

export async function getApproved(db, id) {
  if (!isSubmissionId(id)) return null;
  await ensureSchema(db);
  return db.prepare("SELECT * FROM minecraft_submissions WHERE id = ?1 AND status = 'approved'").bind(id).first();
}

// raw.githubusercontent.com/<owner>/<repo>/<ref>/<path> with <ref> replaced
// by the commit it points to now, so the approved build can't change after
// review. Left as it is when GitHub can't say (e.g. rate limited).
async function pinToCommit(url) {
  const match = url.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/);
  if (!match) return url;
  const [, owner, repo, ref, path] = match;
  if (/^[a-f0-9]{40}$/i.test(ref)) return url;
  const headers = { Accept: "application/vnd.github.sha", "User-Agent": "DigitBox" };
  if (process.env && process.env.GITHUB_TOKEN) headers.Authorization = "Bearer " + process.env.GITHUB_TOKEN;
  const response = await fetch("https://api.github.com/repos/" + owner + "/" + repo + "/commits/" + ref, { headers }).catch(() => null);
  const sha = response && response.ok ? (await response.text()).trim() : "";
  return /^[a-f0-9]{40}$/i.test(sha) ? "https://raw.githubusercontent.com/" + owner + "/" + repo + "/" + sha + "/" + path : url;
}

// Check the link really is a reachable file before storing it.
async function probe(url) {
  const response = await fetch(url, { method: "HEAD", redirect: "follow" }).catch(() => null);
  if (!response) throw new SubmissionError("Couldn't reach GitHub to check the link. Try again.", 502, "url");
  if (response.status === 404) throw new SubmissionError("GitHub says that file doesn't exist. Check the link, and that the repository is public.", 400, "url");
  if (!response.ok) throw new SubmissionError("GitHub couldn't serve that file (HTTP " + response.status + ").", 400, "url");
  return Number(response.headers.get("Content-Length")) || 0;
}

export async function createSubmission(db, value, submitterHash) {
  await ensureSchema(db);
  const now = Date.now();
  await db.prepare("UPDATE minecraft_submissions SET submitter_hash = '' WHERE submitter_hash != '' AND created_at < ?1").bind(now - HASH_TTL_MS).run();
  const [recent, pending, duplicate] = await Promise.all([
    submitterHash
      ? db.prepare("SELECT COUNT(*) AS n FROM minecraft_submissions WHERE submitter_hash = ?1 AND created_at > ?2").bind(submitterHash, now - 86400000).first()
      : { n: 0 },
    db.prepare("SELECT COUNT(*) AS n FROM minecraft_submissions WHERE status = 'pending'").first(),
    db.prepare("SELECT status FROM minecraft_submissions WHERE (url = ?1 OR source_url = ?2) AND status != 'rejected' LIMIT 1").bind(value.url, value.sourceUrl).first(),
  ]);
  if (recent && recent.n >= DAILY_LIMIT) throw new SubmissionError("You've sent " + DAILY_LIMIT + " builds today. Try again tomorrow.", 429);
  if (pending && pending.n >= PENDING_LIMIT) throw new SubmissionError("The review queue is full right now. Try again in a few days.", 503);
  if (duplicate) throw new SubmissionError(duplicate.status === "approved" ? "That build is already in the library." : "That build is already waiting for review.", 409, "url");
  const size = await probe(value.url);
  const url = await pinToCommit(value.url);
  const id = randomId();
  await db
    .prepare(
      "INSERT INTO minecraft_submissions (id, name, url, source_url, category, description, author, contact, size, status, submitter_hash, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pending', ?10, ?11, ?11)"
    )
    .bind(id, value.name, url, value.sourceUrl, value.category, value.description, value.author, value.contact, size, submitterHash || "", now)
    .run();
  return { id, status: "pending" };
}

// Change a submission's status (and optionally its name, category or
// description) from the admin page.
export async function reviewSubmission(db, id, changes, reviewer) {
  if (!isSubmissionId(id)) throw new SubmissionError("Unknown submission.", 404);
  await ensureSchema(db);
  const row = await db.prepare("SELECT * FROM minecraft_submissions WHERE id = ?1").bind(id).first();
  if (!row) throw new SubmissionError("Unknown submission.", 404);
  const next = { status: row.status, name: row.name, category: row.category, description: row.description };
  if (changes.status !== undefined) {
    if (!STATUSES.includes(changes.status)) throw new SubmissionError("Unknown status.", 400, "status");
    next.status = changes.status;
  }
  if (changes.name !== undefined) {
    const name = text(changes.name, LIMITS.name + 1);
    if (name.length < 3 || name.length > LIMITS.name) throw new SubmissionError("Names are 3 to " + LIMITS.name + " characters.", 400, "name");
    next.name = name;
  }
  if (changes.category !== undefined) {
    if (!CATEGORIES.includes(changes.category)) throw new SubmissionError("Unknown category.", 400, "category");
    next.category = changes.category;
  }
  if (changes.description !== undefined) next.description = text(changes.description, LIMITS.description);
  await db
    .prepare("UPDATE minecraft_submissions SET status = ?2, name = ?3, category = ?4, description = ?5, reviewed_by = ?6, submitter_hash = '', updated_at = ?7 WHERE id = ?1")
    .bind(id, next.status, next.name, next.category, next.description, String(reviewer || ""), Date.now())
    .run();
  return rowToAdmin({ ...row, ...next, reviewed_by: String(reviewer || ""), updated_at: Date.now() });
}

export async function deleteSubmission(db, id) {
  if (!isSubmissionId(id)) throw new SubmissionError("Unknown submission.", 404);
  await ensureSchema(db);
  await db.prepare("DELETE FROM minecraft_submissions WHERE id = ?1").bind(id).run();
}

// A one-way, daily-rotating hash of the visitor's IP address, used only for
// the daily submission limit. The IP itself is never stored.
export async function submitterHash(request) {
  const ip = request.headers.get("cf-connecting-ip") || (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || request.headers.get("x-real-ip") || "";
  if (!ip) return "";
  const day = new Date().toISOString().slice(0, 10);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("digitbox-mc:" + day + ":" + ip));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
