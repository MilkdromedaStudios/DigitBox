import Link from "next/link";
import {useEffect,useState} from "react";
import Icon from "./Icon";
import {clearGameCache,clearRobloxCache,gameCacheSupported,listCachedGames,removeCachedGame,robloxCacheBytes} from "../lib/gameCache";

const formatSize=bytes=>bytes<1024*1024?(bytes/1024).toFixed(0)+" KiB":(bytes/1024/1024).toFixed(1)+" MiB";

// Archive games kept on this device by lib/gameCache.js, so they open without
// downloading again. Game progress lives elsewhere: clearing this never
// touches saves.
export default function GameCachePanel(){
 const [rows,setRows]=useState([]),[roblox,setRoblox]=useState(0),[supported,setSupported]=useState(true),[busy,setBusy]=useState(false);
 const refresh=()=>{setSupported(gameCacheSupported());setRows(listCachedGames());robloxCacheBytes().then(setRoblox)};
 useEffect(()=>{refresh();window.addEventListener("focus",refresh);return()=>window.removeEventListener("focus",refresh)},[]);
 async function run(fn){setBusy(true);try{await fn()}finally{refresh();setBusy(false)}}
 const total=rows.reduce((sum,row)=>sum+row.size,0),empty=!rows.length&&!roblox;
 return <section className="hub-shelf dbx-vault-panel" aria-labelledby="dbx-game-cache-title">
  <div className="hub-shelf-head"><h2 id="dbx-game-cache-title"><Icon name="download"/> Games saved on this device</h2>{rows.length>0?<button className="hub-pill-btn is-danger" disabled={busy} onClick={()=>{if(confirm("Remove all saved imported games from this device? Your game progress is not affected."))run(clearGameCache)}}>Clear all · {formatSize(total)}</button>:<span className="dbx-vault-count">0 games</span>}</div>
  <p className="dbx-vault-lead">Imported games are kept here after their first play, so they open instantly and don&apos;t download from their host again. Roblox games played in DigitBox keep their maps, models, textures and sounds here too (up to 1 GiB), so returning to a game loads much less. Old copies are removed automatically when space runs low. Removing them never deletes your progress.</p>
  {!supported?<p className="dbx-empty">This browser can&apos;t keep games offline, so they download each time.</p>:empty?<p className="dbx-empty">No games saved yet. <Link href="/games">Play an imported game</Link> or a <Link href="/roblox">Roblox game</Link> to keep it here.</p>:<div className="dbx-save-list">{roblox>0&&<article className="dbx-save-row">
   <span className="dbx-save-icon"><Icon name="roblox" size={20}/></span>
   <div><h3>Roblox game files</h3><small>{formatSize(roblox)} · shared by every Roblox game played in DigitBox</small></div>
   <div className="dbx-save-actions"><Link className="hub-pill-btn" href="/roblox"><Icon name="play" size={16}/> Roblox</Link><button className="hub-pill-btn" disabled={busy} onClick={()=>{if(confirm("Remove saved Roblox game files? Roblox games will download them again next time. Your Roblox progress is not affected."))run(clearRobloxCache)}}><Icon name="trash" size={16}/> Remove</button></div>
  </article>}{rows.map(row=><article className="dbx-save-row" key={row.slug}>
   <span className="dbx-save-icon"><Icon name="play" size={20}/></span>
   <div><h3>{row.title}</h3><small>{formatSize(row.size)} · last played {row.usedAt?new Date(row.usedAt).toLocaleDateString():"unknown"}</small></div>
   <div className="dbx-save-actions"><Link className="hub-pill-btn" href={"/games/archive/"+encodeURIComponent(row.slug)}><Icon name="play" size={16}/> Play</Link><button className="hub-pill-btn" disabled={busy} onClick={()=>run(()=>removeCachedGame(row.slug))}><Icon name="trash" size={16}/> Remove</button></div>
  </article>)}</div>}
 </section>
}
