// Studio storage: content-addressed, per-user blobs.
//
// Every file a creator saves is stored once per owner under its SHA-256:
//   R2 key  u/<ownerId>/b/<sha256>
// Project files, saved versions, published builds and media all point at
// blobs by hash, so snapshots and builds cost no extra storage for files that
// didn't change, a published build can never be altered by later edits, and
// one user's keys can never collide with (or be guessed into) another's.
//
// Production uses the R2 bucket bound as STUDIO_BUCKET (digitbox-studio).
// Without that binding (local dev, tests, a preview deployment) small objects
// fall back to the D1 studio_objects table so features still work; the
// fallback refuses objects over 1.5 MB.

import { fail, now } from "./core.mjs";
import { sha256Hex } from "../accountSecurity.js";

const D1_OBJECT_LIMIT = 1.5 * 1024 * 1024;

const TYPES = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  glb: "model/gltf-binary",
  gltf: "model/gltf+json",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  wasm: "application/wasm",
};

export const TEXT_EXTENSIONS = new Set(["html", "htm", "js", "mjs", "css", "json", "txt", "md", "csv", "xml", "svg", "gltf"]);
export const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export function extensionOf(path) {
  const match = /\.([a-z0-9]+)$/i.exec(path);
  return match ? match[1].toLowerCase() : "";
}

export function contentTypeFor(path) {
  return TYPES[extensionOf(path)] || "";
}

// Project paths: relative, forward slashes, no dot segments, safe characters.
export function cleanPath(value) {
  const path = String(value || "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!path || path.length > 160) fail(400, "File paths must be 1 to 160 characters.", "invalid_path");
  const parts = path.split("/");
  if (parts.length > 6) fail(400, "Folders can be at most 5 deep.", "invalid_path");
  for (const part of parts) {
    if (!part || part === "." || part === ".." || part.startsWith(".") || !/^[A-Za-z0-9._ -]+$/.test(part)) {
      fail(400, `"${path}" isn't a valid file path. Use letters, numbers, dots, dashes, underscores and spaces.`, "invalid_path");
    }
  }
  if (!contentTypeFor(path)) fail(415, `Files of type .${extensionOf(path) || "?"} can't be uploaded to Studio.`, "unsupported_type");
  return path;
}

function startsWith(bytes, signature, offset = 0) {
  return signature.every((value, index) => bytes[offset + index] === value);
}

// Binary uploads must really be what their extension says.
export function validateContent(path, bytes) {
  const ext = extensionOf(path);
  const ok = {
    png: () => startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]),
    jpg: () => startsWith(bytes, [0xff, 0xd8, 0xff]),
    jpeg: () => startsWith(bytes, [0xff, 0xd8, 0xff]),
    gif: () => startsWith(bytes, [0x47, 0x49, 0x46, 0x38]),
    webp: () => startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8),
    wasm: () => startsWith(bytes, [0x00, 0x61, 0x73, 0x6d]),
    glb: () => startsWith(bytes, [0x67, 0x6c, 0x54, 0x46]),
    woff: () => startsWith(bytes, [0x77, 0x4f, 0x46, 0x46]),
    woff2: () => startsWith(bytes, [0x77, 0x4f, 0x46, 0x32]),
    mp3: () => startsWith(bytes, [0x49, 0x44, 0x33]) || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0),
    ogg: () => startsWith(bytes, [0x4f, 0x67, 0x67, 0x53]),
    wav: () => startsWith(bytes, [0x52, 0x49, 0x46, 0x46]),
  }[ext];
  if (ok && !ok()) fail(415, `${path} doesn't look like a real .${ext} file.`, "content_mismatch");
  if (TEXT_EXTENSIONS.has(ext)) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      fail(415, `${path} must be UTF-8 text.`, "content_mismatch");
    }
  }
}

export function blobKey(ownerId, hash) {
  return `u/${ownerId}/b/${hash}`;
}

export async function hashBytes(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------- backends

function d1Backend(db) {
  return {
    kind: "d1",
    async put(key, bytes, contentType) {
      if (bytes.byteLength > D1_OBJECT_LIMIT) {
        fail(507, "Large files need the Studio R2 bucket, which isn't connected on this deployment.", "storage_unavailable");
      }
      await db
        .prepare("INSERT INTO studio_objects (key, body, content_type, size, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(key) DO NOTHING")
        .bind(key, bytes, contentType, bytes.byteLength, now())
        .run();
    },
    async get(key) {
      const row = await db.prepare("SELECT body, content_type FROM studio_objects WHERE key = ?1").bind(key).first();
      if (!row) return null;
      const body = row.body instanceof Uint8Array ? row.body : new Uint8Array(row.body);
      return { bytes: body, contentType: row.content_type };
    },
    async delete(keys) {
      for (const key of keys) await db.prepare("DELETE FROM studio_objects WHERE key = ?1").bind(key).run();
    },
  };
}

function r2Backend(bucket) {
  return {
    kind: "r2",
    async put(key, bytes, contentType) {
      await bucket.put(key, bytes, {
        httpMetadata: { contentType, cacheControl: "public, max-age=31536000, immutable" },
      });
    },
    async get(key) {
      const object = await bucket.get(key);
      if (!object) return null;
      return { bytes: new Uint8Array(await object.arrayBuffer()), contentType: object.httpMetadata?.contentType || "application/octet-stream" };
    },
    async delete(keys) {
      for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000));
    },
  };
}

export function storageBackend(env) {
  return env.STUDIO_BUCKET ? r2Backend(env.STUDIO_BUCKET) : d1Backend(env.DB);
}

// ---------------------------------------------------------------- usage

export async function storageUsed(db, ownerId) {
  const row = await db.prepare("SELECT COALESCE(SUM(size), 0) AS used, COUNT(*) AS files FROM studio_blobs WHERE owner_id = ?1").bind(ownerId).first();
  return { used: Number(row?.used || 0), blobs: Number(row?.files || 0) };
}

// Stores bytes for an owner, enforcing upload size and total storage quotas.
// Returns { hash, size, contentType, created }.
export async function putBlob(env, ownerId, path, bytes, quotas) {
  const db = env.DB;
  if (bytes.byteLength > quotas.maxUploadBytes) {
    fail(413, `${path} is ${formatBytes(bytes.byteLength)}; your upload limit is ${formatBytes(quotas.maxUploadBytes)} per file.`, "upload_too_large", { limit: quotas.maxUploadBytes });
  }
  validateContent(path, bytes);
  const contentType = contentTypeFor(path);
  const hash = await hashBytes(bytes);
  const existing = await db.prepare("SELECT size FROM studio_blobs WHERE owner_id = ?1 AND hash = ?2").bind(ownerId, hash).first();
  if (existing) return { hash, size: bytes.byteLength, contentType, created: false };
  const { used } = await storageUsed(db, ownerId);
  if (used + bytes.byteLength > quotas.storageBytes) {
    fail(507, `Saving this would use ${formatBytes(used + bytes.byteLength)} of your ${formatBytes(quotas.storageBytes)} Studio storage. Delete old versions or files, or upgrade to DigitBox VIP.`, "storage_quota", { used, limit: quotas.storageBytes });
  }
  await storageBackend(env).put(blobKey(ownerId, hash), bytes, contentType);
  await db
    .prepare("INSERT INTO studio_blobs (owner_id, hash, size, content_type, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(owner_id, hash) DO NOTHING")
    .bind(ownerId, hash, bytes.byteLength, contentType, now())
    .run();
  return { hash, size: bytes.byteLength, contentType, created: true };
}

export async function getBlob(env, ownerId, hash) {
  if (!/^[a-f0-9]{64}$/.test(hash)) return null;
  return storageBackend(env).get(blobKey(ownerId, hash));
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(1).replace(/\.0$/, "") + " GB";
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1).replace(/\.0$/, "") + " MB";
  if (n >= 1024) return Math.round(n / 1024) + " KB";
  return n + " B";
}

// ---------------------------------------------------------------- cleanup

function manifestHashes(text, into) {
  try {
    const manifest = JSON.parse(text);
    for (const entry of Object.values(manifest || {})) if (entry && entry.hash) into.add(entry.hash);
  } catch {
    /* a corrupt manifest references nothing */
  }
}

// Deletes an owner's blobs that no project file, version, build or media
// item references any more. Blobs younger than `graceMs` are kept so a save
// that is mid-flight (blob stored, file row not yet written) is never lost.
export async function cleanupOrphans(env, ownerId, { graceMs = 60 * 60 * 1000 } = {}) {
  const db = env.DB;
  const referenced = new Set();
  const projects = await db.prepare("SELECT id FROM studio_projects WHERE owner_id = ?1").bind(ownerId).all();
  const projectIds = (projects.results || []).map((row) => row.id);
  for (const projectId of projectIds) {
    const files = await db.prepare("SELECT blob_hash FROM studio_files WHERE project_id = ?1").bind(projectId).all();
    for (const row of files.results || []) referenced.add(row.blob_hash);
    const versions = await db.prepare("SELECT manifest FROM studio_versions WHERE project_id = ?1").bind(projectId).all();
    for (const row of versions.results || []) manifestHashes(row.manifest, referenced);
  }
  const builds = await db.prepare("SELECT manifest FROM studio_builds WHERE owner_id = ?1").bind(ownerId).all();
  for (const row of builds.results || []) manifestHashes(row.manifest, referenced);
  const media = await db.prepare("SELECT blob_hash FROM media_items WHERE owner_id = ?1").bind(ownerId).all();
  for (const row of media.results || []) referenced.add(row.blob_hash);

  const blobs = await db.prepare("SELECT hash, size, created_at FROM studio_blobs WHERE owner_id = ?1").bind(ownerId).all();
  const cutoff = now() - graceMs;
  const orphans = (blobs.results || []).filter((row) => !referenced.has(row.hash) && Number(row.created_at) < cutoff);
  if (!orphans.length) return { deleted: 0, freed: 0 };
  await storageBackend(env).delete(orphans.map((row) => blobKey(ownerId, row.hash)));
  for (const row of orphans) await db.prepare("DELETE FROM studio_blobs WHERE owner_id = ?1 AND hash = ?2").bind(ownerId, row.hash).run();
  return { deleted: orphans.length, freed: orphans.reduce((sum, row) => sum + Number(row.size), 0) };
}

// Base64 helpers for JSON uploads (the IDE sends text as text and binary
// files as base64; both are bounded by readJson's byte limit).
export function decodeBase64(text) {
  const clean = String(text || "").replace(/^data:[^,]*,/, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) fail(400, "Invalid file data.", "bad_upload");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function encodeBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export { sha256Hex };
