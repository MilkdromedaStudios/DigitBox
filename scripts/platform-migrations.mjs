// Writes cloudflare/migrations/<name>.sql from lib/platform/schema.mjs, for
//   npx wrangler d1 migrations apply digitbox-deepforge --remote
// (wrangler reads migrations_dir from cloudflare/wrangler.platform.toml).
// The app also applies the same statements at runtime, idempotently.
import { writeFileSync } from "node:fs";
import { MIGRATIONS, migrationSql } from "../lib/platform/schema.mjs";

for (const migration of MIGRATIONS) {
  const file = new URL(`../cloudflare/migrations/${migration.name}.sql`, import.meta.url);
  writeFileSync(file, migrationSql(migration));
  console.log("wrote", file.pathname);
}
