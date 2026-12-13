// DigitBox 3.0 platform schema (Community, Studio, VIP, Support, Admin).
//
// One source of truth for the D1 tables the platform uses:
//   * At runtime, ensurePlatformSchema() applies any migration the database
//     hasn't recorded yet in platform_migrations (cheap after the first call
//     per isolate: one SELECT).
//   * scripts/platform-migrations.mjs writes the same statements to
//     cloudflare/migrations/*.sql for `wrangler d1 migrations apply`.
//     tests/platform/schema.test.mjs fails if the two drift apart.
//
// Every statement is idempotent (IF NOT EXISTS), so a database that already
// ran the .sql file through wrangler is safe to "re-apply" at runtime. Nothing
// here alters or drops a pre-existing DigitBox table.

export const MIGRATIONS = [
  {
    version: 1,
    name: "0001_digitbox3_platform",
    statements: [
      // ---- core -------------------------------------------------------------
      "CREATE TABLE IF NOT EXISTS platform_config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT)",
      "CREATE TABLE IF NOT EXISTS platform_rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS audit_log (id TEXT PRIMARY KEY, actor_id TEXT, action TEXT NOT NULL, target_type TEXT, target_id TEXT, details TEXT, created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS vip_grants (user_id TEXT PRIMARY KEY, granted_by TEXT NOT NULL, note TEXT, expires_at INTEGER, created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS member_profiles (user_id TEXT PRIMARY KEY, age_group TEXT NOT NULL DEFAULT 'unknown' CHECK (age_group IN ('unknown','under13','teen','adult')), bio TEXT NOT NULL DEFAULT '', profile_public INTEGER NOT NULL DEFAULT 0, show_vip_badge INTEGER NOT NULL DEFAULT 1, theme TEXT NOT NULL DEFAULT '{}', suspended_until INTEGER, suspended_reason TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)",
      // ---- community ----------------------------------------------------------
      "CREATE TABLE IF NOT EXISTS community_posts (id TEXT PRIMARY KEY, author_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'post' CHECK (kind IN ('post','release','announcement','showcase')), title TEXT NOT NULL, body TEXT NOT NULL, game_id TEXT, media_id TEXT, status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden','removed')), pinned INTEGER NOT NULL DEFAULT 0, like_count INTEGER NOT NULL DEFAULT 0, comment_count INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS community_comments (id TEXT PRIMARY KEY, post_id TEXT NOT NULL, author_id TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden','removed')), created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS community_reactions (post_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (post_id, user_id))",
      "CREATE TABLE IF NOT EXISTS community_follows (follower_id TEXT NOT NULL, creator_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (follower_id, creator_id))",
      "CREATE TABLE IF NOT EXISTS community_reports (id TEXT PRIMARY KEY, target_type TEXT NOT NULL CHECK (target_type IN ('post','comment','game','user')), target_id TEXT NOT NULL, reporter_id TEXT NOT NULL, reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')), action TEXT, resolved_by TEXT, resolved_at INTEGER, created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS community_events (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, vip_only INTEGER NOT NULL DEFAULT 0, featured INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS game_collections (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS game_collection_items (collection_id TEXT NOT NULL, game_id TEXT NOT NULL, added_at INTEGER NOT NULL, PRIMARY KEY (collection_id, game_id))",
      // ---- studio --------------------------------------------------------------
      "CREATE TABLE IF NOT EXISTS studio_projects (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', template TEXT NOT NULL, engine TEXT NOT NULL DEFAULT 'code' CHECK (engine IN ('code','visual')), entry TEXT NOT NULL DEFAULT 'index.html', parent_project_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER)",
      "CREATE TABLE IF NOT EXISTS studio_collaborators (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('editor','viewer')), added_at INTEGER NOT NULL, PRIMARY KEY (project_id, user_id))",
      "CREATE TABLE IF NOT EXISTS studio_blobs (owner_id TEXT NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL, content_type TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (owner_id, hash))",
      "CREATE TABLE IF NOT EXISTS studio_files (project_id TEXT NOT NULL, path TEXT NOT NULL, blob_hash TEXT NOT NULL, size INTEGER NOT NULL, content_type TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (project_id, path))",
      "CREATE TABLE IF NOT EXISTS studio_versions (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, label TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'snapshot' CHECK (kind IN ('snapshot','autosave','publish','restore')), manifest TEXT NOT NULL, total_size INTEGER NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS studio_games (id TEXT PRIMARY KEY, project_id TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'unpublished' CHECK (status IN ('unpublished','published','unlisted','removed')), live_build_id TEXT, pending_build_id TEXT, scheduled_at INTEGER, theme TEXT NOT NULL DEFAULT '{}', featured INTEGER NOT NULL DEFAULT 0, announce INTEGER NOT NULL DEFAULT 1, play_count INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, published_at INTEGER)",
      "CREATE TABLE IF NOT EXISTS studio_builds (id TEXT PRIMARY KEY, game_id TEXT NOT NULL, project_id TEXT NOT NULL, version_id TEXT NOT NULL, owner_id TEXT NOT NULL, manifest TEXT NOT NULL, entry TEXT NOT NULL, total_size INTEGER NOT NULL, notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS studio_preview_tokens (token_hash TEXT PRIMARY KEY, project_id TEXT NOT NULL, owner_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'preview' CHECK (kind IN ('preview','test')), label TEXT NOT NULL DEFAULT '', expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS studio_objects (key TEXT PRIMARY KEY, body BLOB NOT NULL, content_type TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS media_items (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, blob_hash TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('attachment','cover','banner')), content_type TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS game_cloud_saves (game_id TEXT NOT NULL, user_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (game_id, user_id, key))",
      "CREATE TABLE IF NOT EXISTS game_play_daily (game_id TEXT NOT NULL, day TEXT NOT NULL, plays INTEGER NOT NULL DEFAULT 0, players INTEGER NOT NULL DEFAULT 0, returning_players INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (game_id, day))",
      "CREATE TABLE IF NOT EXISTS game_player_days (game_id TEXT NOT NULL, player_hash TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (game_id, player_hash, day))",
      // ---- VIP / AI --------------------------------------------------------------
      "CREATE TABLE IF NOT EXISTS ai_credit_usage (user_id TEXT NOT NULL, month TEXT NOT NULL, credits INTEGER NOT NULL DEFAULT 0, requests INTEGER NOT NULL DEFAULT 0, input_chars INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, month))",
      // ---- support ---------------------------------------------------------------
      "CREATE TABLE IF NOT EXISTS support_tickets (id TEXT PRIMARY KEY, user_id TEXT, email TEXT NOT NULL, category TEXT NOT NULL CHECK (category IN ('bug','feature','account','billing','safety','other')), subject TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','resolved','closed')), priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','high')), source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web','email')), assigned_to TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS support_messages (id TEXT PRIMARY KEY, ticket_id TEXT NOT NULL, author_type TEXT NOT NULL CHECK (author_type IN ('user','staff','email','system')), author_id TEXT, body TEXT NOT NULL, created_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS email_outbox (id TEXT PRIMARY KEY, to_addr TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('sent','failed','no_provider')), provider TEXT, error TEXT, ref TEXT, created_at INTEGER NOT NULL)",
      // ---- indexes (after every table exists) -----------------------------------
      "CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_rate_reset ON platform_rate_limits(reset_at)",
      "CREATE INDEX IF NOT EXISTS idx_posts_feed ON community_posts(status, created_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_posts_author ON community_posts(author_id, created_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_comments_post ON community_comments(post_id, created_at)",
      "CREATE INDEX IF NOT EXISTS idx_follows_creator ON community_follows(creator_id)",
      "CREATE INDEX IF NOT EXISTS idx_reports_status ON community_reports(status, created_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_events_start ON community_events(starts_at)",
      "CREATE INDEX IF NOT EXISTS idx_collections_owner ON game_collections(owner_id)",
      "CREATE INDEX IF NOT EXISTS idx_projects_owner ON studio_projects(owner_id, updated_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_collab_user ON studio_collaborators(user_id)",
      "CREATE INDEX IF NOT EXISTS idx_files_blob ON studio_files(blob_hash)",
      "CREATE INDEX IF NOT EXISTS idx_versions_project ON studio_versions(project_id, created_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_games_status ON studio_games(status, published_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_games_owner ON studio_games(owner_id)",
      "CREATE INDEX IF NOT EXISTS idx_builds_game ON studio_builds(game_id, created_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_preview_expiry ON studio_preview_tokens(expires_at)",
      "CREATE INDEX IF NOT EXISTS idx_media_owner ON media_items(owner_id, created_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_player_days ON game_player_days(game_id, day)",
      "CREATE INDEX IF NOT EXISTS idx_tickets_user ON support_tickets(user_id, updated_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_tickets_queue ON support_tickets(status, priority, updated_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_messages_ticket ON support_messages(ticket_id, created_at)",
      "CREATE INDEX IF NOT EXISTS idx_outbox_created ON email_outbox(created_at DESC)",
    ],
  },
];

export const MIGRATIONS_TABLE =
  "CREATE TABLE IF NOT EXISTS platform_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)";

// SQL text for wrangler (`cloudflare/migrations/NNNN_name.sql`).
export function migrationSql(migration) {
  return (
    `-- ${migration.name}: generated from lib/platform/schema.mjs by scripts/platform-migrations.mjs.\n` +
    "-- Idempotent; safe on a database where the app already applied it at runtime.\n" +
    [MIGRATIONS_TABLE, ...migration.statements].map((s) => s + ";").join("\n") +
    `\nINSERT OR IGNORE INTO platform_migrations (version, name, applied_at) VALUES (${migration.version}, '${migration.name}', CAST(strftime('%s','now') AS INTEGER) * 1000);\n`
  );
}

const ready = new WeakMap();

export function ensurePlatformSchema(db) {
  if (!db) return Promise.reject(Object.assign(new Error("D1 binding DB is missing."), { status: 503, code: "no_storage" }));
  if (!ready.has(db)) {
    const promise = (async () => {
      await db.prepare(MIGRATIONS_TABLE).run();
      const { results } = await db.prepare("SELECT version FROM platform_migrations").all();
      const done = new Set((results || []).map((row) => Number(row.version)));
      for (const migration of MIGRATIONS) {
        if (done.has(migration.version)) continue;
        // Tables are listed before indexes, so one ordered batch is safe.
        await db.batch(migration.statements.map((sql) => db.prepare(sql)));
        await db
          .prepare("INSERT OR IGNORE INTO platform_migrations (version, name, applied_at) VALUES (?1, ?2, ?3)")
          .bind(migration.version, migration.name, Date.now())
          .run();
      }
    })().catch((error) => {
      ready.delete(db);
      throw error;
    });
    ready.set(db, promise);
  }
  return ready.get(db);
}
