// Removes everything the DigitBox 3.0 platform stores about one account.
// Called by DELETE /v1/auth/account before the user row is deleted, and by
// the admin API. Stored files are deleted from R2 (or the D1 fallback) too.

import { ensurePlatformSchema } from "./schema.mjs";
import { blobKey, storageBackend } from "./storage.mjs";

export async function deletePlatformUserData(env, userId) {
  const db = env.DB;
  await ensurePlatformSchema(db);
  const projects = (await db.prepare("SELECT id FROM studio_projects WHERE owner_id = ?1").bind(userId).all()).results || [];
  const games = (await db.prepare("SELECT id FROM studio_games WHERE owner_id = ?1").bind(userId).all()).results || [];
  const statements = [];
  for (const { id } of projects) {
    statements.push(db.prepare("DELETE FROM studio_files WHERE project_id = ?1").bind(id));
    statements.push(db.prepare("DELETE FROM studio_versions WHERE project_id = ?1").bind(id));
    statements.push(db.prepare("DELETE FROM studio_collaborators WHERE project_id = ?1").bind(id));
    statements.push(db.prepare("DELETE FROM studio_preview_tokens WHERE project_id = ?1").bind(id));
  }
  for (const { id } of games) {
    statements.push(db.prepare("DELETE FROM studio_builds WHERE game_id = ?1").bind(id));
    statements.push(db.prepare("DELETE FROM game_cloud_saves WHERE game_id = ?1").bind(id));
    statements.push(db.prepare("DELETE FROM game_play_daily WHERE game_id = ?1").bind(id));
    statements.push(db.prepare("DELETE FROM game_player_days WHERE game_id = ?1").bind(id));
    statements.push(db.prepare("DELETE FROM game_collection_items WHERE game_id = ?1").bind(id));
    statements.push(db.prepare("UPDATE community_posts SET game_id = NULL WHERE game_id = ?1").bind(id));
  }
  const byUser = [
    "DELETE FROM studio_games WHERE owner_id = ?1",
    "DELETE FROM studio_projects WHERE owner_id = ?1",
    "DELETE FROM studio_collaborators WHERE user_id = ?1",
    "DELETE FROM game_cloud_saves WHERE user_id = ?1",
    "DELETE FROM community_comments WHERE author_id = ?1",
    "DELETE FROM community_comments WHERE post_id IN (SELECT id FROM community_posts WHERE author_id = ?1)",
    "DELETE FROM community_reactions WHERE user_id = ?1",
    "DELETE FROM community_reactions WHERE post_id IN (SELECT id FROM community_posts WHERE author_id = ?1)",
    "DELETE FROM community_posts WHERE author_id = ?1",
    "DELETE FROM community_follows WHERE follower_id = ?1 OR creator_id = ?1",
    "DELETE FROM community_reports WHERE reporter_id = ?1",
    "DELETE FROM game_collection_items WHERE collection_id IN (SELECT id FROM game_collections WHERE owner_id = ?1)",
    "DELETE FROM game_collections WHERE owner_id = ?1",
    "DELETE FROM media_items WHERE owner_id = ?1",
    "DELETE FROM member_profiles WHERE user_id = ?1",
    "DELETE FROM vip_grants WHERE user_id = ?1",
    "DELETE FROM ai_credit_usage WHERE user_id = ?1",
    "DELETE FROM support_messages WHERE ticket_id IN (SELECT id FROM support_tickets WHERE user_id = ?1)",
    "DELETE FROM support_tickets WHERE user_id = ?1",
  ];
  for (const sql of byUser) statements.push(db.prepare(sql).bind(userId));
  await db.batch(statements);

  const blobs = (await db.prepare("SELECT hash FROM studio_blobs WHERE owner_id = ?1").bind(userId).all()).results || [];
  if (blobs.length) await storageBackend(env).delete(blobs.map((b) => blobKey(userId, b.hash)));
  await db.prepare("DELETE FROM studio_blobs WHERE owner_id = ?1").bind(userId).run();
  return { projects: projects.length, games: games.length, files: blobs.length };
}
