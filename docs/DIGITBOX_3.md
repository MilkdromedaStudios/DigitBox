# DigitBox 3.0 platform

DigitBox 3.0 adds Community, Studio (a browser game IDE with a visual level editor), community games, an expanded DigitBox VIP, a Support Center with email tickets, and a platform admin dashboard. Everything runs on the existing Cloudflare Pages app, its D1 database and its account system. Existing games, accounts, billing, saves and admin tools are unchanged.

## Where things are

| Area | Pages | API (edge) | Server code |
| --- | --- | --- | --- |
| Community | `/community`, `/community/post/[id]`, `/creator/[id]` | `/api/community/*`, `/api/media/[id]` | `lib/platform/community.mjs` |
| Studio | `/studio`, `/studio/[id]` | `/api/studio/*` | `lib/platform/studio.mjs`, `studioAi.mjs`, `storage.mjs`, `templates.mjs` |
| Community games | `/play`, `/play/[slug]` | `/api/play/*` (incl. sandboxed `run/` and `preview/`) | `lib/platform/play.mjs` |
| VIP | `/vip` | `/api/vip/status` (billing stays on `/v1/billing/*`) | `lib/platform/vip.mjs`, `core.mjs` (`resolvePlan`, quotas) |
| Support | `/support`, `/support/tickets/[id]` | `/api/support/*` | `lib/platform/support.mjs`, `faq.mjs`, `email.mjs` |
| Admin | `/admin/platform` (linked from `/admin`) | `/api/platform-admin/*` | `lib/platform/admin.mjs` |
| Inbound email | `support@digitbox.dev` | Email Worker | `cloudflare/support-email-worker/worker.js` |

Game runtime files: `public/studio/engine.js` (visual engine that plays `scene.json`) and `public/studio/bridge.js` (the `window.DigitBox` save/load bridge, console relay and profiler).

Navigation: a "Create & connect" group in the sidebar (Community, Studio, Community games, DigitBox VIP, Support) and a phone tab bar (Home, Games, Community, Studio, You). The old external Community link is now labelled "Blog".

## Features

**Community.** Feed with search, filters (posts, releases, showcases, announcements, following), pinned posts, cursor pagination; posts with optional image and linked game; comments; likes; follows; reports; creator portfolios; game collections; community events (some VIP-only); automatic release announcements when a game is first published. Announcements are admin-only.

**Studio.** Projects from templates (blank, canvas, visual platformer; VIP: top-down maze, physics). The IDE has a file tree (create, upload, rename, delete), CodeMirror 6 editors for HTML/CSS/JS/JSON, and a visual level editor for `scene.json`: drag, resize, snap to grid, inspector, undo, duplicate, zoom and keyboard nudge. It autosaves after 4 s and saves on Ctrl/Cmd+S; Ctrl/Cmd+Enter runs the preview. The live preview shows a console, and VIP members get a profiler (FPS, frame-time p95, long tasks, heap, DOM nodes). Studio also has named versions with restore (restore points are taken automatically), VIP branching into a new project, private test links, collaborators (editor/viewer), analytics with VIP retention and CSV export, and project settings.

**Separate development and live builds.** Editing changes only the draft. Publishing snapshots the draft into an immutable build (a manifest of content hashes). Players are only ever served the game's `live_build_id`, so unfinished edits can't break a live game. Rollback to any earlier build, unpublishing and VIP scheduled releases are supported; a scheduled build is promoted the first time the game is read after its release time, so no cron job is needed.

**Studio AI** (Groq, via the existing `lib/aiServer.js`). Modes: explain and edit the open file (everyone); edit the whole project, fix preview errors, and generate a game (VIP). The AI only proposes changes. The creator reviews them, and applying takes a "Before AI edit" restore point first. Monthly credits are reserved atomically before the call and refunded if it fails. VIP uses the more capable model and a larger context.

**VIP** (`/vip`). Shows membership status and sources (Stripe subscription, VIP code, admin grant, staff), usage meters (storage, projects, published games, AI credits, test links, collections), the benefit list, a free-vs-VIP comparison, subscribe/manage subscription (existing Stripe Checkout and portal) and VIP code redemption. The VIP badge (optional) and custom creator-page theme are also set here. The existing "Pro" subscription is VIP: billing, Stripe and VIP codes are unchanged.

**Support.** Searchable help articles, ticket form (bug, feature, account, billing, safety, other; guests give an email; optional browser context), ticket list and threads, close/reopen. VIP and safety tickets are high priority. Staff reply from the ticket page; replies are emailed to the customer when an email provider is configured. Every outbound email attempt is recorded in `email_outbox` with its real status.

**Admin** (`/admin/platform`). Overview with counts, estimated operating costs and system health. Users: search, grant/revoke VIP, suspend, set age group, purge platform content. Also: report queue (dismiss, hide, remove, suspend author), posts (pin, hide, remove, restore), games (feature, unpublish, remove, restore), projects, support queue (assign, priority), VIP quotas, cost assumptions, feature flags (kill switches with audience), blocked terms, community events, AI usage by month and user, storage by creator with orphan cleanup, email log with a test send, and a paginated audit log. Every admin change is audited.

## Security and privacy

* **Game isolation.** Games and previews are served with `Content-Security-Policy: sandbox allow-scripts …` (no `allow-same-origin`) and are framed with the matching `sandbox` attribute, so they run in an opaque origin. They can't read DigitBox cookies, localStorage (the sign-in token lives there) or IndexedDB, even if opened directly. `frame-ancestors` limits who can frame them. With `STUDIO_RUN_ORIGIN` set, games are also served from a separate hostname (`play.digitbox.dev`). `cloudflare/pages-entry.js` lets that host serve only `/api/play/run/*`, `/api/play/preview/*` and the two Studio scripts; everything else returns 404 there.
* **Narrow bridge.** The only channel from a game to DigitBox is `postMessage`, handled by `components/platform/GameHost.js`. It accepts messages only from that frame's window, only the ops save/load/remove, keys of 1–40 `[A-Za-z0-9_-]` and string values up to 64 KB. The host page makes the cloud-save request itself, for that game only. Previews keep saves in memory.
* **Server-side enforcement.** Roles, plans, quotas, VIP features and feature flags are checked on the server for every request. Rate limits are stored in D1. Uploads are checked: path rules (no `..`, dotfiles or odd characters), an extension allowlist, magic bytes for binaries, valid UTF-8 for text, per-upload and per-account size limits. Text is cleaned of control and bidi characters. Media is served with `default-src 'none'` and a sandbox. Studio blobs are stored per owner and content-addressed.
* **Age safeguards.** People enter a birth year once and only the age group is stored. Under-13s can read but not post, and their profiles are private. Teens (13–18, treated conservatively) can't share contact details. There is no private messaging. Safety, reporting, privacy controls and account deletion are free for everyone.
* **Account deletion.** `DELETE /v1/auth/account` deletes all platform data (projects, files, versions, builds, games, posts, comments, media, saves, tickets) and the R2 objects. If that fails, it fails closed and nothing is deleted.
* **Admin endpoints** require an admin account (`OWNER_USER_ID` / `ADMIN_USER_IDS`) and are audited.

## Provisioned Cloudflare resources (done through the API on 2026-12-13)

| Resource | State |
| --- | --- |
| R2 bucket `digitbox-studio` (ENAM, Standard) | Created. Public r2.dev access off. Lifecycle rule aborts incomplete multipart uploads after 1 day. |
| Pages project `digitbox`, production binding `STUDIO_BUCKET` → `digitbox-studio` | Added. `BUCKET`, `ROBLOX_CACHE`, `DB` and all 10 existing variables/secrets verified unchanged. Takes effect on the next production deployment. |
| D1 `digitbox-deepforge` | Migration `0001_digitbox3_platform` applied: 31 new tables plus indexes, version 1 recorded. The existing 25 tables and their data are untouched. The app also applies it automatically if missing. |
| Worker `digitbox-support-email` | Deployed with bindings `DB` (D1) and `FORWARD_TO` (the account's verified destination inbox). workers.dev URL disabled. |
| Email Routing rule "DigitBox support tickets" | `support@digitbox.dev` → Worker. The Worker forwards each message to the staff inbox first, then files a ticket (or appends to one when the subject has `[t_…]` and the sender matches). The existing `chris@` rule and the catch-all are unchanged. |
| Pages custom domain `play.digitbox.dev` + proxied CNAME → `digitbox.pages.dev` | Active (certificate issued). Production variable `STUDIO_RUN_ORIGIN=https://play.digitbox.dev` set (plain text; the PATCH merges, and all existing secrets were verified unchanged). Until this code is deployed, that host serves the current site; after deployment, `cloudflare/pages-entry.js` limits it to game files. |

Nothing was deleted, and nothing with a recurring charge was added. R2, D1, Email Routing, Email Workers and Pages custom domains are used within Cloudflare's free allowances; R2 storage beyond 10 GB is billed per GB.

## Configuration

| Variable | Purpose |
| --- | --- |
| `STUDIO_BUCKET` (R2 binding) | Studio storage. Without it, files up to 1.5 MB are stored in D1. |
| `STUDIO_RUN_ORIGIN` | e.g. `https://play.digitbox.dev`. When set, games and previews load from that host. |
| `RESEND_API_KEY` | Enables outbound email (receipts, staff replies). |
| `SUPPORT_FROM_EMAIL` | Default `DigitBox Support <support@digitbox.dev>`. |
| `SUPPORT_INBOX_EMAIL` | Where new-ticket notifications are emailed. |

Quotas, cost assumptions, feature flags and blocked terms are edited in `/admin/platform`. They are stored in `platform_config`, clamped to safe ranges, and audited.

## Tests

* `npm run test:platform`: 21 tests over a real SQLite-backed D1 shim and an in-memory R2. They cover community (age gates, contact info, likes, reports, moderation, rate limits), Studio (paths, quotas, versions, publish/live separation, scheduled releases, rollback, preview tokens, sandbox headers, saves bridge API, analytics), Studio AI (credits, refunds, unsafe paths dropped), support tickets, VIP status/grants/quota clamps, account deletion through the account Worker, the migration file, and the email Worker's parser and filing.
* `npm run test:security`: the existing 54 tests still pass.
* `npm run typecheck` and `next build` pass.
* A browser run of the full flow (real pages in Chromium, real API handlers over the D1 shim) covered creating a project, the visual and code editors, saving, sandboxed preview, applying an AI multi-file edit, console relay, publishing, the play page with a cloud save written to D1, the release announcement in Community, VIP, opening a ticket, every admin tab and a staff reply. Inside the game frame, `window.parent.localStorage` throws `SecurityError`.

## Known limitations

* **Outbound email is not sending yet.** No email-sending provider is configured. Cloudflare Email Routing only forwards inbound mail. Until `RESEND_API_KEY` is set (with `digitbox.dev` verified in Resend: SPF/DKIM records it provides), receipts and staff replies are saved in the ticket thread and in `email_outbox` as `no_provider`, not delivered. Customers see replies in the Support Center when signed in.
* **Inbound email** to `support@digitbox.dev` has been configured but not yet verified with a real message from outside. Send one test email and check that it arrives in the staff inbox and appears as a ticket in `/admin/platform#support`.
* **Studio AI** runs one pass per request (it can change many files at once, with review), not a long-running autonomous agent. It needs `GROQ_API_KEY`, which is already set in production.
* **Ad-free:** DigitBox only shows ads on guide articles, so there is no separate VIP ad setting to enforce.
* **Separate origin:** `play.digitbox.dev` is a subdomain of digitbox.dev. The sandbox (opaque origin) is the main protection, and the subdomain is defence in depth. A separate registrable domain would be stronger but needs a domain purchase.
* Premium "assets" are the VIP templates; there is no asset marketplace.
