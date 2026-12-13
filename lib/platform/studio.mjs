// DigitBox Studio API: /api/studio/*
//
// Development and live games are separate by construction:
//   * The IDE edits a project's *draft* files (studio_files).
//   * Publishing snapshots the draft into an immutable version and build
//     (studio_versions + studio_builds, manifests of path -> blob hash).
//   * Players are only ever served the game's live_build_id, so unfinished
//     edits never reach a live game. Rolling back just points live_build_id
//     at an earlier build.
// Blobs belong to the project owner and count against the owner's quota,
// whoever (owner or collaborator) saved them.

import {
  assertNotSuspended,
  audit,
  authorCards,
  cleanEnum,
  cleanId,
  cleanText,
  assertAllowedText,
  dayKey,
  fail,
  getMemberProfile,
  intParam,
  json,
  newId,
  now,
  randomToken,
  rateLimit,
  readJson,
  requireDb,
  requireFlag,
  requireViewer,
  requireVip,
  resolvePlan,
  router,
  safeJson,
} from "./core.mjs";
import { cleanPath, cleanupOrphans, contentTypeFor, decodeBase64, encodeBase64, getBlob, putBlob, storageUsed, TEXT_EXTENSIONS, extensionOf, sha256Hex } from "./storage.mjs";
import { TEMPLATES, templateList } from "./templates.mjs";
import { createReleasePost } from "./community.mjs";
import { studioAi } from "./studioAi.mjs";

const MAX_FILES = 300;
const PREVIEW_MINUTES = 30;

// ---------------------------------------------------------------- access

export async function projectAccess(db, viewer, projectId, need = "view") {
  const project = await db.prepare("SELECT * FROM studio_projects WHERE id = ?1 AND deleted_at IS NULL").bind(cleanId(projectId, "project")).first();
  if (!project) fail(404, "That project wasn't found.", "not_found");
  let role = project.owner_id === viewer.id ? "owner" : null;
  if (!role) {
    const collab = await db.prepare("SELECT role FROM studio_collaborators WHERE project_id = ?1 AND user_id = ?2").bind(project.id, viewer.id).first();
    role = collab?.role || (viewer.admin ? "viewer" : null);
  }
  if (!role) fail(404, "That project wasn't found.", "not_found");
  const rank = { viewer: 1, editor: 2, owner: 3 };
  if (rank[role] < rank[need]) fail(403, need === "owner" ? "Only the project owner can do that." : "You can view this project but not edit it.", "forbidden");
  return { project, role };
}

async function ownerPlan(db, project, viewer) {
  return project.owner_id === viewer.id ? viewer.plan : resolvePlan(db, project.owner_id);
}

async function touch(db, projectId) {
  await db.prepare("UPDATE studio_projects SET updated_at = ?2 WHERE id = ?1").bind(projectId, now()).run();
}

async function draftManifest(db, projectId) {
  const { results } = await db.prepare("SELECT path, blob_hash, size, content_type FROM studio_files WHERE project_id = ?1 ORDER BY path").bind(projectId).all();
  const manifest = {};
  let total = 0;
  for (const row of results || []) {
    manifest[row.path] = { hash: row.blob_hash, size: Number(row.size), type: row.content_type };
    total += Number(row.size);
  }
  return { manifest, total, count: (results || []).length };
}

// ---------------------------------------------------------------- files

async function writeFile(env, project, plan, path, bytes) {
  const db = env.DB;
  const clean = cleanPath(path);
  const existing = await db.prepare("SELECT path FROM studio_files WHERE project_id = ?1 AND path = ?2").bind(project.id, clean).first();
  if (!existing) {
    const count = await db.prepare("SELECT COUNT(*) AS n FROM studio_files WHERE project_id = ?1").bind(project.id).first();
    if (Number(count?.n || 0) >= MAX_FILES) fail(403, `A project can have ${MAX_FILES} files.`, "too_many_files");
  }
  const blob = await putBlob(env, project.owner_id, clean, bytes, plan.quotas);
  await db
    .prepare(
      "INSERT INTO studio_files (project_id, path, blob_hash, size, content_type, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) " +
        "ON CONFLICT(project_id, path) DO UPDATE SET blob_hash = ?3, size = ?4, content_type = ?5, updated_at = ?6"
    )
    .bind(project.id, clean, blob.hash, blob.size, blob.contentType, now())
    .run();
  return { path: clean, size: blob.size, hash: blob.hash, type: blob.contentType };
}

function bytesFromBody(item) {
  if (typeof item.content === "string") return new TextEncoder().encode(item.content);
  if (typeof item.base64 === "string") return decodeBase64(item.base64);
  fail(400, "Send file content as text or base64.", "bad_upload");
}

// ---------------------------------------------------------------- versions

async function snapshot(db, project, viewer, label, kind) {
  const { manifest, total, count } = await draftManifest(db, project.id);
  if (!count) fail(400, "This project has no files yet.", "empty_project");
  const id = newId("v_");
  await db
    .prepare("INSERT INTO studio_versions (id, project_id, label, kind, manifest, total_size, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)")
    .bind(id, project.id, label, kind, JSON.stringify(manifest), total, viewer.id, now())
    .run();
  return { id, manifest, total };
}

// Keeps the newest `retain` versions. Versions that a build was made from
// are never pruned (their blobs are referenced by the build anyway).
async function pruneVersions(env, project, retain) {
  const db = env.DB;
  const { results } = await db
    .prepare(
      "SELECT v.id FROM studio_versions v WHERE v.project_id = ?1 AND NOT EXISTS (SELECT 1 FROM studio_builds b WHERE b.version_id = v.id) ORDER BY v.created_at DESC LIMIT -1 OFFSET ?2"
    )
    .bind(project.id, retain)
    .all();
  for (const row of results || []) await db.prepare("DELETE FROM studio_versions WHERE id = ?1").bind(row.id).run();
  return (results || []).length;
}

async function applyManifest(env, project, manifest) {
  const db = env.DB;
  const statements = [db.prepare("DELETE FROM studio_files WHERE project_id = ?1").bind(project.id)];
  for (const [path, entry] of Object.entries(manifest)) {
    statements.push(
      db
        .prepare("INSERT INTO studio_files (project_id, path, blob_hash, size, content_type, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
        .bind(project.id, path, entry.hash, entry.size, entry.type || contentTypeFor(path), now())
    );
  }
  await db.batch(statements);
}

// ---------------------------------------------------------------- views

async function gameRow(db, projectId) {
  return db.prepare("SELECT * FROM studio_games WHERE project_id = ?1").bind(projectId).first();
}

// Scheduled releases go live the first time anything reads the game after
// their time, so no cron job is required.
export async function promoteScheduled(db, game) {
  if (!game || !game.pending_build_id || !game.scheduled_at || Number(game.scheduled_at) > now()) return game;
  const t = now();
  await db
    .prepare("UPDATE studio_games SET live_build_id = pending_build_id, pending_build_id = NULL, scheduled_at = NULL, published_at = COALESCE(published_at, ?2), updated_at = ?2 WHERE id = ?1 AND pending_build_id = ?3")
    .bind(game.id, t, game.pending_build_id)
    .run();
  if (Number(game.announce) === 1 && game.status === "published" && !game.live_build_id) {
    await announce(db, game.owner_id, game).catch(() => {});
  }
  return db.prepare("SELECT * FROM studio_games WHERE id = ?1").bind(game.id).first();
}

export function gameView(game) {
  if (!game) return null;
  return {
    id: game.id,
    slug: game.slug,
    title: game.title,
    description: game.description,
    status: game.status,
    liveBuildId: game.live_build_id || null,
    pendingBuildId: game.pending_build_id || null,
    scheduledAt: game.scheduled_at ? Number(game.scheduled_at) : null,
    theme: safeJson(game.theme, {}),
    featured: Number(game.featured) === 1,
    announce: Number(game.announce) === 1,
    plays: Number(game.play_count || 0),
    publishedAt: game.published_at ? Number(game.published_at) : null,
    url: "/play/" + game.slug,
  };
}

function projectView(p, role) {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    template: p.template,
    engine: p.engine,
    entry: p.entry,
    parentProjectId: p.parent_project_id || null,
    createdAt: Number(p.created_at),
    updatedAt: Number(p.updated_at),
    role,
  };
}

// ---------------------------------------------------------------- handlers

async function overview({ request, env }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { results } = await db
    .prepare(
      "SELECT p.*, CASE WHEN p.owner_id = ?1 THEN 'owner' ELSE c.role END AS role, g.slug AS game_slug, g.status AS game_status " +
        "FROM studio_projects p LEFT JOIN studio_collaborators c ON c.project_id = p.id AND c.user_id = ?1 LEFT JOIN studio_games g ON g.project_id = p.id " +
        "WHERE p.deleted_at IS NULL AND (p.owner_id = ?1 OR c.user_id = ?1) ORDER BY p.updated_at DESC LIMIT 200"
    )
    .bind(viewer.id)
    .all();
  const usage = await storageUsed(db, viewer.id);
  const published = await db.prepare("SELECT COUNT(*) AS n FROM studio_games WHERE owner_id = ?1 AND status IN ('published','unlisted')").bind(viewer.id).first();
  return {
    projects: (results || []).map((p) => ({ ...projectView(p, p.role), game: p.game_slug ? { slug: p.game_slug, status: p.game_status } : null })),
    usage: { storageUsed: usage.used, ownedProjects: (results || []).filter((p) => p.owner_id === viewer.id).length, publishedGames: Number(published?.n || 0) },
    plan: { vip: viewer.vip, tier: viewer.plan.tier, quotas: viewer.plan.quotas },
    templates: templateList(viewer.vip),
    storageBackend: env.STUDIO_BUCKET ? "r2" : "d1-fallback",
  };
}

async function createProject({ request, env }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  assertNotSuspended(viewer);
  const body = await readJson(request, 8 * 1024);
  const name = cleanText(body.name, { min: 1, max: 80, field: "name" });
  const description = cleanText(body.description || "", { max: 500, multiline: true, field: "description" });
  const templateId = cleanEnum(body.template, Object.keys(TEMPLATES), "blank");
  const template = TEMPLATES[templateId];
  if (template.vip) requireVip(viewer, "The " + template.name + " template");
  await rateLimit(db, "studio-create:" + viewer.id, 20, 60 * 60 * 1000);
  const owned = await db.prepare("SELECT COUNT(*) AS n FROM studio_projects WHERE owner_id = ?1 AND deleted_at IS NULL").bind(viewer.id).first();
  if (Number(owned?.n || 0) >= viewer.plan.quotas.maxProjects) {
    fail(403, `Your plan includes ${viewer.plan.quotas.maxProjects} projects. Delete one or upgrade to DigitBox VIP.`, "quota_projects");
  }
  const id = newId("sp_");
  const t = now();
  await db
    .prepare("INSERT INTO studio_projects (id, owner_id, name, description, template, engine, entry, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'index.html', ?7, ?7)")
    .bind(id, viewer.id, name, description, templateId, template.engine, t)
    .run();
  const project = { id, owner_id: viewer.id };
  try {
    for (const [path, content] of Object.entries(template.files)) await writeFile(env, project, viewer.plan, path, new TextEncoder().encode(content));
  } catch (error) {
    await db.prepare("DELETE FROM studio_files WHERE project_id = ?1").bind(id).run();
    await db.prepare("DELETE FROM studio_projects WHERE id = ?1").bind(id).run();
    throw error;
  }
  await snapshot(db, { id }, viewer, "Created from " + template.name, "snapshot");
  const row = await db.prepare("SELECT * FROM studio_projects WHERE id = ?1").bind(id).first();
  return json({ project: projectView(row, "owner") }, 201);
}

async function getProject({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project, role } = await projectAccess(db, viewer, params.id);
  const { results } = await db.prepare("SELECT path, size, content_type, updated_at FROM studio_files WHERE project_id = ?1 ORDER BY path").bind(project.id).all();
  const collabs = await db.prepare("SELECT user_id, role, added_at FROM studio_collaborators WHERE project_id = ?1").bind(project.id).all();
  const cards = await authorCards(db, [project.owner_id, ...(collabs.results || []).map((c) => c.user_id)]);
  const game = await promoteScheduled(db, await gameRow(db, project.id));
  const plan = await ownerPlan(db, project, viewer);
  const usage = await storageUsed(db, project.owner_id);
  return {
    project: projectView(project, role),
    owner: cards[project.owner_id],
    files: (results || []).map((f) => ({ path: f.path, size: Number(f.size), type: f.content_type, updatedAt: Number(f.updated_at), text: TEXT_EXTENSIONS.has(extensionOf(f.path)) })),
    collaborators: (collabs.results || []).map((c) => ({ ...cards[c.user_id], role: c.role, addedAt: Number(c.added_at) })),
    game: gameView(game),
    quotas: plan.quotas,
    ownerVip: plan.vip,
    viewerVip: viewer.vip,
    storageUsed: usage.used,
  };
}

async function updateProject({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id, "editor");
  const body = await readJson(request, 8 * 1024);
  const name = body.name !== undefined ? cleanText(body.name, { min: 1, max: 80, field: "name" }) : project.name;
  const description = body.description !== undefined ? cleanText(body.description, { max: 500, multiline: true, field: "description" }) : project.description;
  const entry = body.entry !== undefined ? cleanPath(body.entry) : project.entry;
  if (!/\.html?$/.test(entry)) fail(400, "The start file must be an .html file.", "invalid_entry");
  await db.prepare("UPDATE studio_projects SET name = ?2, description = ?3, entry = ?4, updated_at = ?5 WHERE id = ?1").bind(project.id, name, description, entry, now()).run();
  return { ok: true };
}

async function deleteProject({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id, "owner");
  const game = await gameRow(db, project.id);
  const t = now();
  const statements = [
    db.prepare("UPDATE studio_projects SET deleted_at = ?2 WHERE id = ?1").bind(project.id, t),
    db.prepare("DELETE FROM studio_files WHERE project_id = ?1").bind(project.id),
    db.prepare("DELETE FROM studio_versions WHERE project_id = ?1").bind(project.id),
    db.prepare("DELETE FROM studio_collaborators WHERE project_id = ?1").bind(project.id),
    db.prepare("DELETE FROM studio_preview_tokens WHERE project_id = ?1").bind(project.id),
  ];
  if (game) {
    statements.push(db.prepare("UPDATE studio_games SET status = 'removed', live_build_id = NULL, pending_build_id = NULL, updated_at = ?2 WHERE id = ?1").bind(game.id, t));
    statements.push(db.prepare("DELETE FROM studio_builds WHERE game_id = ?1").bind(game.id));
  }
  await db.batch(statements);
  const cleaned = await cleanupOrphans(env, project.owner_id, { graceMs: 0 });
  await audit(db, viewer.id, "studio.delete_project", "project", project.id, { name: project.name, freed: cleaned.freed });
  return { ok: true, freed: cleaned.freed };
}

async function readFile({ request, env, params, query }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id);
  const path = cleanPath(query.get("path"));
  const row = await db.prepare("SELECT * FROM studio_files WHERE project_id = ?1 AND path = ?2").bind(project.id, path).first();
  if (!row) fail(404, "That file wasn't found.", "not_found");
  const blob = await getBlob(env, project.owner_id, row.blob_hash);
  if (!blob) fail(410, "This file's data is missing from storage.", "blob_missing");
  const text = TEXT_EXTENSIONS.has(extensionOf(path));
  return {
    path,
    type: row.content_type,
    size: Number(row.size),
    ...(text ? { content: new TextDecoder().decode(blob.bytes) } : { base64: encodeBase64(blob.bytes) }),
  };
}

async function saveFile({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  assertNotSuspended(viewer);
  const { project } = await projectAccess(db, viewer, params.id, "editor");
  const plan = await ownerPlan(db, project, viewer);
  const body = await readJson(request, Math.ceil(plan.quotas.maxUploadBytes * 1.4) + 4096);
  await rateLimit(db, "studio-save:" + viewer.id, 600, 10 * 60 * 1000, "Saving too quickly. Wait a moment and try again.");
  const file = await writeFile(env, project, plan, body.path, bytesFromBody(body));
  await touch(db, project.id);
  return { file };
}

async function batchFiles({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  assertNotSuspended(viewer);
  const { project } = await projectAccess(db, viewer, params.id, "editor");
  const plan = await ownerPlan(db, project, viewer);
  const body = await readJson(request, 4 * 1024 * 1024);
  const files = Array.isArray(body.files) ? body.files : [];
  const deletes = Array.isArray(body.deletes) ? body.deletes : [];
  if (files.length + deletes.length > 60) fail(400, "Change at most 60 files at a time.", "too_many_files");
  await rateLimit(db, "studio-save:" + viewer.id, 600, 10 * 60 * 1000);
  if (body.snapshotLabel) await snapshot(db, project, viewer, cleanText(body.snapshotLabel, { max: 80, field: "label" }), "autosave").catch(() => null);
  const saved = [];
  for (const item of files) saved.push(await writeFile(env, project, plan, item.path, bytesFromBody(item)));
  for (const path of deletes) await db.prepare("DELETE FROM studio_files WHERE project_id = ?1 AND path = ?2").bind(project.id, cleanPath(path)).run();
  await touch(db, project.id);
  return { saved, deleted: deletes.length };
}

async function deleteFile({ request, env, params, query }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id, "editor");
  const path = cleanPath(query.get("path"));
  const result = await db.prepare("DELETE FROM studio_files WHERE project_id = ?1 AND path = ?2").bind(project.id, path).run();
  if (!Number(result?.meta?.changes || 0)) fail(404, "That file wasn't found.", "not_found");
  await touch(db, project.id);
  return { ok: true };
}

async function renameFile({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id, "editor");
  const body = await readJson(request, 4096);
  const from = cleanPath(body.from);
  const to = cleanPath(body.to);
  if (extensionOf(from) !== extensionOf(to)) fail(400, "Keep the same file extension when renaming.", "invalid_path");
  const clash = await db.prepare("SELECT path FROM studio_files WHERE project_id = ?1 AND path = ?2").bind(project.id, to).first();
  if (clash) fail(409, "A file with that name already exists.", "exists");
  const result = await db.prepare("UPDATE studio_files SET path = ?3, updated_at = ?4 WHERE project_id = ?1 AND path = ?2").bind(project.id, from, to, now()).run();
  if (!Number(result?.meta?.changes || 0)) fail(404, "That file wasn't found.", "not_found");
  if (project.entry === from) await db.prepare("UPDATE studio_projects SET entry = ?2 WHERE id = ?1").bind(project.id, to).run();
  await touch(db, project.id);
  return { ok: true };
}

async function listVersions({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id);
  const { results } = await db
    .prepare("SELECT v.id, v.label, v.kind, v.total_size, v.created_by, v.created_at, (SELECT COUNT(*) FROM studio_builds b WHERE b.version_id = v.id) AS builds FROM studio_versions v WHERE v.project_id = ?1 ORDER BY v.created_at DESC LIMIT 500")
    .bind(project.id)
    .all();
  const cards = await authorCards(db, (results || []).map((v) => v.created_by));
  return {
    versions: (results || []).map((v) => ({ id: v.id, label: v.label, kind: v.kind, size: Number(v.total_size), createdAt: Number(v.created_at), by: cards[v.created_by]?.name || "", published: Number(v.builds) > 0 })),
  };
}

async function createVersion({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id, "editor");
  const plan = await ownerPlan(db, project, viewer);
  const body = await readJson(request, 4096);
  const label = cleanText(body.label || "Saved version", { min: 1, max: 80, field: "label" });
  await rateLimit(db, "studio-version:" + viewer.id, 60, 60 * 60 * 1000);
  const version = await snapshot(db, project, viewer, label, "snapshot");
  const pruned = await pruneVersions(env, project, plan.quotas.versionsRetained);
  if (pruned) await cleanupOrphans(env, project.owner_id);
  return json({ version: { id: version.id, label, size: version.total }, pruned }, 201);
}

async function restoreVersion({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id, "editor");
  const version = await db.prepare("SELECT * FROM studio_versions WHERE id = ?1 AND project_id = ?2").bind(cleanId(params.vid, "version"), project.id).first();
  if (!version) fail(404, "That version wasn't found.", "not_found");
  await snapshot(db, project, viewer, "Before restoring “" + version.label + "”", "restore").catch(() => null);
  await applyManifest(env, project, safeJson(version.manifest, {}));
  await touch(db, project.id);
  return { ok: true };
}

// VIP: a branch is a new project (owned by the branching user) started from
// any saved version. Blobs are copied into the new owner's namespace only
// when the owner differs; otherwise they're shared.
async function branchVersion({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  requireVip(viewer, "Project branching");
  const { project } = await projectAccess(db, viewer, params.id, "editor");
  const version = await db.prepare("SELECT * FROM studio_versions WHERE id = ?1 AND project_id = ?2").bind(cleanId(params.vid, "version"), project.id).first();
  if (!version) fail(404, "That version wasn't found.", "not_found");
  const owned = await db.prepare("SELECT COUNT(*) AS n FROM studio_projects WHERE owner_id = ?1 AND deleted_at IS NULL").bind(viewer.id).first();
  if (Number(owned?.n || 0) >= viewer.plan.quotas.maxProjects) fail(403, `Your plan includes ${viewer.plan.quotas.maxProjects} projects.`, "quota_projects");
  const body = await readJson(request, 4096);
  const name = cleanText(body.name || project.name + " (branch)", { min: 1, max: 80, field: "name" });
  const id = newId("sp_");
  const t = now();
  await db
    .prepare("INSERT INTO studio_projects (id, owner_id, name, description, template, engine, entry, parent_project_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)")
    .bind(id, viewer.id, name, "Branched from " + project.name + " · " + version.label, project.template, project.engine, project.entry, project.id, t)
    .run();
  const manifest = safeJson(version.manifest, {});
  const target = { id, owner_id: viewer.id };
  if (project.owner_id === viewer.id) {
    await applyManifest(env, target, manifest);
  } else {
    for (const [path, entry] of Object.entries(manifest)) {
      const blob = await getBlob(env, project.owner_id, entry.hash);
      if (blob) await writeFile(env, target, viewer.plan, path, blob.bytes);
    }
  }
  await snapshot(db, target, viewer, "Branched from " + version.label, "snapshot");
  return json({ project: { id, name } }, 201);
}

// Short-lived, read-only preview of the draft. The URL carries a random
// token scoped to this one project; never the user's sign-in token.
async function issuePreview(db, project, viewer, kind, minutes, label = "") {
  const token = randomToken(24);
  await db
    .prepare("INSERT INTO studio_preview_tokens (token_hash, project_id, owner_id, kind, label, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(await sha256Hex(token), project.id, project.owner_id, kind, label, now() + minutes * 60 * 1000, now())
    .run();
  return token;
}

export function runOrigin(env) {
  const origin = String(env.STUDIO_RUN_ORIGIN || "").trim().replace(/\/$/, "");
  return /^https:\/\/[a-z0-9.-]+$/i.test(origin) ? origin : "";
}

async function preview({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id);
  await rateLimit(db, "studio-preview:" + viewer.id, 120, 10 * 60 * 1000);
  await db.prepare("DELETE FROM studio_preview_tokens WHERE expires_at <= ?1").bind(now()).run();
  const token = await issuePreview(db, project, viewer, "preview", PREVIEW_MINUTES);
  return { url: runOrigin(env) + "/api/play/preview/" + token + "/" + encodeURI(project.entry), expiresInMinutes: PREVIEW_MINUTES };
}

async function listTestLinks({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id);
  const { results } = await db.prepare("SELECT token_hash, label, expires_at, created_at FROM studio_preview_tokens WHERE project_id = ?1 AND kind = 'test' AND expires_at > ?2 ORDER BY created_at DESC").bind(project.id, now()).all();
  return { links: (results || []).map((r) => ({ id: r.token_hash.slice(0, 16), label: r.label, expiresAt: Number(r.expires_at), createdAt: Number(r.created_at) })) };
}

// Private testing environments: shareable links to the current draft.
async function createTestLink({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  assertNotSuspended(viewer);
  const { project } = await projectAccess(db, viewer, params.id, "editor");
  const plan = await ownerPlan(db, project, viewer);
  const body = await readJson(request, 2048);
  const label = cleanText(body.label || "Test build", { min: 1, max: 60, field: "label" });
  const days = intParam(body.days, { min: 1, max: plan.vip ? 30 : 7, fallback: 7 });
  const active = await db.prepare("SELECT COUNT(*) AS n FROM studio_preview_tokens WHERE owner_id = ?1 AND kind = 'test' AND expires_at > ?2").bind(project.owner_id, now()).first();
  if (Number(active?.n || 0) >= plan.quotas.testLinks) fail(403, `Your plan includes ${plan.quotas.testLinks} active test link${plan.quotas.testLinks === 1 ? "" : "s"}. Revoke one or upgrade to DigitBox VIP.`, "quota_test_links");
  const token = await issuePreview(db, project, viewer, "test", days * 24 * 60, label);
  return json({ url: runOrigin(env) + "/api/play/preview/" + token + "/" + encodeURI(project.entry), expiresAt: now() + days * 86400000 }, 201);
}

async function revokeTestLink({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id, "editor");
  const prefix = String(params.linkId || "");
  if (!/^[a-f0-9]{16}$/.test(prefix)) fail(400, "Invalid link.", "invalid_id");
  await db.prepare("DELETE FROM studio_preview_tokens WHERE project_id = ?1 AND kind = 'test' AND substr(token_hash, 1, 16) = ?2").bind(project.id, prefix).run();
  return { ok: true };
}

function cleanSlug(value) {
  const slug = String(value || "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  if (slug.length < 3) fail(400, "The game address must be at least 3 letters or numbers.", "invalid_slug");
  if (["new", "admin", "api", "studio", "community", "support", "vip", "edit", "preview"].includes(slug)) fail(409, "That address is reserved.", "slug_taken");
  return slug;
}

function cleanTheme(input, vip) {
  if (!vip || !input || typeof input !== "object") return {};
  const color = (v) => (/^#[0-9a-f]{6}$/i.test(v || "") ? v : "");
  return {
    accent: color(input.accent),
    background: color(input.background),
    banner: cleanText(input.banner || "", { max: 100, field: "banner" }),
    coverMediaId: /^m_[a-z0-9]{10,30}$/i.test(input.coverMediaId || "") ? input.coverMediaId : "",
  };
}

async function announce(db, authorId, game) {
  const profile = await getMemberProfile(db, authorId);
  // Same rules as posting by hand: no announcements from under-13 or
  // unconfirmed-age accounts, or from suspended ones.
  if (!["teen", "adult"].includes(profile.age_group) || Number(profile.suspended_until || 0) > now()) return null;
  return createReleasePost(db, {
    authorId,
    gameId: game.id,
    title: "New release: " + game.title,
    body: (game.description || "A new game made in DigitBox Studio.") + "\n\nPlay it at /play/" + game.slug,
  });
}

async function publish({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  assertNotSuspended(viewer);
  const { project } = await projectAccess(db, viewer, params.id, "owner");
  await requireFlag(db, "studio_publishing", viewer, "Publishing");
  const body = await readJson(request, 8 * 1024);
  const title = cleanText(body.title || project.name, { min: 1, max: 80, field: "title" });
  const description = cleanText(body.description ?? project.description ?? "", { max: 1000, multiline: true, field: "description" });
  await assertAllowedText(db, title, description);
  const visibility = cleanEnum(body.visibility, ["published", "unlisted"], "published");
  const notes = cleanText(body.notes || "", { max: 500, multiline: true, field: "release notes" });
  let scheduledAt = body.scheduledAt ? Number(new Date(body.scheduledAt).getTime()) : 0;
  if (scheduledAt) {
    requireVip(viewer, "Scheduled releases");
    if (!Number.isFinite(scheduledAt) || scheduledAt < now() + 60 * 1000 || scheduledAt > now() + 180 * 86400000) fail(400, "Schedule the release between 1 minute and 180 days from now.", "invalid_schedule");
  }
  await rateLimit(db, "studio-publish:" + viewer.id, 30, 60 * 60 * 1000, "You've published a lot this hour. Try again later.");

  const draft = await draftManifest(db, project.id);
  if (!draft.manifest[project.entry]) fail(400, `Add the start file ${project.entry} before publishing.`, "missing_entry");

  let game = await gameRow(db, project.id);
  if (!game || !["published", "unlisted"].includes(game.status)) {
    const count = await db.prepare("SELECT COUNT(*) AS n FROM studio_games WHERE owner_id = ?1 AND status IN ('published','unlisted')").bind(viewer.id).first();
    if (Number(count?.n || 0) >= viewer.plan.quotas.maxPublishedGames) fail(403, `Your plan includes ${viewer.plan.quotas.maxPublishedGames} published games. Unpublish one or upgrade to DigitBox VIP.`, "quota_published");
  }
  if (game?.status === "removed") fail(403, "This game was removed by DigitBox moderators. Contact support if you think that's a mistake.", "removed");
  const slug = game ? game.slug : cleanSlug(body.slug || title);
  if (!game) {
    const taken = await db.prepare("SELECT id FROM studio_games WHERE slug = ?1").bind(slug).first();
    if (taken) fail(409, "That game address is taken. Choose another.", "slug_taken");
  }

  const version = await snapshot(db, project, viewer, "Published" + (notes ? ": " + notes.slice(0, 60) : ""), "publish");
  const t = now();
  const theme = cleanTheme(body.theme, viewer.vip);
  const announceFlag = body.announce === false ? 0 : 1;
  let gameId = game?.id;
  if (!game) {
    gameId = newId("g_");
    await db
      .prepare("INSERT INTO studio_games (id, project_id, owner_id, slug, title, description, status, theme, announce, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)")
      .bind(gameId, project.id, viewer.id, slug, title, description, visibility, JSON.stringify(theme), announceFlag, t)
      .run();
  }
  const buildId = newId("b_");
  await db
    .prepare("INSERT INTO studio_builds (id, game_id, project_id, version_id, owner_id, manifest, entry, total_size, notes, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)")
    .bind(buildId, gameId, project.id, version.id, project.owner_id, JSON.stringify(version.manifest), project.entry, version.total, notes, t)
    .run();
  const wasLive = Boolean(game?.live_build_id) && ["published", "unlisted"].includes(game?.status);
  if (scheduledAt) {
    await db
      .prepare("UPDATE studio_games SET title = ?2, description = ?3, status = ?4, theme = ?5, announce = ?6, pending_build_id = ?7, scheduled_at = ?8, updated_at = ?9 WHERE id = ?1")
      .bind(gameId, title, description, visibility, JSON.stringify(viewer.vip ? theme : safeJson(game?.theme, {})), announceFlag, buildId, scheduledAt, t)
      .run();
  } else {
    await db
      .prepare("UPDATE studio_games SET title = ?2, description = ?3, status = ?4, theme = ?5, announce = ?6, live_build_id = ?7, pending_build_id = NULL, scheduled_at = NULL, published_at = COALESCE(published_at, ?8), updated_at = ?8 WHERE id = ?1")
      .bind(gameId, title, description, visibility, JSON.stringify(viewer.vip ? theme : safeJson(game?.theme, {})), announceFlag, buildId, t)
      .run();
  }
  game = await gameRow(db, project.id);
  let postId = null;
  if (!scheduledAt && !wasLive && announceFlag && visibility === "published") postId = await announce(db, viewer.id, game).catch(() => null);
  await audit(db, viewer.id, scheduledAt ? "studio.schedule" : "studio.publish", "game", gameId, { buildId, slug, visibility });
  return json({ game: gameView(game), buildId, announcementPostId: postId }, 201);
}

async function unpublish({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id, "owner");
  const game = await gameRow(db, project.id);
  if (!game || !["published", "unlisted"].includes(game.status)) fail(400, "This project isn't published.", "not_published");
  await db.prepare("UPDATE studio_games SET status = 'unpublished', pending_build_id = NULL, scheduled_at = NULL, updated_at = ?2 WHERE id = ?1").bind(game.id, now()).run();
  await audit(db, viewer.id, "studio.unpublish", "game", game.id, {});
  return { ok: true };
}

async function listBuilds({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id);
  const game = await gameRow(db, project.id);
  if (!game) return { builds: [] };
  const { results } = await db.prepare("SELECT id, version_id, entry, total_size, notes, created_at FROM studio_builds WHERE game_id = ?1 ORDER BY created_at DESC LIMIT 100").bind(game.id).all();
  return {
    builds: (results || []).map((b) => ({ id: b.id, versionId: b.version_id, size: Number(b.total_size), notes: b.notes, createdAt: Number(b.created_at), live: b.id === game.live_build_id, pending: b.id === game.pending_build_id })),
  };
}

async function rollback({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id, "owner");
  const game = await gameRow(db, project.id);
  if (!game) fail(400, "This project isn't published.", "not_published");
  const body = await readJson(request, 1024);
  const build = await db.prepare("SELECT id FROM studio_builds WHERE id = ?1 AND game_id = ?2").bind(cleanId(body.buildId, "build"), game.id).first();
  if (!build) fail(404, "That build wasn't found.", "not_found");
  await db.prepare("UPDATE studio_games SET live_build_id = ?2, updated_at = ?3 WHERE id = ?1").bind(game.id, build.id, now()).run();
  await audit(db, viewer.id, "studio.rollback", "game", game.id, { buildId: build.id });
  return { ok: true };
}

async function addCollaborator({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id, "owner");
  const body = await readJson(request, 1024);
  const userId = cleanId(body.userId, "account id");
  const role = cleanEnum(body.role, ["editor", "viewer"], "editor");
  if (userId === viewer.id) fail(400, "You already own this project.", "invalid_user");
  const user = await db.prepare("SELECT id FROM users WHERE id = ?1").bind(userId).first();
  if (!user) fail(404, "No DigitBox account has that ID.", "not_found");
  const count = await db.prepare("SELECT COUNT(*) AS n FROM studio_collaborators WHERE project_id = ?1").bind(project.id).first();
  if (Number(count?.n || 0) >= viewer.plan.quotas.collaboratorsPerProject) fail(403, `Your plan allows ${viewer.plan.quotas.collaboratorsPerProject} collaborator${viewer.plan.quotas.collaboratorsPerProject === 1 ? "" : "s"} per project.`, "quota_collaborators");
  await db
    .prepare("INSERT INTO studio_collaborators (project_id, user_id, role, added_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(project_id, user_id) DO UPDATE SET role = ?3")
    .bind(project.id, userId, role, now())
    .run();
  return json({ ok: true }, 201);
}

async function removeCollaborator({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const userId = cleanId(params.uid, "account id");
  // Owners remove anyone; collaborators can remove themselves.
  const { project } = await projectAccess(db, viewer, params.id, userId === viewer.id ? "viewer" : "owner");
  await db.prepare("DELETE FROM studio_collaborators WHERE project_id = ?1 AND user_id = ?2").bind(project.id, userId).run();
  return { ok: true };
}

async function analytics({ request, env, params, query }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { project } = await projectAccess(db, viewer, params.id);
  const plan = await ownerPlan(db, project, viewer);
  const game = await gameRow(db, project.id);
  if (!game) return { days: [], totals: { plays: 0, players: 0 }, retention: null };
  const days = intParam(query.get("days"), { min: 1, max: plan.quotas.analyticsDays, fallback: Math.min(30, plan.quotas.analyticsDays) });
  const since = dayKey(now() - (days - 1) * 86400000);
  const { results } = await db.prepare("SELECT day, plays, players, returning_players FROM game_play_daily WHERE game_id = ?1 AND day >= ?2 ORDER BY day").bind(game.id, since).all();
  const rows = (results || []).map((r) => ({ day: r.day, plays: Number(r.plays), players: Number(r.players), returning: Number(r.returning_players) }));
  const totals = rows.reduce((t, r) => ({ plays: t.plays + r.plays, players: t.players + r.players }), { plays: 0, players: 0 });
  let retention = null;
  if (plan.vip) {
    const players = await db.prepare("SELECT COUNT(DISTINCT player_hash) AS n FROM game_player_days WHERE game_id = ?1 AND day >= ?2").bind(game.id, since).first();
    const returning = await db
      .prepare("SELECT COUNT(*) AS n FROM (SELECT player_hash FROM game_player_days WHERE game_id = ?1 AND day >= ?2 GROUP BY player_hash HAVING COUNT(*) > 1)")
      .bind(game.id, since)
      .first();
    const unique = Number(players?.n || 0);
    retention = { uniquePlayers: unique, returningPlayers: Number(returning?.n || 0), returnRate: unique ? Math.round((Number(returning?.n || 0) / unique) * 1000) / 10 : 0 };
  }
  if (query.get("format") === "csv") {
    if (!plan.vip) fail(403, "Exporting analytics is a DigitBox VIP feature.", "vip_required");
    const csv = "day,plays,players,returning_players\n" + rows.map((r) => [r.day, r.plays, r.players, r.returning].join(",")).join("\n") + "\n";
    return new Response(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${game.slug}-analytics.csv"`, "Cache-Control": "no-store" },
    });
  }
  return { days: rows, totals, retention, range: days, maxRange: plan.quotas.analyticsDays, allTimePlays: Number(game.play_count || 0) };
}

async function cleanup({ request, env }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  await rateLimit(db, "studio-cleanup:" + viewer.id, 10, 60 * 60 * 1000);
  return cleanupOrphans(env, viewer.id);
}

export const handleStudio = router("/api/studio", [
  ["GET", "/overview", overview],
  ["POST", "/projects", createProject],
  ["GET", "/projects/:id", getProject],
  ["PATCH", "/projects/:id", updateProject],
  ["DELETE", "/projects/:id", deleteProject],
  ["GET", "/projects/:id/file", readFile],
  ["PUT", "/projects/:id/file", saveFile],
  ["DELETE", "/projects/:id/file", deleteFile],
  ["POST", "/projects/:id/rename", renameFile],
  ["POST", "/projects/:id/batch", batchFiles],
  ["GET", "/projects/:id/versions", listVersions],
  ["POST", "/projects/:id/versions", createVersion],
  ["POST", "/projects/:id/versions/:vid/restore", restoreVersion],
  ["POST", "/projects/:id/versions/:vid/branch", branchVersion],
  ["POST", "/projects/:id/preview", preview],
  ["GET", "/projects/:id/test-links", listTestLinks],
  ["POST", "/projects/:id/test-links", createTestLink],
  ["DELETE", "/projects/:id/test-links/:linkId", revokeTestLink],
  ["POST", "/projects/:id/publish", publish],
  ["POST", "/projects/:id/unpublish", unpublish],
  ["GET", "/projects/:id/builds", listBuilds],
  ["POST", "/projects/:id/rollback", rollback],
  ["POST", "/projects/:id/collaborators", addCollaborator],
  ["DELETE", "/projects/:id/collaborators/:uid", removeCollaborator],
  ["GET", "/projects/:id/analytics", analytics],
  ["POST", "/projects/:id/ai", (ctx) => studioAi(ctx, { projectAccess, ownerPlan })],
  ["POST", "/cleanup", cleanup],
]);
