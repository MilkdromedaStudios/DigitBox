import { getContentBucket } from "../../../lib/r2";
import { labHtml } from "../../../lib/webbloxLab";
export const config = { runtime: "edge" };
const engineKey = "webblox/engine/WebClient.wasm";
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store"
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json" } });
export default async function handler(req) {
  if (req.method !== "GET") return json({error:"Method not allowed"},405);
  const action = new URL(req.url).searchParams.get("action") || "page";
  if (action === "page") return new Response(labHtml, {headers: {...headers, "Content-Type":"text/html; charset=utf-8", "Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
  if (action === "fixture") {
    // Original tiny WASM module: exported add(i32,i32) -> i32.
    const bytes = Uint8Array.from([0,97,115,109,1,0,0,0,1,7,1,96,2,127,127,1,127,3,2,1,0,7,7,1,3,97,100,100,0,0,10,9,1,7,0,32,0,32,1,106,11]);
    return new Response(bytes,{headers:{...headers,"Content-Type":"application/wasm"}});
  }
  if (action === "status") {
    const bucket = getContentBucket();
    let engine = null, storageError = false;
    if (bucket) {
      try { const obj = await bucket.head(engineKey); if (obj) engine = {size:obj.size}; }
      catch { storageError = true; }
    }
    let upstream = {ok:false};
    try {
      const response = await fetch("https://clientsettings.roblox.com/v2/client-version/WebClientApp", {redirect:"manual", signal:AbortSignal.timeout(5000)});
      if (response.ok) {
        const data = await response.json();
        upstream = {ok:true, version:typeof data.clientVersionUpload === "string" ? data.clientVersionUpload.slice(0,100) : null};
      } else upstream = {ok:false,status:response.status};
    } catch { upstream = {ok:false}; }
    return json({r2:!!bucket, storageError, engine, upstream});
  }
  if (action === "engine") {
    const bucket = getContentBucket();
    if (!bucket) return json({error:"R2 is not bound"},503);
    // Explicit opt-in: do not redistribute Roblox's engine by default.
    if (process.env.WEBBLOX_ENGINE_TEST !== "true") return json({error:"Engine testing is disabled"},403);
    const obj = await bucket.get(engineKey);
    if (!obj) return json({error:"Engine object missing"},404);
    return new Response(obj.body,{headers:{...headers,"Content-Type":"application/wasm"}});
  }
  return json({error:"Unknown action"},404);
}
