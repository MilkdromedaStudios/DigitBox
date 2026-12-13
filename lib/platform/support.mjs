// DigitBox Support Center: /api/support/*
//
//   GET  /faq?q=                 searchable FAQ (public)
//   POST /tickets                open a ticket (signed in, or with an email)
//   GET  /tickets                your tickets
//   GET  /tickets/:id            ticket + messages (owner or staff)
//   POST /tickets/:id/messages   reply (owner or staff)
//   POST /tickets/:id/status     close / reopen (owner), any status (staff)
// Staff queue and assignment live in the admin API. VIP members' tickets are
// marked high priority so they sort first in the staff queue.
// Email: support@digitbox.dev arrives through Cloudflare Email Routing; the
// support email Worker (cloudflare/support-email-worker) files it as a ticket.

import { audit, cleanEnum, cleanId, cleanText, clientIp, fail, json, loadViewer, newId, now, rateLimit, readJson, requireDb, requireViewer, router } from "./core.mjs";
import { sendEmail } from "./email.mjs";
import { FAQ } from "./faq.mjs";

const CATEGORIES = ["bug", "feature", "account", "billing", "safety", "other"];
const EMAIL = /^[^\s@<>()"',;]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/i;

function ticketView(t) {
  return {
    id: t.id,
    subject: t.subject,
    category: t.category,
    status: t.status,
    priority: t.priority,
    source: t.source,
    createdAt: Number(t.created_at),
    updatedAt: Number(t.updated_at),
  };
}

function faq({ query }) {
  const q = cleanText(query.get("q") || "", { max: 80, field: "search" }).toLowerCase();
  const words = q.split(/\s+/).filter((w) => w.length > 1);
  const scored = FAQ.map((item) => {
    const hay = (item.q + " " + item.a + " " + item.tags.join(" ")).toLowerCase();
    const score = words.length ? words.reduce((s, w) => s + (hay.includes(w) ? (item.q.toLowerCase().includes(w) ? 3 : 1) : 0), 0) : 1;
    return { ...item, score };
  }).filter((item) => item.score > 0);
  scored.sort((a, b) => b.score - a.score);
  return { results: scored.map(({ score, ...item }) => item) };
}

async function notifyStaff(env, ticket, body) {
  const inbox = String(env.SUPPORT_INBOX_EMAIL || "").trim();
  if (!inbox) return null;
  return sendEmail(env, {
    to: inbox,
    subject: `[DigitBox support${ticket.priority === "high" ? " · VIP" : ""}] ${ticket.subject}`,
    text: `New ${ticket.category} ticket ${ticket.id}\n\n${body}\n\nOpen the queue: https://digitbox.dev/admin/platform#support`,
    ref: ticket.id,
  });
}

async function createTicket({ request, env }) {
  const db = await requireDb(env);
  const viewer = await loadViewer(request, env);
  const body = await readJson(request, 24 * 1024);
  const category = cleanEnum(body.category, CATEGORIES, "");
  if (!category) fail(400, "Choose a category.", "invalid_category");
  const subject = cleanText(body.subject, { min: 4, max: 120, field: "subject" });
  const message = cleanText(body.message, { min: 10, max: 8000, multiline: true, field: "message" });
  let email = viewer?.email || "";
  if (!viewer) {
    email = cleanText(body.email, { min: 5, max: 254, field: "email" });
    if (!EMAIL.test(email)) fail(400, "Enter a valid email address so we can reply.", "invalid_email");
  }
  await rateLimit(db, "ticket:" + (viewer ? viewer.id : "ip:" + clientIp(request)), viewer ? 10 : 3, 60 * 60 * 1000, "You've opened several tickets recently. Please wait before opening another.");
  const id = newId("t_");
  const t = now();
  const priority = viewer?.vip || category === "safety" ? "high" : "normal";
  const context = body.context && typeof body.context === "object" ? cleanText(JSON.stringify(body.context).slice(0, 1500), { max: 1500, field: "context" }) : "";
  await db.batch([
    db
      .prepare("INSERT INTO support_tickets (id, user_id, email, category, subject, status, priority, source, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'open', ?6, 'web', ?7, ?7)")
      .bind(id, viewer?.id || null, email, category, subject, priority, t),
    db.prepare("INSERT INTO support_messages (id, ticket_id, author_type, author_id, body, created_at) VALUES (?1, ?2, 'user', ?3, ?4, ?5)").bind(newId("sm_"), id, viewer?.id || null, message + (context ? "\n\n[Context] " + context : ""), t),
  ]);
  const ticket = { id, subject, category, priority, status: "open", source: "web", created_at: t, updated_at: t };
  const staff = await notifyStaff(env, ticket, message);
  const receipt = await sendEmail(env, {
    to: email,
    subject: `We got your request: ${subject}`,
    text: `Hi${viewer ? " " + viewer.name : ""},\n\nThanks for contacting DigitBox Support. Your ticket number is ${id}.${viewer ? "\nTrack it at https://digitbox.dev/support/tickets/" + id : ""}\n\nWe'll reply by email${viewer ? " and in the Support Center" : ""}.\n\nDigitBox Support`,
    ref: id,
  });
  return json({ ticket: ticketView(ticket), email: { receipt: receipt.status, staff: staff?.status || "no_inbox" } }, 201);
}

async function myTickets({ request, env }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const { results } = await db.prepare("SELECT * FROM support_tickets WHERE user_id = ?1 ORDER BY updated_at DESC LIMIT 100").bind(viewer.id).all();
  return { tickets: (results || []).map(ticketView) };
}

async function ticketFor(db, viewer, id) {
  const ticket = await db.prepare("SELECT * FROM support_tickets WHERE id = ?1").bind(cleanId(id, "ticket")).first();
  if (!ticket || (ticket.user_id !== viewer.id && !viewer.admin)) fail(404, "That ticket wasn't found.", "not_found");
  return ticket;
}

async function getTicket({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const ticket = await ticketFor(db, viewer, params.id);
  const { results } = await db.prepare("SELECT * FROM support_messages WHERE ticket_id = ?1 ORDER BY created_at ASC LIMIT 500").bind(ticket.id).all();
  return {
    ticket: { ...ticketView(ticket), ...(viewer.admin ? { email: ticket.email, userId: ticket.user_id, assignedTo: ticket.assigned_to } : {}) },
    messages: (results || []).map((m) => ({ id: m.id, author: m.author_type, body: m.body, createdAt: Number(m.created_at), mine: m.author_id === viewer.id })),
    staffView: viewer.admin,
  };
}

async function reply({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const ticket = await ticketFor(db, viewer, params.id);
  const body = await readJson(request, 24 * 1024);
  const text = cleanText(body.message, { min: 1, max: 8000, multiline: true, field: "message" });
  const asStaff = viewer.admin && ticket.user_id !== viewer.id;
  await rateLimit(db, "ticket-reply:" + viewer.id, asStaff ? 200 : 30, 60 * 60 * 1000);
  if (!asStaff && ticket.status === "closed") fail(409, "This ticket is closed. Reopen it or open a new one.", "closed");
  const t = now();
  const nextStatus = asStaff ? cleanEnum(body.status, ["open", "pending", "resolved", "closed"], "pending") : "open";
  await db.batch([
    db.prepare("INSERT INTO support_messages (id, ticket_id, author_type, author_id, body, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(newId("sm_"), ticket.id, asStaff ? "staff" : "user", viewer.id, text, t),
    db.prepare("UPDATE support_tickets SET status = ?2, updated_at = ?3 WHERE id = ?1").bind(ticket.id, nextStatus, t),
  ]);
  let delivery = null;
  if (asStaff) {
    delivery = await sendEmail(env, {
      to: ticket.email,
      subject: `Re: ${ticket.subject} [${ticket.id}]`,
      text: `${text}\n\n---\nDigitBox Support · ticket ${ticket.id}${ticket.user_id ? "\nView the conversation: https://digitbox.dev/support/tickets/" + ticket.id : ""}\nReply to this email or in the Support Center.`,
      ref: ticket.id,
    });
    await audit(db, viewer.id, "support.reply", "ticket", ticket.id, { status: nextStatus, email: delivery.status });
  } else {
    await notifyStaff(env, { ...ticket, id: ticket.id }, "Customer replied:\n\n" + text);
  }
  return json({ ok: true, status: nextStatus, email: delivery?.status || null }, 201);
}

async function setStatus({ request, env, params }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const ticket = await ticketFor(db, viewer, params.id);
  const body = await readJson(request, 1024);
  const allowed = viewer.admin ? ["open", "pending", "resolved", "closed"] : ["open", "closed"];
  const status = cleanEnum(body.status, allowed, "");
  if (!status) fail(400, "Invalid status.", "invalid_status");
  await db.prepare("UPDATE support_tickets SET status = ?2, updated_at = ?3 WHERE id = ?1").bind(ticket.id, status, now()).run();
  await db.prepare("INSERT INTO support_messages (id, ticket_id, author_type, author_id, body, created_at) VALUES (?1, ?2, 'system', ?3, ?4, ?5)").bind(newId("sm_"), ticket.id, viewer.id, "Status changed to " + status + ".", now()).run();
  if (viewer.admin) await audit(db, viewer.id, "support.status", "ticket", ticket.id, { status });
  return { ok: true };
}

export const handleSupport = router("/api/support", [
  ["GET", "/faq", faq],
  ["POST", "/tickets", createTicket],
  ["GET", "/tickets", myTickets],
  ["GET", "/tickets/:id", getTicket],
  ["POST", "/tickets/:id/messages", reply],
  ["POST", "/tickets/:id/status", setStatus],
]);
