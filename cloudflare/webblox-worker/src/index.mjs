import {connect} from "cloudflare:sockets";
import {authorized} from "./access.mjs";
import {assetPath,parseFrame,parseConnect,frame,credit,closeFrame,WINDOW,MAX_STREAMS,MAX_FRAME} from "./protocol.mjs";
const MIME={html:"text/html; charset=utf-8",txt:"text/plain; charset=utf-8",js:"text/javascript; charset=utf-8",mjs:"text/javascript; charset=utf-8",css:"text/css; charset=utf-8",wasm:"application/wasm",json:"application/json",png:"image/png",jpg:"image/jpeg",otf:"font/otf",ttf:"font/ttf"};
const security={"Cross-Origin-Opener-Policy":"same-origin","Cross-Origin-Embedder-Policy":"require-corp","Cross-Origin-Resource-Policy":"same-origin","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Cache-Control":"private, no-store"};
const response=(body,status=200,type="text/plain; charset=utf-8")=>new Response(body,{status,headers:{...security,"Content-Type":type}});
const json=(data,status=200)=>response(JSON.stringify(data),status,"application/json");
const RELEASE_RE=/^[a-zA-Z0-9_-]{1,64}$/;
// Roblox no longer publishes WebClient.metadata.json, and engine files missing
// from R2 are streamed from Roblox's CDN (see engineFromCdn), so only the host
// page and the two files written at staging time are required.
const required=["index.html","host.js","host.css","sw.js","epoxy.mjs","engine/PinnedFlags.json","engine/version.json"];
// Per-WebSocket bounds. One WebSocket carries a player's whole session, so these
// must outlast a game; they exist to stop runaway use, not normal play.
const SESSION_MS=4*60*60*1000,MAX_BYTES=4*1024*1024*1024,MAX_MESSAGES=5000000;
const CDN_PREFIX="https://setup.rbxcdn.com/webclient/";
let sourceCache=null;
// Same fallback as upstream server/blox.ts: an engine file that is not staged
// comes from the Roblox CDN folder recorded in the release's version.json.
async function engineFromCdn(req,env,path){
  if(!sourceCache||sourceCache.release!==env.RELEASE){
    const v=await env.WEBBLOX_ASSETS.get(env.RELEASE+"/engine/version.json");
    let source=null;try{source=v?JSON.parse(await v.text()).source:null}catch{}
    if(typeof source!=="string"||!source.startsWith(CDN_PREFIX)||!/^[A-Za-z0-9._/:-]+$/.test(source))return null;
    sourceCache={release:env.RELEASE,source};
  }
  let upstream;
  try{upstream=await fetch(sourceCache.source+"/"+encodeURI(path.slice("engine/".length)),{method:req.method,redirect:"manual",cf:{cacheEverything:true,cacheTtl:604800}})}catch{return null}
  return upstream.ok?upstream:null;
}
function relay(ws,ctx){
  ws.accept();ws.binaryType="arraybuffer";
  const streams=new Map();let ended=false,total=0,count=0;
  const send=b=>{if(!ended&&ws.readyState===1)ws.send(b)};
  const stop=(id,reason,notify=true)=>{const s=streams.get(id);if(!s)return;streams.delete(id);clearTimeout(s.timer);s.socket.close().catch(()=>{});if(notify)send(closeFrame(id,reason))};
  const finish=()=>{if(ended)return;ended=true;clearTimeout(lifetime);for(const id of [...streams.keys()])stop(id,2,false);try{ws.close(1000,"Session ended")}catch{}};
  const lifetime=setTimeout(finish,SESSION_MS);
  const touch=(id,s)=>{clearTimeout(s.timer);s.timer=setTimeout(()=>stop(id,0x47),30000)};
  send(credit(0));
  ws.addEventListener("message",e=>{
    const f=parseFrame(e.data);if(!f||!f.id){finish();return}
    if(++count>MAX_MESSAGES){finish();return}
    if(f.type===1){
      if(streams.has(f.id)){finish();return}
      const dest=parseConnect(f.payload);
      if(!dest||streams.size>=MAX_STREAMS){send(closeFrame(f.id,dest?0x49:0x48));return}
      let socket;try{socket=connect(dest,{secureTransport:"off",allowHalfOpen:false})}catch{send(closeFrame(f.id,0x42));return}
      const s={socket,writer:socket.writable.getWriter(),pending:0,chain:Promise.resolve(),timer:null};streams.set(f.id,s);touch(f.id,s);
      const pump=async()=>{let reader;try{await socket.opened;reader=socket.readable.getReader();while(streams.get(f.id)===s){const {done,value}=await reader.read();if(done)break;touch(f.id,s);total+=value.length;if(total>MAX_BYTES){finish();break}for(let i=0;i<value.length;i+=MAX_FRAME-5)send(frame(2,f.id,value.subarray(i,i+MAX_FRAME-5)))}stop(f.id,2)}catch{stop(f.id,0x42)}finally{try{reader?.releaseLock()}catch{}}};
      ctx.waitUntil(pump());socket.closed.catch(()=>{stop(f.id,3)});return;
    }
    const s=streams.get(f.id);if(!s)return;
    if(f.type===4){stop(f.id,2,false);return}
    if(f.type!==2||s.pending>=WINDOW){stop(f.id,0x49);return}
    total+=f.payload.length;if(total>MAX_BYTES){finish();return}
    s.pending++;touch(f.id,s);
    s.chain=s.chain.then(async()=>{if(streams.get(f.id)!==s)return;await s.writer.write(f.payload);s.pending--;if(s.pending===0)send(credit(f.id))}).catch(()=>stop(f.id,3));
    ctx.waitUntil(s.chain);
  });
  ws.addEventListener("close",finish);ws.addEventListener("error",finish);
}
export default {async fetch(req,env,ctx){
  const url=new URL(req.url);
  if(url.hostname!==env.PLAYER_HOST||url.protocol!=="https:")return response("Not found",404);
  if(!await authorized(req,env))return response("Private preview: Cloudflare Access authorization required.",403);
  if(req.method!=="GET"&&req.method!=="HEAD")return response("Method not allowed",405);
  if(!RELEASE_RE.test(env.RELEASE||"")||!env.WEBBLOX_ASSETS)return response("Preview configuration incomplete",503);
  if(url.pathname==="/health"){
    const missing=[];
    // Workers permit only a limited number of concurrent outbound connections.
    for(const path of required)if(!await env.WEBBLOX_ASSETS.head(env.RELEASE+"/"+path))missing.push(path);
    return json({release:env.RELEASE,missing,relayEnabled:env.ENABLE_RELAY==="true",mode:"private alpha",gameplayVerified:false});
  }
  if(url.pathname==="/probe"){
    // Fixed, credential-free TCP reachability check only. No URL parameter.
    const results={};
    for(const hostname of ["games.roblox.com","gamejoin.roblox.com","auth.roblox.com","apis.roblox.com"]){
      let sock,timer;try{sock=connect({hostname,port:443},{secureTransport:"on"});await Promise.race([sock.opened,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),3000)})]);results[hostname]=true}catch{results[hostname]=false}finally{clearTimeout(timer);if(sock)ctx.waitUntil(sock.close().catch(()=>{}))}
    }
    return json({tlsReachable:results,warning:"TCP/TLS reachability only, not a successful Roblox join."});
  }
  if(url.pathname==="/wisp/"){
    if(env.ENABLE_RELAY!=="true")return response("Relay disabled",503);
    if(req.method!=="GET"||req.headers.get("Upgrade")?.toLowerCase()!=="websocket"||req.headers.get("Origin")!=="https://"+env.PLAYER_HOST)return response("WebSocket required from player origin",403);
    const pair=new WebSocketPair();relay(pair[1],ctx);return new Response(null,{status:101,webSocket:pair[0]});
  }
  if(url.pathname==="/"||url.pathname==="/blox")return new Response(null,{status:302,headers:{...security,Location:"/blox/"}});
  if(url.pathname==="/blox/"&&url.searchParams.has("wisp"))return response("External relays are not supported.",400);
  const path=assetPath(url.pathname);if(!path)return response("Not found",404);
  const key=env.RELEASE+"/"+path;
  const obj=req.method==="HEAD"?await env.WEBBLOX_ASSETS.head(key):await env.WEBBLOX_ASSETS.get(key);
  const ext=path.split(".").pop().toLowerCase();
  if(!obj){
    const cdn=path.startsWith("engine/")?await engineFromCdn(req,env,path):null;
    if(!cdn)return response("Player asset not staged. Check /health.",404);
    return new Response(req.method==="HEAD"?null:cdn.body,{headers:{...security,"Content-Type":MIME[ext]||"application/octet-stream"}});
  }
  const headers={...security,"Content-Type":MIME[ext]||"application/octet-stream","Content-Length":String(obj.size)};
  // Restrict the host page to the isolated worker origin and Roblox's own services.
  if(path==="index.html")headers["Content-Security-Policy"]="default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self' wss://"+env.PLAYER_HOST+" https://*.roblox.com https://*.rbxcdn.com https://*.robloxlabs.com; img-src 'self' data: blob: https://*.rbxcdn.com; media-src 'self' blob: https://*.rbxcdn.com; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
  return new Response(req.method==="HEAD"?null:obj.body,{headers});
}};
