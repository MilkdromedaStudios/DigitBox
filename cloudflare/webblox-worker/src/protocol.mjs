// Wisp v1 TCP subset, independent implementation from the public protocol spec.
// No UDP, IP addresses, arbitrary destinations, or ports other than 443.
export const WINDOW = 8;
export const MAX_FRAME = 65536;
export const MAX_STREAMS = 4;
export const ALLOWED_HOSTS = new Set([
  "www.roblox.com","auth.roblox.com","apis.roblox.com","games.roblox.com",
  "users.roblox.com","accountinformation.roblox.com","presence.roblox.com",
  "gamejoin.roblox.com","clientsettings.roblox.com","clientsettingscdn.roblox.com",
  "assetdelivery.roblox.com","thumbnails.roblox.com","economy.roblox.com",
  "locale.roblox.com","chat.roblox.com","friends.roblox.com",
  "setup.rbxcdn.com","www.rbxcdn.com"
]);
export function allowedHost(host, port, type) {
  return type === 1 && port === 443 && ALLOWED_HOSTS.has(host);
}
export function parseFrame(input) {
  if (!(input instanceof ArrayBuffer) || input.byteLength < 5 || input.byteLength > MAX_FRAME) return null;
  const b = new Uint8Array(input), v = new DataView(input);
  return {type:b[0],id:v.getUint32(1,true),payload:b.subarray(5)};
}
export function parseConnect(payload) {
  if(payload.length<4 || payload.length>256) return null;
  let hostname;
  try{hostname=new TextDecoder("utf-8",{fatal:true}).decode(payload.subarray(3)).toLowerCase()}catch{return null}
  const port=payload[1]+payload[2]*256, type=payload[0];
  if(!/^[a-z0-9.-]+$/.test(hostname)||!allowedHost(hostname,port,type))return null;
  return {hostname,port};
}
export function frame(type,id,payload) {
  const out=new Uint8Array(5+payload.length);out[0]=type;new DataView(out.buffer).setUint32(1,id,true);out.set(payload,5);return out;
}
export function credit(id,count=WINDOW){const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,count,true);return frame(3,id,b)}
export function closeFrame(id,reason){return frame(4,id,Uint8Array.of(reason))}
export function assetPath(pathname) {
  if(!pathname.startsWith("/blox/"))return null;
  let p;try{p=decodeURIComponent(pathname.slice(6))||"index.html"}catch{return null}
  if(["index.html","host.js","host.css","sw.js","epoxy.mjs"].includes(p))return p;
  if(!p.startsWith("engine/")||p.length>500)return null;
  if(!/^[A-Za-z0-9_@ .()+-]+(?:\/[A-Za-z0-9_@ .()+-]+)*$/.test(p)||p.split("/").some(x=>x==="."||x===".."))return null;
  return p;
}
