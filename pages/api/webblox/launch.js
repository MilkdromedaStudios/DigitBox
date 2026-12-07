import { parsePlace, getPublicGame } from "../../../lib/robloxLaunch.mjs";
import { launcherHtml } from "../../../lib/webbloxLaunchPage";
export const config = { runtime: "edge" };
const secure = {"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'","Cache-Control":"no-store"};
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{...secure,"Content-Type":"application/json; charset=utf-8"}})}
export default async function handler(req){
  if(req.method!=="GET") return json({error:"Method not allowed"},405);
  const url=new URL(req.url);
  if(!url.searchParams.has("place")) return new Response(launcherHtml,{headers:{...secure,"Content-Type":"text/html; charset=utf-8"}});
  const id=parsePlace(url.searchParams.get("place"));
  if(!id) return json({error:"Enter a public Roblox game URL or place ID."},400);
  try{
    const data=await getPublicGame(id);
    // Only the operator-approved, separate DigitBox origin may host the player.
    data.playerUrl = process.env.WEBBLOX_PLAYER_ORIGIN === 'https://roblox.digitbox.dev' ? 'https://roblox.digitbox.dev/blox/?placeId='+id : null;
    return new Response(JSON.stringify(data),{headers:{...secure,"Content-Type":"application/json; charset=utf-8","Cache-Control":"public, max-age=30, s-maxage=60"}});
  }catch{return json({error:"Game information unavailable."},502)}
}
