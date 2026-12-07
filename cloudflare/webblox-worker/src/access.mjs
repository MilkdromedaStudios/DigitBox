// Validate Cloudflare Access JWT at the Worker, not merely an Origin header.
const decode = s => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
const json = s => JSON.parse(new TextDecoder().decode(decode(s)));
let cached = null;
export async function authorized(req,env){
  try{
    if(!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_TEAM||"")||!env.ACCESS_AUD||env.ACCESS_AUD==="REPLACE_ME")return false;
    const token=req.headers.get("Cf-Access-Jwt-Assertion");
    if(!token||token.length>12000)return false;
    const pieces=token.split(".");if(pieces.length!==3)return false;
    const [head,body,sig]=pieces;const h=json(head),p=json(body),now=Date.now()/1000;
    const issuer="https://"+env.ACCESS_TEAM;
    if(h.alg!=="RS256"||typeof h.kid!=="string"||p.iss!==issuer||!Array.isArray(p.aud)||!p.aud.includes(env.ACCESS_AUD)||!Number.isFinite(p.exp)||p.exp<=now||!Number.isFinite(p.iat)||p.iat>now+60||(p.nbf!==undefined&&(!Number.isFinite(p.nbf)||p.nbf>now))||typeof p.sub!=="string"||!p.sub)return false;
    if(!cached||cached.issuer!==issuer||cached.until<now||!cached.keys.some(k=>k.kid===h.kid)){
      const r=await fetch(issuer+"/cdn-cgi/access/certs",{redirect:"manual",signal:AbortSignal.timeout(5000)});
      if(!r.ok)return false;
      const data=await r.json();if(!Array.isArray(data.keys))return false;
      cached={issuer,keys:data.keys,until:now+300};
    }
    const jwk=cached.keys.find(k=>k.kid===h.kid&&k.kty==="RSA");if(!jwk)return false;
    const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decode(sig),new TextEncoder().encode(head+"."+body));
  }catch{return false}
}
