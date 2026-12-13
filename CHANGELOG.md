# Changelog

All notable changes to **digitbox.dev**. This list is grouped by feature; the
most recent work is at the top.

## Studio templates get a premium look

- **Crystal Keep** replaces the old top-down maze: a torch-lit, six-room
  dungeon with crystals, spike traps, patrolling ghouls, a warden who chases
  you, and a minimap.
- **Sky Hopper** is a longer level with the same polish.
- The visual engine has a new **Polished** look, which you can switch on in
  any visual game's settings. It adds shaded art, real-time lighting,
  particles, screen shake, a title screen, a timer with your best time, and
  smoother platformer jumps. Enemies can now patrol up and down, chase the
  player, and decorations can give off light.
- Games that use the original flat look are unchanged.

## DigitBox 3.0: make games, share them, play what others build

The biggest DigitBox update yet. DigitBox is now a place to create, not just
play.

- **[Studio](/studio)**: build browser games with a visual level editor
  (drag, resize, snap to grid, undo) or code, with a live preview, saved
  versions, private test links and collaborators. An AI helper can explain
  or edit your game, and you review every change before it's applied.
- **Publishing that can't break your game**: players always get the last
  version you published, never your unfinished edits. Roll back any time.
- **[Community games](/play)**: play games made by DigitBox creators, with
  cloud saves.
- **[Community](/community)**: share what you're making, post releases,
  comment, like and follow creators. Built for all ages: no private
  messages, and everything can be reported.
- **[DigitBox VIP](/vip)** (formerly Pro): your membership, storage, AI
  credits and limits in one place, plus more Studio storage and AI,
  premium templates, scheduled releases and creator analytics.
- **[Support Center](/support)**: searchable help, bug reports, feature
  requests and tickets you can track. Email us at support@digitbox.dev.
- Games made in Studio run in a locked-down sandbox on their own address,
  so they can never see your account or saved data.

## DigitBox AI: Basic for everyone, now on Groq

- **Basic** is free, unlimited and needs no account: one message every
  5 seconds. Short, quick answers.
- Signed-in accounts get 5 messages a day with **GPT-OSS 20B**; DigitBox Pro
  is unlimited and adds **GPT-OSS 120B**. Both are OpenAI's open models, run
  by Groq. (These replace the Nemotron models.)
- Used up today's messages? The notice now offers to switch to Basic.

## New game guides, and help that's easier to find

- **Eight new guides**: beginner guides to Elevator Saga, shapez, A Dark Room
  and Sandspiel, the real physics behind Particle Clicker, learning to code
  with games, what open-source games are, and how the DigitBox browser works.
- Guides can now show code, link straight to their game, and every page has
  a proper title.
- The site now has a sitemap.

## 37 new games and a built-in web browser

- **37 open-source games** now sit at the top of the games list, right after
  Minecraft: Clumsy Bird, Tower Building, Sandspiel, Candy Box 2,
  A Dark Room, shapez, PROXX, Elevator Saga, Particle Clicker and more.
  Each plays from its author's own site and is credited in the player's
  panel, with its license and source code.
- **Browser** (in the sidebar): tabs, an address bar, back/forward and a
  start page of sites that work inside DigitBox. Sites that don't allow
  being shown inside other sites open in their own window instead.

## Minecraft: a page for every build, floating game controls

- **Every build has its own address**, like `/projects/minecraft/aerospace`
  (community builds: `/projects/minecraft/community/<id>`). Opening a build
  changes the address, Back closes it, and Share copies it. Old `?play=` /
  `?build=` links still work.
- **The game fills the screen.** The top bar is gone: restart, fullscreen,
  share, new tab and exit float in the corner, faded until you point at
  them, and fold away to just the exit button.

## Minecraft: community builds, Aerospace Client and backup sources

- **Aerospace Client 26.3 is featured** on the Minecraft page: the front card
  in the hero, its own spotlight section, and first in the library.
- **Submit your own build.** A new Submit section takes a GitHub link to a
  standalone Eaglercraft `.html` build. Builds are pinned to the submitted
  commit and appear under **Community** once an admin approves them at
  `/admin/minecraft`. Community builds run isolated from DigitBox accounts.
- **Backup sources.** If GitHub's API is rate limited or blocked, the library
  falls back to a bundled list; games try an optional mirror
  (`MINECRAFT_MIRROR_URL`), then two GitHub addresses.
- **Share links** open a build directly (`?play=` / `?build=`), and the page
  has clearer focus outlines and labelled form errors.
- **Privacy and Terms** now cover Minecraft builds and community submissions.
- Setup: [docs/MINECRAFT_PROJECTS.md](docs/MINECRAFT_PROJECTS.md).

## DigitBox AI is back

- **An AI tab** (`/ai`, in the sidebar and the phone tab bar): DigitBox AI,
  powered by Static, in the hub's look with light and dark themes. Chats are
  saved on your device, replies stream in, and files it makes (documents,
  CSV, SVG images, 3D models, calendar events) download with one tap.
- **Plans:** free accounts get 5 messages a day with Nemotron 3.5 Lightning;
  DigitBox Pro is unlimited and adds Nemotron 3 Ultra. Both are free models.
- **The Static web demo gives real answers** by connecting to your DigitBox
  account at `/ai/connect`, with an AI-only token that can't see your account.
- Setup: [docs/DIGITBOX_AI_SETUP.md](docs/DIGITBOX_AI_SETUP.md).

## Admin projects

- **Edit, hide or delete the built-in games** from `/admin/projects`, for
  example to take a game down after a copyright complaint. A deleted game
  leaves every list, its page answers "not found" and its files stop being
  served (under any folder, case or spelling), within seconds and without a
  rebuild. It can be restored. Lists only
  show built-in games once these changes have loaded, so a deleted game never
  flashes up.
- Games are uploaded and loaded in pieces of about 1 MB, which keeps every
  request inside the Workers Free plan's CPU limit.
- Extra admins are listed by account ID (`ADMIN_USER_IDS`) instead of email,
  since signing up doesn't verify emails.
- **Fixes to added games' saves:** progress survives the game reloading
  itself, saves made as you leave are kept, and two tabs no longer overwrite
  each other. `localStorage` behaves like the real thing (`hasOwnProperty`,
  `instanceof Storage`), and links a game opens work normally.
- **Other fixes:** a "not found" page for removed games, names in any script,
  the admin dashboard on deployments without D1, and lists refreshing reliably
  after changes.

- **Add games from the admin page.** `/admin/projects` creates a project from
  a name, an emoji, a colour theme and its HTML (upload or paste, up to 5 MB),
  with an optional description and genre. It can also edit, test, hide and
  delete projects. Projects show up on the home page, the Games page, search
  and the Library as soon as they're saved, newest first. They're stored in
  Cloudflare D1, so no rebuild is needed. See `docs/ADMIN_PROJECTS.md`.
- **Sandboxed player.** Added games run without access to DigitBox's storage,
  cookies or login tokens. Their `localStorage` and cookies still work and
  are saved per game, with a **Reset progress** button.
- **Admin access is checked on the server:** the site owner, plus accounts
  listed in `ADMIN_USER_IDS`.
- **Security fixes:** publishing and deleting content (`/api/content/publish`,
  `/api/content/delete`) now requires an admin; before, anyone could call
  them. `/api/content/file` rejects `..` paths. Game saves no longer copy the
  site's login token.

## YouTube videos

- **Videos from all of YouTube.** With a YouTube Data API key
  (`YOUTUBE_API_KEY`, see `docs/YOUTUBE_API_SETUP.md`) the site shows popular
  videos (US charts by default; `YOUTUBE_REGION` picks another country, or
  `auto` for each visitor's own), Shorts, and YouTube search.
- **Sections:** the home page is organised as **Recommended** (first),
  **Videos**, **Shorts** and **Games**. Videos has category filters, such as
  Gaming and Music, where YouTube has a chart.
- **The DigitBox channel** has its own section near the bottom of the home page
  and a chip on the Videos page.
- Videos show their length, LIVE status and channel picture. Videos whose owners
  block playback on other sites show a "Watch on YouTube" button instead of a broken player.
- The watch page loads YouTube's player only when you press play.
- Watch history is kept for 30 days, and cached YouTube data for at most a few
  days, as YouTube's API policies require.
- "Like" is now **Save** (it saves to your Library, not to YouTube). New
  **Terms** page, and YouTube attribution where videos appear.
- The DigitBox logo in the header is now the box mark from the favicon.

## Entertainment hub

DigitBox is now an entertainment site for videos and cloud games instead of a
portfolio. The old site is saved in `archive/digitbox-portfolio-2026-10-20.zip`.

- **YouTube-style layout** — a top bar with search, a sidebar that collapses
  to an icon rail, and a bottom tab bar on phones. Works in dark and light
  themes with your accent colour.
- **Videos** — uploads from the DigitBox YouTube channel appear automatically.
  Watch them on a full watch page with Like, Share, Subscribe, a description
  and an Up next list.
- **Shorts** — a swipeable, full-screen vertical feed.
- **Cloud Games** — every project is now a cloud game with its own cover art,
  genre tags and filters. Games still open in the full-screen player with
  autosave.
- **Search** across videos, Shorts, games and posts.
- **Library** — watch/play history, liked videos and games, and the notes
  scratchpad, all saved on your device.
- **Removed** — Digitbox AI, AppGPT and the DEEPFORGE beta, along with their
  workflows. Accounts, profiles and DigitBox Pro are unchanged.

## Digitbox AI + easter eggs

- **Digitbox AI** — a real, built-in AI assistant with its own **Digitbox AI**
  tab.
  - Chat interface with a saved-conversations sidebar. Chats are stored on your
    device (no account needed); create, switch, and delete conversations.
  - **Public request API**, CORS-enabled:
    - `GET /ai/api/request?message=Hello`
    - `GET /ai/api/request/Hello%20there`
    - `POST /api/ai/request` with `{ "message": "…" }` or
      `{ "messages": [ … ] }`
    - Returns `{ "ok": true, "reply": "…", "model": "…" }`; add `?info=1` to
      check configuration.
  - Provider-agnostic: works with any free OpenAI-compatible provider (Groq,
    Google Gemini, OpenRouter, Hugging Face) via a single `AI_API_KEY`. Shows a
    friendly "not switched on" notice until a key is configured. See
    `docs/DIGITBOX_AI_SETUP.md`.
- **Secret easter eggs** (trigger-only, so they cost nothing at idle):
  - The Konami code (↑ ↑ ↓ ↓ ← → ← → B A) rains emoji.
  - Typing `digitbox` anywhere triggers a rainbow flash.
  - Tapping the footer five times quickly starts party mode.
  - Sending "do a barrel roll" to Digitbox AI spins the page.

## Gallery

- Replaced the **View Raw** button with a per-project **Like (♥)** toggle;
  likes are saved on your device.
- Added **All / ♥ Liked** tabs to view just your liked projects.
- Added a **project search bar** (filters by title / name).
- Added a **"Jot things down"** notes scratchpad that auto-saves on your device.
- Removed the "view other people" community/stats section.
- Fixed the Gallery briefly showing "no projects" before the list finished
  loading (now shows a clear "Loading…" state).

## Look & performance

- Refreshed the whole site with a **dark "liquid glass"** look — frosted glass
  surfaces, gradient headings, clean hairline borders.
- **Performance pass:** removed the CPU-heavy effects (the WebGL hero effect,
  SVG refraction, cursor-follow highlight, looping animations, and hover
  motion). The glass is now fully static, so it stays light on the CPU/GPU.
- Themed focus rings, scrollbars, and refined buttons; light theme preserved.

## Games — autosave (beta)

- **Autosave for every game.** Progress is captured from each game's own
  browser storage and mirrored to durable places so you don't have to start
  over:
  - three tiers per game — **localStorage**, a **cookie**, and **IndexedDB**;
  - covers games that save in **IndexedDB** (Unity/Godot/Construct-style
    exports), not just localStorage.
- A floating **save panel** on each game: autosave toggle, **Save now**,
  **Load save**, **Reset**, and **Export / Import** a save file.
- Safety: autosave is armed only after restore, never shrinks an existing save
  (so a freshly-started game can't overwrite real progress), and restores only
  when a game boots empty. Honest status — it only says "Saved" when data was
  actually captured.
- External, cross-origin games (e.g. the Eaglercraft Launcher) are detected and
  clearly marked as not autosaveable.

## Accounts

- The **Login** button now auto-disables when the site has no Supabase keys
  configured, with a clear notice on the login page (accounts can't work
  without them). Everything else stays fully usable.

## Housekeeping

- Removed **Octo Loader** from the site (it moved to its own repository):
  deleted its pages, nav tab, bundled download, CI workflow, and styles.
- Added a public changelog (this page).
