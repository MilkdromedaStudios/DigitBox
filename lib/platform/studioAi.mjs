// DigitBox Studio AI: POST /api/studio/projects/:id/ai
//
// Modes: explain and edit (everyone; edit sees the open file),
// project (VIP: whole-project, multi-file edits), debug (VIP: fixes errors the
// preview console caught), generate (VIP: builds a new game into the project).
// The model only *proposes* changes ({ summary, files, deletes }); nothing is
// written until the creator reviews them and presses Apply in the IDE, which
// saves through the normal file API (with a restore point first).
//
// Each request spends monthly AI credits (admin-configurable per plan):
// 1 credit + 1 per 8,000 characters of project context; generate costs 5.
// Credits are reserved atomically and refunded if the provider fails.

import { cleanEnum, cleanText, fail, monthKey, rateLimit, readJson, requireDb, requireFlag, requireViewer, safeJson } from "./core.mjs";
import { cleanPath, extensionOf, getBlob, TEXT_EXTENSIONS } from "./storage.mjs";

const VIP_MODES = new Set(["project", "debug", "generate"]);

export function creditCost(mode, contextChars) {
  if (mode === "generate") return 5;
  return 1 + Math.floor(contextChars / 8000);
}

export async function creditsUsed(db, userId) {
  const row = await db.prepare("SELECT credits, requests FROM ai_credit_usage WHERE user_id = ?1 AND month = ?2").bind(userId, monthKey()).first();
  return { credits: Number(row?.credits || 0), requests: Number(row?.requests || 0) };
}

async function reserveCredits(db, userId, cost, limit, chars) {
  const row = await db
    .prepare(
      "INSERT INTO ai_credit_usage (user_id, month, credits, requests, input_chars) SELECT ?1, ?2, ?3, 1, ?5 WHERE ?3 <= ?4 " +
        "ON CONFLICT(user_id, month) DO UPDATE SET credits = ai_credit_usage.credits + ?3, requests = ai_credit_usage.requests + 1, input_chars = ai_credit_usage.input_chars + ?5 " +
        "WHERE ai_credit_usage.credits + ?3 <= ?4 RETURNING credits"
    )
    .bind(userId, monthKey(), cost, limit, chars)
    .first();
  return row ? Number(row.credits) : null;
}

async function refundCredits(db, userId, cost, chars) {
  await db
    .prepare("UPDATE ai_credit_usage SET credits = MAX(credits - ?3, 0), requests = MAX(requests - 1, 0), input_chars = MAX(input_chars - ?4, 0) WHERE user_id = ?1 AND month = ?2")
    .bind(userId, monthKey(), cost, chars)
    .run()
    .catch(() => {});
}

const SYSTEM = `You are DigitBox Studio's coding assistant. You help kids, teens and adults build browser games (HTML, CSS, JavaScript) that run in a sandboxed frame.
Rules:
- Games may use the DigitBox bridge: include <script src="/studio/bridge.js"></script>; then DigitBox.save(key, stringValue) and DigitBox.load(key) return Promises. Never use localStorage for progress the player should keep, never ask for passwords or personal information, never load trackers or ads.
- Visual-engine projects have a scene.json (version 1: settings {title, controls "platformer"|"topdown", lives, winText, style? "classic"|"polished", lighting? 0-0.95, intro?}, world {width, height, background, gravity}, entities [{id, role: player|solid|coin|hazard|enemy|goal|decor|text, x, y, w, h, color, speed?, jump?, patrol?, axis? "x"|"y", chase? (top-down enemies chase within this range), glow? (decor light radius), text?, sprite?}]) run by <script src="/studio/engine.js"></script>.
- Keep content suitable for all ages.
Reply with ONE JSON object only: {"summary": "short explanation for the creator", "files": [{"path": "relative/path.ext", "content": "the COMPLETE new file content"}], "deletes": ["path"]}.
Only include files you change or create, always with their complete content. For "explain" requests return an empty files array and put the explanation in summary.`;

function parseReply(text) {
  const trimmed = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  const parsed = start >= 0 ? safeJson(trimmed.slice(start, end + 1), null) : null;
  if (!parsed || typeof parsed !== "object") fail(502, "The AI's answer couldn't be read. Try rephrasing your request.", "ai_bad_output");
  const files = [];
  let total = 0;
  for (const item of Array.isArray(parsed.files) ? parsed.files.slice(0, 30) : []) {
    if (!item || typeof item.content !== "string") continue;
    let path;
    try { path = cleanPath(item.path); } catch { continue; }
    if (!TEXT_EXTENSIONS.has(extensionOf(path))) continue;
    total += item.content.length;
    if (total > 600000) break;
    files.push({ path, content: item.content });
  }
  const deletes = [];
  for (const p of Array.isArray(parsed.deletes) ? parsed.deletes.slice(0, 30) : []) {
    try { deletes.push(cleanPath(p)); } catch { /* skip invalid */ }
  }
  return { summary: String(parsed.summary || "").slice(0, 4000), files, deletes };
}

export async function studioAi({ request, env, params }, { projectAccess }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  await requireFlag(db, "studio_ai", viewer, "Studio AI");
  const body = await readJson(request, 96 * 1024);
  const mode = cleanEnum(body.mode, ["explain", "edit", "project", "debug", "generate"], "");
  if (!mode) fail(400, "Choose what the AI should do.", "invalid_mode");
  const { project } = await projectAccess(db, viewer, params.id, mode === "explain" ? "viewer" : "editor");
  if (VIP_MODES.has(mode) && !viewer.vip) {
    fail(403, { project: "Whole-project editing", debug: "Automated debugging", generate: "AI game generation" }[mode] + " is a DigitBox VIP feature.", "vip_required");
  }
  const prompt = cleanText(body.prompt || (mode === "debug" ? "Fix the errors." : ""), { min: 1, max: 4000, multiline: true, field: "request" });
  const errors = Array.isArray(body.errors) ? body.errors.slice(-30).map((e) => String(e).slice(0, 500)).join("\n") : "";
  await rateLimit(db, "studio-ai:" + viewer.id, viewer.vip ? 30 : 10, 10 * 60 * 1000, "Too many AI requests. Wait a few minutes.");

  // Context: the open file, or (VIP) as much of the project as the plan's
  // context budget allows, the entry file and open file first.
  const limit = viewer.plan.quotas.aiContextChars;
  const { results } = await db.prepare("SELECT path, blob_hash, size FROM studio_files WHERE project_id = ?1 ORDER BY path").bind(project.id).all();
  const textFiles = (results || []).filter((f) => TEXT_EXTENSIONS.has(extensionOf(f.path)));
  const focus = body.path ? cleanPath(body.path) : project.entry;
  const ordered = [...textFiles].sort((a, b) => (a.path === focus ? -1 : b.path === focus ? 1 : a.path === project.entry ? -1 : b.path === project.entry ? 1 : 0));
  const wholeProject = mode !== "edit" && mode !== "explain" ? true : viewer.plan.quotas.aiWholeProject && body.wholeProject === true;
  const chosen = wholeProject ? ordered : ordered.filter((f) => f.path === focus);
  let context = "";
  const included = [];
  for (const file of chosen) {
    const blob = await getBlob(env, project.owner_id, file.blob_hash);
    if (!blob) continue;
    const text = new TextDecoder().decode(blob.bytes);
    const block = `\n=== FILE: ${file.path} ===\n${text}\n`;
    if (context.length + block.length > limit) {
      if (!included.length) fail(413, `This file is larger than your AI context limit (${limit.toLocaleString()} characters).`, "context_too_large");
      break;
    }
    context += block;
    included.push(file.path);
  }
  const otherFiles = (results || []).map((f) => f.path).filter((p) => !included.includes(p));

  const cost = creditCost(mode, context.length);
  const reserved = await reserveCredits(db, viewer.id, cost, viewer.plan.quotas.aiCreditsMonthly, context.length);
  if (reserved === null) {
    const used = await creditsUsed(db, viewer.id);
    fail(429, `You've used ${used.credits} of your ${viewer.plan.quotas.aiCreditsMonthly} Studio AI credits this month (this request needs ${cost}).`, "ai_credits", { used: used.credits, limit: viewer.plan.quotas.aiCreditsMonthly });
  }

  const ai = env.__studioAiProvider || (await import("../aiServer.js"));
  if (!ai.aiConfigured()) {
    await refundCredits(db, viewer.id, cost, context.length);
    fail(503, "DigitBox AI isn't switched on yet. The site owner needs to add GROQ_API_KEY.", "not_configured");
  }
  const model = (viewer.vip && ai.findModel("pro")) || ai.findModel("fast") || ai.findModel("basic");
  const task = {
    explain: "Explain the following to the creator in plain language. Do not change files.",
    edit: "Make this change to the project.",
    project: "Make this change across the whole project. You may edit several files and create new ones.",
    debug: "The game's preview reported the errors below. Find the causes and fix them.",
    generate: "Create a complete, playable game for this idea in this project. Replace or add files as needed; keep index.html as the start file.",
  }[mode];
  const user =
    `${task}\n\nProject: ${project.name} (engine: ${project.engine}, start file: ${project.entry})\n` +
    (otherFiles.length ? `Other files not shown: ${otherFiles.slice(0, 100).join(", ")}\n` : "") +
    (errors ? `\nErrors from the preview console:\n${errors}\n` : "") +
    `\nCreator's request:\n${prompt}\n\nProject files:${context || "\n(none)"}`;
  let reply;
  try {
    reply = await ai.completeOnce(model, SYSTEM, [{ role: "user", content: user }], { maxTokens: viewer.vip ? 16000 : 8000, json: true });
  } catch (error) {
    await refundCredits(db, viewer.id, cost, context.length);
    fail(error?.status || 502, error?.message || "The AI request failed. Try again.", error?.code || "provider_error");
  }
  const proposal = parseReply(reply.text);
  return {
    mode,
    model: model.label,
    ...proposal,
    files: mode === "explain" ? [] : proposal.files,
    deletes: mode === "explain" ? [] : proposal.deletes,
    contextFiles: included,
    credits: { spent: cost, used: reserved, limit: viewer.plan.quotas.aiCreditsMonthly },
  };
}
