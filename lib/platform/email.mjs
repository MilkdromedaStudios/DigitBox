// Outbound email for support notifications.
//
// Cloudflare Email Routing (which receives support@digitbox.dev) can't send
// mail to arbitrary people, so outbound mail needs a sending provider:
//   RESEND_API_KEY      Resend's HTTP API (domain digitbox.dev verified there)
//   SUPPORT_FROM_EMAIL  sender, default "DigitBox Support <support@digitbox.dev>"
//   SUPPORT_INBOX_EMAIL where new-ticket alerts go (staff inbox)
// Without a provider every message is still recorded in email_outbox with
// status "no_provider", and the support center shows replies in the app, so
// no reply is ever lost. Each attempt's real outcome is stored; nothing is
// reported as sent unless the provider accepted it.

import { newId, now } from "./core.mjs";

export function emailProvider(env) {
  if (String(env.RESEND_API_KEY || "").trim()) return "resend";
  return null;
}

export async function sendEmail(env, { to, subject, text, ref = "" }) {
  const db = env.DB;
  const provider = emailProvider(env);
  const from = String(env.SUPPORT_FROM_EMAIL || "DigitBox Support <support@digitbox.dev>");
  let status = "no_provider";
  let error = null;
  if (provider === "resend") {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + String(env.RESEND_API_KEY).trim(), "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [to], subject, text, reply_to: "support@digitbox.dev" }),
      });
      if (response.ok) status = "sent";
      else {
        status = "failed";
        error = "HTTP " + response.status + " " + (await response.text().catch(() => "")).slice(0, 300);
      }
    } catch (e) {
      status = "failed";
      error = String(e?.message || e).slice(0, 300);
    }
  }
  await db
    .prepare("INSERT INTO email_outbox (id, to_addr, subject, body, status, provider, error, ref, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)")
    .bind(newId("e_"), to, subject.slice(0, 200), text.slice(0, 20000), status, provider, error, ref, now())
    .run()
    .catch(() => {});
  return { status, error };
}
