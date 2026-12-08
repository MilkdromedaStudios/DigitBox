/* Only immutable public build assets and the offline page are cached.
   Never cache personalized HTML, API responses, game binaries or removed content. */
const CACHE="digitbox-shell-v1";
const STATIC=["/offline.html","/favicon.svg","/manifest.webmanifest"];
self.addEventListener("install",event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(STATIC))));
self.addEventListener("activate",event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith("digitbox-shell-")&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=="GET"||url.origin!==self.location.origin||req.headers.has("authorization"))return;
 if(req.mode==="navigate"){event.respondWith(fetch(req).catch(()=>caches.open(CACHE).then(c=>c.match("/offline.html"))));return;}
 if(!url.pathname.startsWith("/_next/static/")&&!STATIC.includes(url.pathname))return;
 event.respondWith((async()=>{const cache=await caches.open(CACHE);const hit=await cache.match(req);if(hit)return hit;const res=await fetch(req);if(res.ok&&res.type==="basic"&&!/no-store|private/i.test(res.headers.get("cache-control")||"")){try{await cache.put(req,res.clone());const keys=await cache.keys();for(const key of keys.filter(k=>!STATIC.includes(new URL(k.url).pathname)).slice(0,Math.max(0,keys.length-100)))await cache.delete(key)}catch{}}return res})());
});
