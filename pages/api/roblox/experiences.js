import { ROBLOX_EXPERIENCES } from "../../../data/roblox-experiences";
import { cachedJson } from "../../../lib/edgeCache";

export const config = { runtime: "edge" };

const LIMIT = 24;
const MAX_QUERY_LENGTH = 80;
const MAX_ID_LENGTH = 16;
const FRESH_MS = 60_000;
const SEARCH = "https://apis.roblox.com/search-api/omni-search";
const GAMES = "https://games.roblox.com/v1/games";
const THUMBNAILS = "https://thumbnails.roblox.com/v1/games/multiget/thumbnails";
const ARTWORK_URL = /^https:\/\/tr\.rbxcdn\.com\/[A-Za-z0-9-]+\/768\/432\/Image\/Webp\/[A-Za-z0-9-]+$/;

async function publicRows(url, params, property = "data") {
  const response = await fetch(`${url}?${new URLSearchParams(params)}`, {
    credentials: "omit",
    redirect: "manual",
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error("Roblox returned an error");
  const rows = (await response.json())?.[property];
  if (!Array.isArray(rows)) throw new Error("Invalid Roblox response");
  return rows;
}

function isId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function parseIds(input) {
  if (input.length > LIMIT * (MAX_ID_LENGTH + 1)) return null;
  const parts = input.split(",");
  if (parts.length > LIMIT || parts.some((part) => !/^[1-9]\d{0,15}$/.test(part))) return null;
  const ids = parts.map(Number);
  return ids.every(isId) ? [...new Set(ids)] : null;
}

function text(value, length) {
  return typeof value === "string" ? value.trim().slice(0, length) : "";
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function approval(up, down) {
  const upVotes = count(up);
  const downVotes = count(down);
  if (upVotes === null || downVotes === null) return null;
  const votes = upVotes + downVotes;
  return votes > 0 ? Math.round(100 * (upVotes / votes)) : null;
}

async function searchExperiences(query) {
  const groups = await publicRows(SEARCH, { searchQuery: query, sessionId: crypto.randomUUID(), pageType: "Game" }, "searchResults");
  const results = new Map();
  for (const group of groups) {
    if (group?.contentGroupType !== "Game" || !Array.isArray(group.contents)) continue;
    for (const item of group.contents) {
      if (item?.contentType !== "Game" || item.isSponsored || item.contentMaturity === "restricted" || item.minimumAge >= 18) continue;
      const { universeId, rootPlaceId, name } = item;
      if (!isId(universeId) || !isId(rootPlaceId) || !text(name, 160) || results.has(universeId)) continue;
      results.set(universeId, {
        universeId,
        placeId: rootPlaceId,
        title: name,
        creator: item.creatorName,
        playing: item.playerCount,
        approval: approval(item.totalUpVotes, item.totalDownVotes),
      });
      if (results.size === LIMIT) return [...results.values()];
    }
  }
  return [...results.values()];
}

function byId(rows, key) {
  return new Map(rows.filter((row) => isId(row?.[key])).map((row) => [row[key], row]));
}

function experienceResult(base, details, vote, thumbnailRow) {
  if (details?.isContentRestricted === true) return null;
  const placeId = isId(details?.rootPlaceId) ? details.rootPlaceId : base.placeId;
  const title = text(base.title, 160) || text(details?.name, 160);
  if (!isId(placeId) || !title) return null;

  const image = thumbnailRow?.thumbnails?.[0];
  const thumbnail = image?.state === "Completed" && typeof image.imageUrl === "string" && ARTWORK_URL.test(image.imageUrl)
    ? image.imageUrl
    : null;

  return {
    placeId,
    universeId: base.universeId,
    title,
    creator: text(base.creator, 120) || text(details?.creator?.name, 120) || "Unknown creator",
    genre: text(base.genre, 60) || text(details?.genre_l1, 60) || text(details?.genre, 60) || null,
    thumbnail,
    playing: count(details?.playing) ?? count(base.playing),
    visits: count(details?.visits),
    favorites: count(details?.favoritedCount),
    approval: base.approval ?? approval(vote?.upVotes, vote?.downVotes),
  };
}

async function hydrateExperiences(entries, mode) {
  if (!entries.length) return [];
  const params = { universeIds: entries.map(({ universeId }) => universeId).join(",") };
  const detailsRequest = publicRows(GAMES, params);
  const [details, votes, thumbnails] = await Promise.all([
    mode === "ids" ? detailsRequest : detailsRequest.catch(() => []),
    mode === "search" ? [] : publicRows(`${GAMES}/votes`, params).catch(() => []),
    publicRows(THUMBNAILS, { ...params, countPerUniverse: "1", defaults: "true", size: "768x432", format: "Webp", isCircular: "false" })
      .catch(() => []),
  ]);
  const detailMap = byId(details, "id");
  const voteMap = byId(votes, "id");
  const thumbnailMap = byId(thumbnails, "universeId");
  return entries.map((entry) => experienceResult(
    entry, detailMap.get(entry.universeId), voteMap.get(entry.universeId), thumbnailMap.get(entry.universeId),
  )).filter(Boolean);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": status === 200 ? "public, max-age=30, s-maxage=60" : "no-store",
    },
  });
}

export default async function handler(request) {
  if (request.method !== "GET") {
    return new Response(null, { status: 405, headers: { Allow: "GET", "Cache-Control": "no-store" } });
  }
  const params = new URL(request.url).searchParams;
  const raw = params.get("q") || "";
  const idsParam = params.get("ids");
  if (raw.length > MAX_QUERY_LENGTH * 3) return json({ error: "Search query is too long" }, 400);
  const query = raw.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (query.length > MAX_QUERY_LENGTH || /\p{Cc}/u.test(query)) return json({ error: "Invalid search query" }, 400);
  const ids = idsParam === null ? null : parseIds(idsParam);
  if (idsParam !== null && (!ids || query)) return json({ error: "Invalid universe IDs request" }, 400);

  const mode = query ? "search" : ids ? "ids" : "curated";
  const requestedEntries = ids ? ids.map((universeId) => ({ universeId })) : ROBLOX_EXPERIENCES;
  const selection = query.toLowerCase() || requestedEntries.map(({ universeId }) => universeId).join(",");
  try {
    const experiences = await cachedJson(`roblox-experiences-v1-${mode}-${selection}`, FRESH_MS, async () => {
      const entries = query ? await searchExperiences(query) : requestedEntries;
      return hydrateExperiences(entries, mode);
    });
    return json({ experiences });
  } catch {
    return json({ error: "Roblox experiences are temporarily unavailable" }, 503);
  }
}
