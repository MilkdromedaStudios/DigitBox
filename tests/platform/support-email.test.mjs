import test from "node:test";
import assert from "node:assert/strict";
import { createEnv, createUser } from "./helpers.mjs";
import { ensurePlatformSchema } from "../../lib/platform/schema.mjs";
import worker, { extractText, decodeHeader, fileEmail, stripQuoted } from "../../cloudflare/support-email-worker/worker.js";

const MULTIPART = [
  "From: Sam <sam@example.com>",
  "Subject: =?UTF-8?B?SGVscCDwn5iA?=",
  'Content-Type: multipart/alternative; boundary="xyz"',
  "",
  "--xyz",
  "Content-Type: text/plain; charset=utf-8",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "My game won=E2=80=99t load.",
  "",
  "On Mon, Sam wrote:",
  "> old text",
  "--xyz",
  "Content-Type: text/html",
  "",
  "<p>My game won't load.</p>",
  "--xyz--",
].join("\r\n");

test("MIME parsing: encoded subjects, quoted-printable, multipart, quoted replies", () => {
  assert.equal(decodeHeader("=?UTF-8?B?SGVscCDwn5iA?="), "Help 😀");
  assert.equal(stripQuoted(extractText(MULTIPART)), "My game won’t load.");
  assert.equal(extractText("Content-Type: text/html\r\n\r\n<p>Hi<br>there</p><script>x</script>").trim(), "Hi\nthere");
});

test("emails become tickets, replies thread by tag, mail is always forwarded first", async () => {
  const env = createEnv();
  await ensurePlatformSchema(env.DB);
  const vip = createUser(env, { vip: true });
  const email = vip.id + "@example.com";
  const first = await fileEmail(env, { from: email, subject: "Can't log in", text: "Help please" });
  assert.ok(first.created);
  const row = env.DB.sqlite.prepare("SELECT * FROM support_tickets WHERE id = ?").get(first.ticketId);
  assert.equal(row.priority, "high");
  assert.equal(row.source, "email");
  const reply = await fileEmail(env, { from: email, subject: `Re: Can't log in [${first.ticketId}]`, text: "Still broken\n\nOn Tue, DigitBox wrote:\n> Fixed" });
  assert.ok(reply.appended);
  const spoof = await fileEmail(env, { from: "attacker@example.com", subject: `Re: [${first.ticketId}]`, text: "inject" });
  assert.ok(spoof.created, "a different sender can't post into someone's ticket");
  const messages = env.DB.sqlite.prepare("SELECT body FROM support_messages WHERE ticket_id = ? ORDER BY created_at").all(first.ticketId);
  assert.deepEqual(messages.map((m) => m.body), ["Help please", "Still broken"]);
  assert.equal((await fileEmail(env, { from: "MAILER-DAEMON@example.com", subject: "x", text: "y" })).skipped, "automated");

  const forwarded = [];
  const raw = new Blob([MULTIPART]).stream();
  await worker.email({ from: "sam@example.com", headers: new Headers({ subject: "=?UTF-8?B?SGVscCDwn5iA?=" }), raw, forward: async (to) => forwarded.push(to) }, { ...env, FORWARD_TO: "inbox@example.com" });
  assert.deepEqual(forwarded, ["inbox@example.com"]);
  const ticket = env.DB.sqlite.prepare("SELECT subject FROM support_tickets WHERE email = 'sam@example.com'").get();
  assert.equal(ticket.subject, "Help 😀");
});
