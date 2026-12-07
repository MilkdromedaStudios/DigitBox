import test from "node:test";
import assert from "node:assert/strict";
import {assetPath,allowedHost,parseFrame,parseConnect,frame,credit,MAX_FRAME} from "../../cloudflare/webblox-worker/src/protocol.mjs";
test("asset lookup is limited to release player files",()=>{
  assert.equal(assetPath("/blox/"),"index.html");
  assert.equal(assetPath("/blox/engine/content/a%20b.png"),"engine/content/a b.png");
  for(const p of ["/blox/../index.html","/blox/engine/%2e%2e/host.js","/blox/engine/a%5cb","/blox/engine/%252e%252e","/blox/other.js","/admin","/blox/engine//file"])assert.equal(assetPath(p),null);
});
test("Wisp TCP restrictions",()=>{
  assert.equal(allowedHost("gamejoin.roblox.com",443,1),true);
  for(const [host,port,type] of [["localhost",443,1],["127.0.0.1",443,1],["evil.com",443,1],["roblox.com.evil.com",443,1],["auth.roblox.com",80,1],["auth.roblox.com",443,2]])assert.equal(allowedHost(host,port,type),false);
  const h=new TextEncoder().encode("gamejoin.roblox.com"),b=Uint8Array.of(1,187,1,...h);
  assert.deepEqual(parseConnect(b),{hostname:"gamejoin.roblox.com",port:443});
  assert.equal(parseConnect(Uint8Array.of(2,187,1,...h)),null);
});
test("Wisp frame size, little endian, flow credits",()=>{
  const b=frame(2,0x12345678,Uint8Array.of(1,2));assert.deepEqual(parseFrame(b.buffer),{type:2,id:0x12345678,payload:Uint8Array.of(1,2)});
  assert.equal(parseFrame(new ArrayBuffer(4)),null);assert.equal(parseFrame(new ArrayBuffer(MAX_FRAME+1)),null);
  const c=parseFrame(credit(0).buffer);assert.equal(c.type,3);assert.equal(new DataView(c.payload.buffer,c.payload.byteOffset,4).getUint32(0,true),8);
});
test("relay reaches Roblox API and CDN subdomains only",()=>{
  for(const host of ["ecsv2.roblox.com","tr.rbxcdn.com","c0.rbxcdn.com","x-1.y.qdmux.roblox.com"])assert.equal(allowedHost(host,443,1),true);
  for(const host of ["roblox.com.evil.com","evilroblox.com","rbxcdn.com.evil.net","-a.roblox.com","a..roblox.com","sitetest1.robloxlabs.com"])assert.equal(allowedHost(host,443,1),false);
});
