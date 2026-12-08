import { SAVE_NS, IDB_NAME, IDB_STORE, loadPersisted, downloadSnapshot } from "./gameSaves";
const SANDBOX="digitbox_hubsave_v1:";
export async function listLocalBackups(){
 const map=new Map();
 function add(kind,slug,savedAt){if(!slug)return;const key=kind+":"+slug;const prev=map.get(key);if(!prev||prev.savedAt<(Number(savedAt)||0))map.set(key,{kind,slug,savedAt:Number(savedAt)||0});}
 try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i)||"";const prefix=key.startsWith(SANDBOX)?SANDBOX:key.startsWith(SAVE_NS+":")?SAVE_NS+":":null;if(!prefix)continue;try{const data=JSON.parse(localStorage.getItem(key));if(data)add(prefix===SANDBOX?"sandbox":"legacy",key.slice(prefix.length),data.savedAt)}catch{}}}catch{}
 try{for(const cookie of document.cookie.split("; ")){if(!cookie.startsWith("dbx_gs_"))continue;const at=cookie.indexOf("=");const slug=cookie.slice(7,at);try{add("legacy",slug,JSON.parse(decodeURIComponent(cookie.slice(at+1))).savedAt)}catch{}}}catch{}
 try{await new Promise(resolve=>{const req=indexedDB.open(IDB_NAME,1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(IDB_STORE))req.result.createObjectStore(IDB_STORE,{keyPath:"slug"})};req.onerror=resolve;req.onblocked=resolve;req.onsuccess=()=>{const db=req.result;try{const tx=db.transaction(IDB_STORE,"readonly");const cursor=tx.objectStore(IDB_STORE).openCursor();cursor.onsuccess=()=>{const c=cursor.result;if(c){add("legacy",c.value.slug,c.value.savedAt);c.continue()}};tx.oncomplete=tx.onerror=tx.onabort=()=>{db.close();resolve()}}catch{db.close();resolve()}}})}catch{}
 return [...map.values()].sort((a,b)=>b.savedAt-a.savedAt);
}
export async function exportLocalBackup(row){
 if(row.kind==="legacy"){const snapshot=await loadPersisted(row.slug);if(!snapshot)throw Error("missing backup");downloadSnapshot(snapshot,row.slug);return;}
 const raw=localStorage.getItem(SANDBOX+row.slug);if(!raw)throw Error("missing backup");
 const url=URL.createObjectURL(new Blob([JSON.stringify({format:"digitbox-sandbox-v1",slug:row.slug,data:JSON.parse(raw)},null,2)],{type:"application/json"}));
 const a=document.createElement("a");a.href=url;a.download="digitbox-sandbox-"+row.slug.replace(/[^a-z0-9_-]/gi,"_")+".json";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
