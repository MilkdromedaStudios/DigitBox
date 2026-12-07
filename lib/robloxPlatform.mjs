// Roblox data for digitbox.dev/roblox: popular lists, search and one game's
// stats, from Roblox's public APIs. Fixed hosts, no credentials, redirects
// refused, and every field is checked before it reaches a page.
//
// Only experiences Roblox rates Minimal or Mild for all ages are returned;
// a game page refuses anything else, and refuses when the rating can't be read.

export const PLACE_ID = /^[1-9]\d{0,19}$/;
export const ART_URL = /^https:\/\/tr\.rbxcdn\.com\/[A-Za-z0-9-]+\/(?:768\/432|256\/256)\/Image\/Webp\/[A-Za-z0-9-]+$/;
export const PAGE_TOKEN = /^[A-Za-z0-9+/=_-]{1,400}$/;
const ALLOWED_MATURITY = new Set(["minimal", "mild"]);
const HOME_SORTS = ["top-playing-now", "top-trending", "up-and-coming", "fun-with-friends", "top-revisited"];
const ROW_GAMES = 24;
const SEARCH_GAMES = 60;
const GAME_IMAGES = 6;

const API = {
  sorts: "https://apis.roblox.com/explore-api/v1/get-sorts",
  search: "https://apis.roblox.com/search-api/omni-search",
  universe: (placeId) => `https://apis.roblox.com/universes/v1/places/${placeId}/universe`,
  games: "https://games.roblox.com/v1/games",
  votes: "https://games.roblox.com/v1/games/votes",
  maturity: "https://apis.roblox.com/experience-guidelines-api/experience-guidelines/get-age-recommendation",
  art: "https://thumbnails.roblox.com/v1/games/multiget/thumbnails",
  icons: "https://thumbnails.roblox.com/v1/games/icons",
};

// An error with a status and a message that is safe to show visitors.
export class RobloxError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function getJson(request, url, init = {}) {
  const response = await request(url, {
    ...init,
    credentials: "omit",
    redirect: "manual",
    headers: { Accept: "application/json", ...init.headers },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const error = new Error(`Roblox HTTP ${response.status}`);
    error.upstreamStatus = response.status;
    throw error;
  }
  return response.json();
}

const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
const words = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const kidSafe = (minimumAge, maturity) => minimumAge === 0 && ALLOWED_MATURITY.has(maturity);

function likedPercent(up, down) {
  return up !== null && down !== null && up + down > 0 ? Math.round((up * 100) / (up + down)) : null;
}

// One entry from Roblox's explore or search API, or null to skip it.
function summarize(game) {
  const universeId = String(game?.universeId ?? "");
  const placeId = String(game?.rootPlaceId ?? "");
  if (!PLACE_ID.test(universeId) || !PLACE_ID.test(placeId)) return null;
  if (game.isSponsored || !words(game.name, 120)) return null;
  if (!kidSafe(game.minimumAge, game.contentMaturity)) return null;
  return {
    universeId,
    placeId,
    title: words(game.name, 120),
    genre: words(game.genreL1, 40),
    playing: count(game.playerCount),
    rating: likedPercent(count(game.totalUpVotes), count(game.totalDownVotes)),
  };
}

function pick(list, max) {
  const games = [];
  const seen = new Set();
  for (const entry of Array.isArray(list) ? list : []) {
    const game = summarize(entry);
    if (!game || seen.has(game.universeId)) continue;
    seen.add(game.universeId);
    games.push(game);
    if (games.length === max) break;
  }
  return games;
}

// Wide artwork for cards. Optional: cards fall back to a coloured tile.
async function addArtwork(request, games) {
  const ids = [...new Set(games.map((game) => game.universeId))];
  const art = new Map();
  const batches = [];
  for (let i = 0; i < ids.length; i += 50) batches.push(ids.slice(i, i + 50));
  await Promise.all(
    batches.map(async (batch) => {
      try {
        const query = new URLSearchParams({
          universeIds: batch.join(","),
          countPerUniverse: "1",
          defaults: "true",
          size: "768x432",
          format: "Webp",
          isCircular: "false",
        });
        const { data } = await getJson(request, `${API.art}?${query}`);
        for (const entry of Array.isArray(data) ? data : []) {
          const image = entry?.thumbnails?.[0];
          if (image?.state === "Completed" && ART_URL.test(image.imageUrl ?? "")) art.set(String(entry.universeId), image.imageUrl);
        }
      } catch {}
    })
  );
  for (const game of games) game.thumbnail = art.get(game.universeId) ?? null;
}

// Roblox's home lists: Top Playing Now, Top Trending, Up-and-Coming, ...
export async function loadHome(request = fetch) {
  const query = new URLSearchParams({ sessionId: crypto.randomUUID(), device: "computer", country: "all" });
  const data = await getJson(request, `${API.sorts}?${query}`);
  const sorts = Array.isArray(data?.sorts) ? data.sorts : [];
  const rows = [];
  for (const id of HOME_SORTS) {
    const sort = sorts.find((entry) => entry?.sortId === id);
    const games = pick(sort?.games, ROW_GAMES);
    if (games.length) rows.push({ id, title: words(sort.sortDisplayName, 60) || id, games });
  }
  if (!rows.length) throw new Error("No lists returned");
  await addArtwork(request, rows.flatMap((row) => row.games));
  return { rows };
}

// Every Roblox experience, 60 at a time; `next` fetches the following page.
export async function loadSearch(query, page = "", request = fetch) {
  const params = new URLSearchParams({ searchQuery: query, sessionId: crypto.randomUUID(), pageType: "all" });
  if (page) params.set("pageToken", page);
  const data = await getJson(request, `${API.search}?${params}`);
  const results = Array.isArray(data?.searchResults) ? data.searchResults : [];
  const found = results.flatMap((group) => (group?.contentGroupType === "Game" && Array.isArray(group.contents) ? group.contents : []));
  const games = pick(found, SEARCH_GAMES);
  await addArtwork(request, games);
  const next = typeof data?.nextPageToken === "string" && PAGE_TOKEN.test(data.nextPageToken) ? data.nextPageToken : null;
  return { query, games, next };
}

function isoDate(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}

// One experience with its stats. Throws RobloxError for 404/403/503.
export async function loadGame(placeId, request = fetch) {
  if (!PLACE_ID.test(String(placeId))) throw new RobloxError(400, "That is not a Roblox place ID.");
  let universeId;
  try {
    universeId = String((await getJson(request, API.universe(placeId)))?.universeId ?? "");
  } catch (error) {
    if (error.upstreamStatus >= 400 && error.upstreamStatus < 500) throw new RobloxError(404, "We couldn't find that experience.");
    throw error;
  }
  if (!PLACE_ID.test(universeId)) throw new RobloxError(404, "We couldn't find that experience.");

  const artQuery = new URLSearchParams({
    universeIds: universeId,
    countPerUniverse: String(GAME_IMAGES),
    defaults: "true",
    size: "768x432",
    format: "Webp",
    isCircular: "false",
  });
  const iconQuery = new URLSearchParams({ universeIds: universeId, size: "256x256", format: "Webp", isCircular: "false" });
  const [details, votes, rating, art, icons] = await Promise.all([
    getJson(request, `${API.games}?universeIds=${universeId}`),
    getJson(request, `${API.votes}?universeIds=${universeId}`).catch(() => null),
    getJson(request, API.maturity, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ universeId }),
    }).catch(() => null),
    getJson(request, `${API.art}?${artQuery}`).catch(() => null),
    getJson(request, `${API.icons}?${iconQuery}`).catch(() => null),
  ]);

  const game = Array.isArray(details?.data) ? details.data.find((entry) => String(entry?.id) === universeId) : null;
  if (!game || !words(game.name, 150)) throw new RobloxError(404, "We couldn't find that experience.");

  const age = rating?.ageRecommendationDetails?.summary?.ageRecommendation;
  if (!age) throw new RobloxError(503, "We couldn't check this experience's age rating. Try again in a moment.");
  if (!kidSafe(age.minimumAge, age.contentMaturity)) {
    throw new RobloxError(403, "This experience is rated for older players, so DigitBox doesn't show it.");
  }

  const rootPlaceId = String(game.rootPlaceId ?? "");
  const vote = Array.isArray(votes?.data) ? votes.data.find((entry) => String(entry?.id) === universeId) : null;
  const up = count(vote?.upVotes);
  const down = count(vote?.downVotes);
  const images = [];
  for (const image of art?.data?.[0]?.thumbnails ?? []) {
    if (image?.state === "Completed" && ART_URL.test(image.imageUrl ?? "") && !images.includes(image.imageUrl)) images.push(image.imageUrl);
  }
  const icon = icons?.data?.[0];

  return {
    placeId: PLACE_ID.test(rootPlaceId) ? rootPlaceId : String(placeId),
    universeId,
    title: words(game.name, 150),
    description: words(game.description, 2000),
    creator: {
      name: words(game.creator?.name, 100),
      verified: game.creator?.hasVerifiedBadge === true,
    },
    genre: words(game.genre_l1, 60) || (game.genre && game.genre !== "All" ? words(game.genre, 60) : ""),
    subgenre: words(game.genre_l2, 60),
    maturity: words(age.displayName, 40) || "Minimal",
    playing: count(game.playing),
    visits: count(game.visits),
    favorites: count(game.favoritedCount),
    maxPlayers: count(game.maxPlayers),
    price: count(game.price),
    upVotes: up,
    downVotes: down,
    rating: likedPercent(up, down),
    created: isoDate(game.created),
    updated: isoDate(game.updated),
    icon: icon?.state === "Completed" && ART_URL.test(icon.imageUrl ?? "") ? icon.imageUrl : null,
    images,
  };
}
