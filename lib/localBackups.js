import {sanitizeBackup,validBackupSlug} from "./saveVault.mjs";
import {accountApiRoot,getCloudAuthToken} from "./account";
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
 const url=URL.createObjectURL(new Blob([JSON.stringify({format:"digitbox-sandbox-v1",slug:row.slug,data:JSON.parse(raw)})],{type:"application/json"}));
 const a=document.createElement("a");a.href=url;a.download="digitbox-sandbox-"+row.slug.replace(/[^a-z0-9_-]/gi,"_")+".json";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function readIsolatedBackup(slug){
 if(!validBackupSlug(slug))throw Error("Invalid game");
 const data=sanitizeBackup(JSON.parse(localStorage.getItem(SANDBOX+slug)||"null"));
 if(!data)throw Error("This save is unavailable or exceeds the 64 KB cloud limit.");
 return data;
}
export function restoreIsolatedBackup(slug,data){
 const safe=sanitizeBackup(data,4*1024*1024);
 if(!validBackupSlug(slug)||!safe)throw Error("Invalid or oversized backup.");
 const raw=JSON.stringify({...safe,savedAt:Date.now()});
 if(raw.length>1000000)throw Error("Local backup exceeds the game storage limit.");
 let total=raw.length;for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key?.startsWith(SANDBOX)&&key!==SANDBOX+slug)total+=(localStorage.getItem(key)||"").length;}
 if(total>2000000)throw Error("Local vault is full. Existing backups have been preserved.");
 localStorage.setItem(SANDBOX+slug,raw);
}
export async function cloudBackupRequest(slug="",method="GET",body){
 const token=getCloudAuthToken();if(!token)throw Error("Sign in first.");
 const res=await fetch(accountApiRoot()+"/v1/game-backups"+(slug?"/"+encodeURIComponent(slug):""),{method,cache:"no-store",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
 const payload=await res.json().catch(()=>({}));if(token!==getCloudAuthToken())throw Error("Account changed; refresh the vault.");
 if(!res.ok)throw Object.assign(Error(payload.error||"Cloud vault unavailable."),{status:res.status});
 return payload;
}

export function deleteIsolatedBackup(slug){if(!validBackupSlug(slug))throw Error("Invalid game");localStorage.removeItem(SANDBOX+slug);}
