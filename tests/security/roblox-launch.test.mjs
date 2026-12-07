import test from "node:test";
import assert from "node:assert/strict";
import {parsePlace,gameUrl,getPublicGame} from "../../lib/robloxLaunch.mjs";
test("only public Roblox place IDs and HTTPS game links",()=>{
  for(const v of ["920587237","https://www.roblox.com/games/920587237/Adopt-Me","https://roblox.com/games/920587237?privateServerLinkCode=secret"]) assert.equal(parsePlace(v),"920587237");
  for(const v of ["0","01","-1","1e3","9999999999999999","https://evil.example/games/123","https://roblox.com.evil.example/games/123","https://roblox.com@evil.example/games/123","http://roblox.com/games/123","https://roblox.com:8443/games/123","https://www.roblox.com/share?code=secret","https://www.roblox.com/games/123/extra/path"]) assert.equal(parsePlace(v),null);
  assert.equal(gameUrl("https://www.roblox.com/games/123?privateServerLinkCode=secret"),"https://www.roblox.com/games/123");
});
test("lookup sends only fixed credential-free public requests and strips server identifiers",async()=>{
  const mock=async(url,options)=>{assert.equal(options.credentials,"omit");assert.equal(options.redirect,"manual");const u=new URL(url);
    if(u.hostname==="apis.roblox.com")return Response.json({universeId:12});
    if(u.pathname==="/v1/games")return Response.json({data:[{name:"Test",playing:3,creator:{name:"Creator"},visits:100}]});
    assert.equal(u.pathname,"/v1/games/123/servers/Public");return Response.json({data:[{id:"private",playing:2,maxPlayers:10,playerTokens:["secret"]}]});
  };
  const r=await getPublicGame("123",mock);assert.deepEqual(r.servers,[{playing:2,maxPlayers:10}]);assert.equal(r.game.name,"Test");
});
test("upstream outage leaves official link usable",async()=>{const r=await getPublicGame("123",async()=>new Response("",{status:503}));assert.equal(r.url,"https://www.roblox.com/games/123");assert.equal(r.game,null);assert.equal(r.servers,null)});
test("a redirect from Roblox is treated as unavailable, not followed",async()=>{const r=await getPublicGame("123",async()=>new Response(null,{status:302,headers:{Location:"https://evil.example/"}}));assert.equal(r.game,null);assert.equal(r.servers,null);assert.equal(r.url,"https://www.roblox.com/games/123")});
