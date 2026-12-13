// DigitBox VIP: GET /api/vip/status
// Membership, sources (subscription / code / grant), the plan's quotas next
// to the free plan's, and live usage. Billing itself stays on the existing
// /v1/billing endpoints (Stripe Checkout, portal, VIP codes); nothing here
// changes subscriptions.

import { getQuotas, requireDb, requireViewer, router } from "./core.mjs";
import { storageUsed } from "./storage.mjs";
import { creditsUsed } from "./studioAi.mjs";

export const BENEFITS = [
  { group: "Studio", items: ["More storage and bigger uploads", "More private projects and published games", "Longer version history", "Project branching", "More collaborators per project", "More private test links", "Performance profiler", "Premium templates"] },
  { group: "AI", items: ["Larger monthly AI credits", "Bigger project context", "Whole-project, multi-file editing", "Automated debugging from preview errors", "AI game generation", "The more capable AI model"] },
  { group: "Creator", items: ["90-day analytics with retention", "CSV analytics export", "Custom game page themes and banners", "Custom creator page theme", "Scheduled releases"] },
  { group: "Community", items: ["Optional VIP badge", "VIP community events", "More game collections", "Early access to experimental features", "Priority support"] },
];

async function status({ request, env }) {
  const db = await requireDb(env);
  const viewer = await requireViewer(request, env);
  const [storage, projects, games, ai, links, collections, quotas] = await Promise.all([
    storageUsed(db, viewer.id),
    db.prepare("SELECT COUNT(*) AS n FROM studio_projects WHERE owner_id = ?1 AND deleted_at IS NULL").bind(viewer.id).first(),
    db.prepare("SELECT COUNT(*) AS n FROM studio_games WHERE owner_id = ?1 AND status IN ('published','unlisted')").bind(viewer.id).first(),
    creditsUsed(db, viewer.id),
    db.prepare("SELECT COUNT(*) AS n FROM studio_preview_tokens WHERE owner_id = ?1 AND kind = 'test' AND expires_at > ?2").bind(viewer.id, Date.now()).first(),
    db.prepare("SELECT COUNT(*) AS n FROM game_collections WHERE owner_id = ?1").bind(viewer.id).first(),
    getQuotas(db),
  ]);
  const plan = viewer.plan;
  return {
    account: { id: viewer.id, name: viewer.name },
    membership: {
      vip: plan.vip,
      tier: plan.tier,
      sources: plan.sources,
      subscriptionStatus: plan.subscriptionStatus,
      currentPeriodEnd: plan.currentPeriodEnd,
      cancelAtPeriodEnd: plan.cancelAtPeriodEnd,
      promoExpiresAt: plan.promoExpiresAt,
      grantExpiresAt: plan.grantExpiresAt,
      showBadge: Number(viewer.profile.show_vip_badge) === 1,
    },
    usage: {
      storageBytes: storage.used,
      projects: Number(projects?.n || 0),
      publishedGames: Number(games?.n || 0),
      aiCredits: ai.credits,
      aiRequests: ai.requests,
      testLinks: Number(links?.n || 0),
      collections: Number(collections?.n || 0),
    },
    quotas: plan.quotas,
    compare: quotas,
    benefits: BENEFITS,
    aiResetsAt: Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1),
  };
}

export const handleVip = router("/api/vip", [["GET", "/status", status]]);
