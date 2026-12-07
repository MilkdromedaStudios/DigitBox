// Roblox's "Top Playing Now" list for the DigitBox Roblox page. Fixed hosts,
// GET only, no credentials; every field is validated before it is used.
const SORT_ID = "top-playing-now";
const MAX_GAMES = 24;
// Only experiences Roblox rates as suitable for everyone.
const ALLOWED_MATURITY = new Set(["minimal", "mild"]);
const ID = /^[1-9]\d{0,19}$/;
const ARTWORK_URL = /^https:\/\/tr\.rbxcdn\.com\/[A-Za-z0-9-]+\/768\/432\/Image\/Webp\/[A-Za-z0-9-]+$/;

async function getJson(url, request) {
  const response = await request(url, {
    credentials: "omit",
    redirect: "manual",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error("Roblox is unavailable");
  return response.json();
}

export async function loadPopular(request = fetch) {
  const sorts = await getJson(
    "https://apis.roblox.com/explore-api/v1/get-sorts?" +
      new URLSearchParams({ sessionId: crypto.randomUUID(), device: "computer", country: "all" }),
    request
  );
  const sort = Array.isArray(sorts?.sorts) ? sorts.sorts.find((entry) => entry?.sortId === SORT_ID) : null;
  if (!sort || !Array.isArray(sort.games)) throw new Error("Popular list unavailable");

  const games = [];
  const seen = new Set();
  for (const game of sort.games) {
    const universeId = String(game?.universeId ?? "");
    const placeId = String(game?.rootPlaceId ?? "");
    if (!ID.test(universeId) || !ID.test(placeId) || seen.has(universeId)) continue;
    if (game.isSponsored || typeof game.name !== "string" || !game.name.trim()) continue;
    if (game.minimumAge !== 0 || !ALLOWED_MATURITY.has(game.contentMaturity)) continue;
    seen.add(universeId);
    games.push({
      universeId,
      placeId,
      title: game.name.trim().slice(0, 120),
      genre: typeof game.genreL1 === "string" ? game.genreL1.slice(0, 40) : "",
      playing: Number.isFinite(game.playerCount) ? game.playerCount : null,
    });
    if (games.length === MAX_GAMES) break;
  }
  if (!games.length) throw new Error("No popular games returned");

  // Artwork is optional: cards fall back to a placeholder.
  try {
    const params = new URLSearchParams({
      universeIds: games.map((game) => game.universeId).join(","),
      countPerUniverse: "1",
      defaults: "true",
      size: "768x432",
      format: "Webp",
      isCircular: "false",
    });
    const { data } = await getJson("https://thumbnails.roblox.com/v1/games/multiget/thumbnails?" + params, request);
    const art = new Map();
    for (const entry of Array.isArray(data) ? data : []) {
      const image = entry?.thumbnails?.[0];
      if (image?.state === "Completed" && ARTWORK_URL.test(image.imageUrl ?? "")) art.set(String(entry.universeId), image.imageUrl);
    }
    for (const game of games) game.thumbnail = art.get(game.universeId) ?? null;
  } catch {
    for (const game of games) game.thumbnail = null;
  }
  return games;
}

