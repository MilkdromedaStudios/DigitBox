export const labHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Roblox compatibility lab · DigitBox</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0d1016;color:#eef1f7;font:15px system-ui,sans-serif}main{max-width:850px;margin:auto;padding:48px 24px}a{color:#a7c6ff}header{display:flex;align-items:center;justify-content:space-between;gap:16px}small{color:#a1aec3;text-transform:uppercase;letter-spacing:.12em}h1{font-size:clamp(30px,6vw,48px);letter-spacing:-.04em;margin:18px 0 8px}p{color:#aab5c8;line-height:1.65}.panel{background:#161c26;border:1px solid #2b3445;border-radius:16px;padding:24px;margin:22px 0}.row{display:flex;justify-content:space-between;gap:12px;padding:13px 0;border-bottom:1px solid #2b3445}.row:last-child{border:0}.result{text-align:right;color:#aab5c8;overflow-wrap:anywhere}.ok{color:#8de5b0}.bad{color:#ffc39c}button,.button{background:#dce8ff;color:#101827;border:0;border-radius:10px;padding:12px 17px;font:600 14px system-ui;cursor:pointer;text-decoration:none;display:inline-block}button:disabled{opacity:.55;cursor:wait}.actions{display:flex;gap:10px;flex-wrap:wrap}.secondary{background:#252e3d;color:#dce8ff}footer{font-size:13px;color:#8795a9}
</style></head><body><main><header><a href="/">DigitBox</a><small>Experimental · not a game yet</small></header><h1>Roblox compatibility lab</h1><p>Test the browser and Cloudflare infrastructure needed for a self-hosted WebAssembly client. No Roblox login or session cookie is requested.</p>
<section class="panel"><small>Runtime checks</small>
<div class="row"><span>Secure context</span><span class="result" id="secure">Not tested</span></div>
<div class="row"><span>Cross-origin isolation</span><span class="result" id="isolation">Not tested</span></div>
<div class="row"><span>Shared WASM memory</span><span class="result" id="memory">Not tested</span></div>
<div class="row"><span>WASM streaming execution</span><span class="result" id="wasm">Not tested</span></div>
<div class="row"><span>R2 bucket binding</span><span class="result" id="r2">Not tested</span></div>
<div class="row"><span>Engine object</span><span class="result" id="engine">Not tested</span></div>
<div class="row"><span>Roblox public version API</span><span class="result" id="upstream">Not tested</span></div>
<div class="row"><span>WebTransport browser support</span><span class="result" id="transport">Not tested</span></div>
<div class="row"><span>Optional engine compilation</span><span class="result" id="compile">Not tested</span></div>
</section><div class="actions"><button id="run">Run checks</button><button id="compileButton" class="secondary" disabled>Compile authorized engine</button><a class="button secondary" href="https://www.roblox.com/" rel="noopener noreferrer" target="_blank">Open official Roblox</a></div>
<p id="note" role="status" aria-live="polite">This lab does not implement Roblox login, Wisp relay, or multiplayer. Engine compilation may download a large file; it is disabled on the server unless explicitly enabled.</p><footer>Independent experiment · Not affiliated with Roblox Corporation.</footer></main>
<script>
const byId=id=>document.getElementById(id);
const set=(id,ok,label)=>{const el=byId(id);el.textContent=label;el.className='result '+(ok?'ok':'bad')};
const request=action=>fetch('/api/webblox/lab?action='+action,{cache:'no-store',credentials:'omit'});
async function run(){
  byId('run').disabled=true;byId('compileButton').disabled=true;
  set('secure',isSecureContext,isSecureContext?'HTTPS / secure':'Unavailable');
  set('isolation',crossOriginIsolated,crossOriginIsolated?'Isolated':'Not isolated');
  try{const mem=new WebAssembly.Memory({initial:1,maximum:2,shared:true});const ok=mem.buffer instanceof SharedArrayBuffer;set('memory',ok,ok?'Available':'Unavailable')}catch{set('memory',false,'Unavailable')}
  set('transport',typeof WebTransport==='function',typeof WebTransport==='function'?'Supported':'Unsupported');
  try{const result=await WebAssembly.instantiateStreaming(request('fixture'));const ok=result.instance.exports.add(20,22)===42;set('wasm',ok,ok?'Passed · 20 + 22 = 42':'Unexpected result')}catch{set('wasm',false,'Execution failed')}
  try{const res=await request('status');if(!res.ok)throw Error('Status failed');const data=await res.json();set('r2',data.r2,data.r2?'Bound':'Not bound');set('engine',!!data.engine,data.storageError?'Storage read failed':data.engine?(data.engine.size/1048576).toFixed(1)+' MiB available':'Not uploaded');set('upstream',data.upstream.ok,data.upstream.ok?(data.upstream.version||'Reachable'):'Unavailable');byId('compileButton').disabled=!data.engine}catch{for(const id of ['r2','engine','upstream'])set(id,false,'Status request failed')}
  byId('run').disabled=false;
}
byId('run').onclick=run;
byId('compileButton').onclick=async()=>{byId('compileButton').disabled=true;set('compile',false,'Downloading / compiling…');try{const res=await request('engine');if(!res.ok)throw Error(res.status===403?'Disabled by administrator':'Engine unavailable');const module=await WebAssembly.compileStreaming(Promise.resolve(res));set('compile',true,'Compiled · '+WebAssembly.Module.exports(module).length+' exports')}catch(e){set('compile',false,e.message||'Compile failed')}finally{byId('compileButton').disabled=false}};
</script></body></html>`;
