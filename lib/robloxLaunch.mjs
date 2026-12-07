// Public place IDs only. Never forward a URL, cookies, tokens, or private invite data.
export function parsePlace(value) {
  if (typeof value !== "string" || value.length > 512) return null;
  const text = value.trim();
  const id = /^[1-9]\d{0,15}$/.test(text) ? text : (() => {
    try {
      const u = new URL(text);
      if (u.protocol !== "https:" || !["www.roblox.com","roblox.com"].includes(u.hostname) || u.username || u.password || u.port) return null;
      return /^\/games\/([1-9]\d{0,15})(?:\/[^/]*)?\/?$/.exec(u.pathname)?.[1] || null;
    } catch { return null; }
  })();
  return id && Number.isSafeInteger(Number(id)) ? id : null;
}
export function gameUrl(id) {
  const valid = parsePlace(id);
  return valid ? "https://www.roblox.com/games/" + valid : null;
}
export async function getPublicGame(id, request = fetch) {
  const place = parsePlace(id);
  if (!place) throw new Error("Invalid public place ID");
  const get = async url => {
    const response = await request(url, {redirect:"manual", credentials:"omit", headers:{Accept:"application/json"}, signal:AbortSignal.timeout(6000)});
    if (!response.ok) throw new Error("Roblox API unavailable (" + response.status + ")");
    return response.json();
  };
  const serversPromise = get("https://games.roblox.com/v1/games/"+place+"/servers/Public?sortOrder=Asc&limit=10&excludeFullGames=false").then(data => Array.isArray(data.data) ? data.data.slice(0,10).map(s=>({playing:Number.isFinite(s.playing)?s.playing:null,maxPlayers:Number.isFinite(s.maxPlayers)?s.maxPlayers:null})) : null).catch(()=>null);
  let game = null;
  try {
    const universe = await get("https://apis.roblox.com/universes/v1/places/"+place+"/universe");
    const id = String(universe.universeId);
    if (!/^[1-9]\d{0,15}$/.test(id)) throw Error("No universe");
    const result = await get("https://games.roblox.com/v1/games?universeIds="+id);
    const g = result.data?.[0];
    if (g && typeof g.name === "string") game = {name:g.name.slice(0,150),creator:typeof g.creator?.name==="string"?g.creator.name.slice(0,100):null,playing:Number.isFinite(g.playing)?g.playing:null,visits:Number.isFinite(g.visits)?g.visits:null};
  } catch {}
  return {placeId:place,url:gameUrl(place),game,servers:await serversPromise};
}
