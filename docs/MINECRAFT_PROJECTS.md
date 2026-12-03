# Minecraft page: builds, backends and community submissions

The Minecraft page (`/projects/minecraft`) lists every standalone `.html`
build in the public
[`MilkdromedaStudios/all-of-eaglercraft`](https://github.com/MilkdromedaStudios/all-of-eaglercraft)
repository, plus community builds that visitors submit and an admin approves.

## Featured build

`Aerospace Client 26.3` is the featured build: it's the front card in the hero,
has its own spotlight section, and is pinned first in the library. To feature a
different build, change `SPOTLIGHT` and the third `FEATURED` entry in
`pages/projects/minecraft/[[...path]].js` (matched by part of the file name) and
`FEATURED_BUILD` in `lib/minecraftBuilds.js`.

## Backends

So the page keeps working when GitHub is rate limited, slow or blocked on a
network, each part has fallbacks (`lib/minecraftBuilds.js`):

| What | Tried in order |
| --- | --- |
| The list of builds (`/api/minecraft/catalog`) | GitHub API → `data/minecraft-builds.json` (a saved copy bundled with the site) |
| A build's HTML (`/api/minecraft/play?file=`) | `MINECRAFT_MIRROR_URL` (optional) → `raw.githubusercontent.com` → `github.com/.../raw/...` |

- **`GITHUB_TOKEN`** (already used elsewhere on the site): when set, the
  catalog uses it, which raises GitHub's limit from 60 to 5,000 requests an
  hour. Without it, busy periods may fall back to the saved list.
- **`MINECRAFT_MIRROR_URL`** (optional): the public URL of a copy of the
  repository's `.html` files, e.g. a public Cloudflare R2 bucket
  (`https://pub-xxxx.r2.dev/minecraft`). Files must keep the same names. When
  set it's tried first. Set it in Cloudflare Pages → Settings → Variables.
- **Refreshing the saved list:** regenerate `data/minecraft-builds.json` when
  builds are added or renamed, so the fallback list stays current. The page
  shows "BACKUP LIST" instead of "GITHUB SOURCE" while it's using it.

Responses carry an `X-DigitBox-Backend` header saying which source answered.
Both endpoints are public JSON/HTML, so other tools can use them too.

## Community submissions

Visitors submit a build from the **Submit** section of the Minecraft page: a
name, a GitHub link to a standalone `.html` file in a public repository, a
category, and optionally a creator name, description and contact.

- Only GitHub links are accepted (`github.com/<owner>/<repo>/blob/...`,
  `.../raw/...` or `raw.githubusercontent.com/...`). The server checks the file
  exists and **pins the link to the commit it points to**, so an approved build
  can't be swapped for something else later.
- Each visitor can submit 5 builds a day (tracked with a daily-rotating hash of
  their IP, cleared on review or after two days); the queue holds up to 300
  pending builds.
- Review them at **`/admin/minecraft`** (also linked from `/admin`): approve,
  change the category, unpublish, reject or delete. Approved builds appear in
  the library under **Community**; nothing else is public.
- Community builds are streamed through `/api/minecraft/play?id=<id>` with a
  `Content-Security-Policy: sandbox` header and a sandboxed iframe, so they run
  in an isolated origin with no access to DigitBox's cookies, storage or login.
  Some builds may not keep saved worlds there.

Submissions are stored in the Cloudflare D1 database (`minecraft_submissions`
table, created automatically), so they work on the Cloudflare deployment. On
deployments without D1 (e.g. Vercel) the form says submissions aren't open.

## Build addresses and the player

Every build has its own address, which opens it straight away:

- `/projects/minecraft/<build>` for library builds. The featured builds have
  short ones (`ALIASES`: `/projects/minecraft/aerospace`,
  `/projects/minecraft/eaglercraft-1.8`, `/projects/minecraft/eaglercraft-1.12`);
  every other build's comes from its name, e.g.
  `/projects/minecraft/eaglercraftx-1.8-en`.
- `/projects/minecraft/community/<id>` for approved community builds.

Opening and closing a build changes the address without leaving the page, so
Back closes the game. The player's **Share** button copies the address. Old
links (`?play=<file name>` and `?build=<id>`) move to the new addresses.

The game fills the screen. Its controls (restart, fullscreen, share, new tab
and exit) float in the top-right corner, faded until the pointer reaches
them, and the **›** button folds them down to just exit.

## API summary

| Endpoint | Who | What |
| --- | --- | --- |
| `GET /api/minecraft/catalog` | anyone | `{ files: [{ name, size }], backend, ... }` |
| `GET /api/minecraft/play?file=` / `?id=` | anyone | the build's HTML |
| `GET /api/minecraft/submissions` | anyone | approved community builds |
| `POST /api/minecraft/submissions` | anyone | submit a build for review |
| `GET/PATCH/DELETE /api/admin/minecraft/submissions` | admins | review submissions |
