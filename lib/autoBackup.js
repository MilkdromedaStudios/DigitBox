import {getCloudAccountId,getCloudAuthToken} from "./account";
import {cloudBackupRequest,readIsolatedBackup} from "./localBackups";
import {validBackupSlug} from "./saveVault.mjs";

function keyFor(id,slug){return "digitbox_auto_backup_v1:"+encodeURIComponent(id)+":"+encodeURIComponent(slug);}
export function getAutoBackup(slug,id=getCloudAccountId()){
 if(!id||!validBackupSlug(slug))return null;
 try{const value=JSON.parse(localStorage.getItem(keyFor(id,slug))||"null");return value?.revision&&value?.hash?value:null;}catch{return null;}
}
export function stopAutoBackup(slug,id=getCloudAccountId()){
 if(id&&validBackupSlug(slug))localStorage.removeItem(keyFor(id,slug));
}
export async function backupHash(data){
 const sorted = map => Object.keys(map).sort().map(key=>[key,map[key]]);
 const bytes = new TextEncoder().encode(JSON.stringify([sorted(data.local),sorted(data.cookies)]));
 const hash=await crypto.subtle.digest("SHA-256",bytes);
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function rememberAutoBackup(slug,data,revision,id=getCloudAccountId()){
 if(!id||!validBackupSlug(slug)||!revision)throw Error("Sign in and save a cloud backup first.");
 const token=getCloudAuthToken(), hash=await backupHash(data);
 if(id!==getCloudAccountId()||!token||token!==getCloudAuthToken())throw Error("Account changed.");
 localStorage.setItem(keyFor(id,slug),JSON.stringify({revision,hash,paused:false}));
}
export async function syncAutoBackup(slug,id,token){
 if(!id||!token||id!==getCloudAccountId()||token!==getCloudAuthToken())return "off";
 const state=getAutoBackup(slug,id);
 if(!state||state.paused)return state?.paused?"paused":"off";
 if(navigator.onLine===false)return "offline";
 let data,hash;
 try{data=readIsolatedBackup(slug);hash=await backupHash(data);}catch{return "local";}
 if(hash===state.hash)return "synced";
 if(id!==getCloudAccountId()||token!==getCloudAuthToken()||getAutoBackup(slug,id)?.revision!==state.revision)return "off";
 try{
  const result=await cloudBackupRequest(slug,"PUT",{data,revision:state.revision,automatic:true});
  if(id!==getCloudAccountId()||token!==getCloudAuthToken()||getAutoBackup(slug,id)?.revision!==state.revision)return "off";
  localStorage.setItem(keyFor(id,slug),JSON.stringify({revision:result.revision,hash,paused:false}));
  return "synced";
 }catch(error){
  if([401,403,409].includes(error?.status)&&id===getCloudAccountId()&&token===getCloudAuthToken()&&getAutoBackup(slug,id)?.revision===state.revision){
   localStorage.setItem(keyFor(id,slug),JSON.stringify({...state,paused:true}));
   return "paused";
  }
  return "offline";
 }
}
