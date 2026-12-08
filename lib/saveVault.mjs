export const MAX_BACKUP_BYTES = 64 * 1024;
export const MAX_BACKUPS = 20;
export function validBackupSlug(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 100 && !/[\u0000-\u001f\u007f/\\]/.test(value) && value !== "." && value !== "..";
}
function stringMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value).every(([key,item]) => !["__proto__","constructor","prototype"].includes(key) && typeof item === "string");
}
export function sanitizeBackup(value, maxBytes=MAX_BACKUP_BYTES) {
  if (!value || !stringMap(value.local) || !stringMap(value.cookies)) return null;
  const data = {local:value.local,cookies:value.cookies};
  if (new TextEncoder().encode(JSON.stringify(data)).length > maxBytes) return null;
  return data;
}
export async function readBoundedJson(request) {
  if (!request.body || Number(request.headers.get("content-length") || 0) > MAX_BACKUP_BYTES + 1024) return null;
  const reader=request.body.getReader(), decoder=new TextDecoder("utf-8",{fatal:true});
  let size=0,text="";
  try {
    while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BACKUP_BYTES+1024){await reader.cancel();return null;}text+=decoder.decode(value,{stream:true});}
    return JSON.parse(text+decoder.decode());
  } catch {return null;}
  finally {reader.releaseLock();}
}
