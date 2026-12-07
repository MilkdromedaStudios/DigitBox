// Links and saved-game details shared by digitbox.dev/roblox pages.

// DigitBox's own Roblox player (cloudflare/webblox-worker), served by the
// Pages site itself (cloudflare/pages-entry.js), so "Local" play stays on
// whichever address the visitor used: digitbox.dev or digitbox.pages.dev.
export const PLAYER_PATH = "/blox/";

const PLACE_ID = /^[1-9]\d{0,19}$/;
// A Roblox game picture: its path on tr.rbxcdn.com, and the full URL.
export const ART_PATH = /^[A-Za-z0-9-]+\/(?:768\/432|256\/256)\/Image\/Webp\/[A-Za-z0-9-]+$/;
const ART_HOST = "https://tr.rbxcdn.com/";
const ART_URL = { test: (url) => typeof url === "string" && url.startsWith(ART_HOST) && ART_PATH.test(url.slice(ART_HOST.length)) };
const SAVED_GAMES_KEY = "digitbox_roblox_games_v1";

// Roblox's own web player, with the WebGPU renderer.
export const playOnRobloxUrl = (placeId) => `https://play.roblox.com/games/start?placeId=${placeId}&renderer=webgpu`;
export const playLocalUrl = (placeId) => `${PLAYER_PATH}?placeId=${placeId}`;
export const gamePageUrl = (placeId) => `/roblox/game/${placeId}`;
export const robloxKey = (placeId) => `roblox:${placeId}`;

// Pictures load through /api/roblox/image on DigitBox's own address, so they
// show up even where Roblox's image server is blocked. Anything that isn't a
// Roblox game picture gives null (no picture).
export const artSrc = (url) => (ART_URL.test(url) ? `/api/roblox/image/${url.slice(ART_HOST.length)}` : null);

// A place ID, or a public roblox.com game link, typed by a visitor.
export function readPlaceId(input) {
  const value = String(input || "").trim();
  if (PLACE_ID.test(value)) return value;
  try {
    const hasBareHost = /^(?:www\.)?roblox\.com\//i.test(value);
    const url = new URL(hasBareHost ? `https://${value}` : value);
    if (
      url.protocol !== "https:" || url.port || url.username || url.password ||
      (url.hostname !== "www.roblox.com" && url.hostname !== "roblox.com")
    ) return null;
    const match = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?games\/([1-9]\d{0,19})(?:\/[^/]*)?\/?$/i);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

// Saved hearts store only keys, so the card details of games saved from
// search or a game page are kept here to show them under Saved.
export function readSavedGames() {
  try {
    const list = JSON.parse(window.localStorage.getItem(SAVED_GAMES_KEY) || "[]");
    return Array.isArray(list) ? list.filter((game) => PLACE_ID.test(game?.placeId) && typeof game.title === "string") : [];
  } catch {
    return [];
  }
}

export function rememberSavedGame(game) {
  if (!PLACE_ID.test(String(game?.placeId))) return;
  const entry = {
    placeId: String(game.placeId),
    universeId: PLACE_ID.test(String(game.universeId)) ? String(game.universeId) : "",
    title: String(game.title).slice(0, 150),
    genre: typeof game.genre === "string" ? game.genre.slice(0, 60) : "",
    thumbnail: ART_URL.test(game.thumbnail || "") ? game.thumbnail : null,
  };
  try {
    const list = [entry, ...readSavedGames().filter((saved) => saved.placeId !== entry.placeId)].slice(0, 200);
    window.localStorage.setItem(SAVED_GAMES_KEY, JSON.stringify(list));
  } catch {}
}
