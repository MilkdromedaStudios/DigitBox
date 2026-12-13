// DigitBox support email Worker (Cloudflare Email Routing -> this Worker).
//
// Email Routing sends mail for support@digitbox.dev here. Every message is
// FIRST forwarded unchanged to the verified staff inbox (FORWARD_TO), so
// delivery never depends on the steps after it. Then it's filed in the
// DigitBox D1 database as a support ticket (source "email"), or added to an
// existing ticket when the subject carries its tag, e.g. "Re: ... [t_abc123]"
// and the sender matches. Staff answer from /admin/platform.
//
// Bindings: DB (D1 digitbox-deepforge), FORWARD_TO (verified destination).
// Self-contained on purpose (no imports) so it can be uploaded as one module.

const MAX_RAW = 512 * 1024;
const MAX_BODY = 8000;

function id(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return prefix + Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20);
}

async function readRaw(stream) {
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RAW) { await reader.cancel().catch(() => {}); break; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(Math.min(size, MAX_RAW));
  let offset = 0;
  for (const c of chunks) { const part = c.subarray(0, bytes.length - offset); bytes.set(part, offset); offset += part.length; }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function splitHeaders(text) {
  const index = text.search(/\r?\n\r?\n/);
  const head = index < 0 ? text : text.slice(0, index);
  const body = index < 0 ? "" : text.slice(index).replace(/^\r?\n\r?\n/, "");
  const headers = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const m = /^([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
    if (m) headers[m[1].toLowerCase()] = m[2];
  }
  return { headers, body };
}

function decodeQuotedPrintable(text) {
  const bytes = [];
  const clean = text.replace(/=\r?\n/g, "");
  for (let i = 0; i < clean.length; i += 1) {
    if (clean[i] === "=" && /^[0-9A-F]{2}$/i.test(clean.slice(i + 1, i + 3))) { bytes.push(parseInt(clean.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(...new TextEncoder().encode(clean[i]));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function decodeBody(body, encoding) {
  const enc = String(encoding || "").toLowerCase();
  try {
    if (enc.includes("base64")) {
      const bin = atob(body.replace(/\s+/g, ""));
      return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    }
    if (enc.includes("quoted-printable")) return decodeQuotedPrintable(body);
  } catch (_) { /* fall through to raw */ }
  return body;
}

function stripHtml(html) {
  return html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

// Returns the best plain-text body of a MIME message.
export function extractText(raw) {
  const { headers, body } = splitHeaders(raw);
  const type = headers["content-type"] || "text/plain";
  const boundary = /boundary="?([^";]+)"?/i.exec(type);
  if (/^multipart\//i.test(type) && boundary) {
    const parts = body.split("--" + boundary[1]).slice(1).filter((p) => !p.startsWith("--"));
    let html = "";
    for (const part of parts) {
      const text = extractText(part.replace(/^\r?\n/, ""));
      const partType = splitHeaders(part.replace(/^\r?\n/, "")).headers["content-type"] || "text/plain";
      if (/^text\/plain/i.test(partType) && text.trim()) return text;
      if (/^multipart\//i.test(partType) && text.trim()) return text;
      if (/^text\/html/i.test(partType)) html = html || text;
    }
    return html;
  }
  const decoded = decodeBody(body, headers["content-transfer-encoding"]);
  return /^text\/html/i.test(type) ? stripHtml(decoded) : decoded;
}

export function decodeHeader(value) {
  return String(value || "").replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, charset, enc, text) => {
    try {
      if (enc.toUpperCase() === "B") return new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));
      return decodeQuotedPrintable(text.replace(/_/g, " "));
    } catch (_) { return text; }
  });
}

// Drops quoted history ("On ... wrote:" and "> " lines) from replies.
export function stripQuoted(text) {
  const lines = String(text).replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  for (const line of lines) {
    if (/^On .+wrote:\s*$/.test(line) || /^-{2,}\s*Original Message/i.test(line) || /^---\s*$/.test(line)) break;
    if (/^>/.test(line)) continue;
    out.push(line);
  }
  return out.join("\n").trim();
}

function clean(text, max) {
  return String(text || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g, "").trim().slice(0, max);
}

export async function fileEmail(env, { from, subject, text }) {
  const db = env.DB;
  const sender = String(from || "").toLowerCase().trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender)) return { skipped: "bad_sender" };
  if (/^(mailer-daemon|postmaster|no-?reply)@/i.test(sender)) return { skipped: "automated" };
  const now = Date.now();
  const body = clean(stripQuoted(text) || text || "(no text)", MAX_BODY);
  const cleanSubject = clean(subject || "(no subject)", 120) || "(no subject)";

  const recent = await db.prepare("SELECT COUNT(*) AS n FROM support_tickets WHERE email = ?1 AND created_at > ?2").bind(sender, now - 86400000).first();
  const tag = /\[(t_[a-z0-9]{10,30})\]/i.exec(cleanSubject);
  if (tag) {
    const ticket = await db.prepare("SELECT id, email FROM support_tickets WHERE id = ?1").bind(tag[1]).first();
    if (ticket && ticket.email.toLowerCase() === sender) {
      await db.batch([
        db.prepare("INSERT INTO support_messages (id, ticket_id, author_type, author_id, body, created_at) VALUES (?1, ?2, 'email', NULL, ?3, ?4)").bind(id("sm_"), ticket.id, body, now),
        db.prepare("UPDATE support_tickets SET status = 'open', updated_at = ?2 WHERE id = ?1").bind(ticket.id, now),
      ]);
      return { ticketId: ticket.id, appended: true };
    }
  }
  if (Number(recent?.n || 0) >= 20) return { skipped: "rate_limited" };
  const user = await db.prepare("SELECT id FROM users WHERE email = ?1").bind(sender).first();
  let vip = false;
  if (user) {
    const billing = await db.prepare("SELECT status FROM billing_accounts WHERE user_id = ?1").bind(user.id).first().catch(() => null);
    const promo = await db.prepare("SELECT 1 AS yes FROM promo_redemptions WHERE user_id = ?1 AND (is_permanent = 1 OR expires_at > ?2)").bind(user.id, now).first().catch(() => null);
    const grant = await db.prepare("SELECT 1 AS yes FROM vip_grants WHERE user_id = ?1 AND (expires_at IS NULL OR expires_at > ?2)").bind(user.id, now).first().catch(() => null);
    vip = ["active", "trialing", "past_due"].includes(String(billing?.status)) || Boolean(promo) || Boolean(grant);
  }
  const ticketId = id("t_");
  await db.batch([
    db
      .prepare("INSERT INTO support_tickets (id, user_id, email, category, subject, status, priority, source, created_at, updated_at) VALUES (?1, ?2, ?3, 'other', ?4, 'open', ?5, 'email', ?6, ?6)")
      .bind(ticketId, user?.id || null, sender, cleanSubject, vip ? "high" : "normal", now),
    db.prepare("INSERT INTO support_messages (id, ticket_id, author_type, author_id, body, created_at) VALUES (?1, ?2, 'email', ?3, ?4, ?5)").bind(id("sm_"), ticketId, user?.id || null, body, now),
  ]);
  return { ticketId, created: true };
}

export default {
  async email(message, env, ctx) {
    // 1. Never lose mail: forward to the staff inbox first.
    let forwarded = false;
    if (env.FORWARD_TO) {
      try { await message.forward(env.FORWARD_TO); forwarded = true; } catch (error) { console.error("forward failed", error?.message); }
    }
    // 2. File it as a ticket.
    try {
      const raw = await readRaw(message.raw);
      const subject = decodeHeader(message.headers.get("subject") || "");
      const result = await fileEmail(env, { from: message.from, subject, text: extractText(raw) });
      console.log("support email", JSON.stringify({ forwarded, ...result }));
    } catch (error) {
      console.error("ticket filing failed", error?.message);
      if (!forwarded) throw error; // let Email Routing report the failure
    }
  },
  async fetch() {
    return new Response("DigitBox support email worker", { headers: { "Content-Type": "text/plain" } });
  },
};
