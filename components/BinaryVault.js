import {useEffect,useState} from "react";
import Icon from "./Icon";
import {listFiles,saveFile,exportFile,importFile,removeFile,downloadOriginal} from "../lib/binaryVault";

const formatSize=bytes=>bytes<1024?bytes+" B":bytes<1024*1024?(bytes/1024).toFixed(1)+" KiB":(bytes/1024/1024).toFixed(1)+" MiB";

export default function BinaryVault(){
 const [rows,setRows]=useState([]),[name,setName]=useState(""),[value,setValue]=useState(""),[status,setStatus]=useState({text:"",error:false}),[busy,setBusy]=useState(false);
 const refresh=async()=>setRows(await listFiles());
 useEffect(()=>{refresh().catch(e=>setStatus({text:e.message,error:true}))},[]);
 async function run(fn){setBusy(true);try{await fn();await refresh();setStatus({text:"Saved locally on this device.",error:false})}catch(e){setStatus({text:e.message,error:true})}finally{setBusy(false)}}
 function storeString(event){event.preventDefault();if(busy||!name.trim()||!value.trim())return;run(async()=>{await saveFile(name+".txt",new Blob([value]),"text");setValue("")})}
 return <section className="hub-shelf dbx-vault-panel" aria-labelledby="dbx-worlds-title">
  <div className="hub-shelf-head"><h2 id="dbx-worlds-title"><Icon name="globe"/> Worlds &amp; external game saves</h2><span className="dbx-vault-count">{rows.length} {rows.length===1?"file":"files"}</span></div>
  <p className="dbx-vault-lead">Export a world or save from its game, then add the file here. For external games, paste their in-game export string. To restore, download the original and use the game&apos;s import feature.</p>
  <div className="dbx-vault-grid">
   <div className="dbx-vault-card">
    <h3><Icon name="upload" size={18}/> Add a file</h3>
    <label className={"dbx-dropzone"+(busy?" is-disabled":"")}>
     <input className="dbx-file-input" type="file" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)run(()=>f.name.endsWith(".dbsave")?importFile(f):saveFile(f.name,f))}}/>
     <span className="dbx-dropzone-icon"><Icon name="plus" size={22}/></span>
     <strong>Choose a world or .dbsave</strong>
     <small>Files stay on this device · Max 32 MiB per file</small>
    </label>
   </div>
   <form className="dbx-vault-card dbx-vault-form" onSubmit={storeString}>
    <h3><Icon name="copy" size={18}/> Store an export string</h3>
    <label className="dbx-field"><span>Game name</span><input placeholder="e.g. Cookie Clicker" value={name} onChange={e=>setName(e.target.value)}/></label>
    <label className="dbx-field"><span>Export string</span><textarea rows={4} spellCheck={false} placeholder="Paste the game's export string" value={value} onChange={e=>setValue(e.target.value)}/></label>
    <button type="submit" className="hub-pill-btn is-primary" disabled={busy||!name.trim()||!value.trim()}><Icon name="check" size={16}/> Store export string</button>
   </form>
  </div>
  <p role="status" className={"dbx-status"+(status.error?" is-error":"")}>{status.text}</p>
  {rows.length>0&&<div className="dbx-save-list">{rows.map(row=><article className="dbx-save-row" key={row.id}>
   <span className="dbx-save-icon"><Icon name={row.kind==="text"?"copy":"file"} size={20}/></span>
   <div><h3>{row.name}</h3><small>{row.kind==="text"?"Export string":"File"} · {formatSize(row.blob.size)}{row.updatedAt?" · "+new Date(row.updatedAt).toLocaleString():""}</small></div>
   <div className="dbx-save-actions">
    <button className="hub-pill-btn" onClick={()=>exportFile(row)}><Icon name="download" size={16}/> .dbsave</button>
    <button className="hub-pill-btn" onClick={()=>downloadOriginal(row)}>Original file</button>
    <button className="hub-pill-btn is-danger" disabled={busy} onClick={()=>{if(confirm("Delete this local file?"))run(()=>removeFile(row.id))}}><Icon name="trash" size={16}/> Delete</button>
   </div>
  </article>)}</div>}
 </section>
}
