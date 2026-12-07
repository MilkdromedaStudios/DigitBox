import test from "node:test";
import assert from "node:assert/strict";
import {loadPopular} from "../../lib/robloxPopular.mjs";
const game=(o)=>({universeId:1,rootPlaceId:2,name:"Game",playerCount:5,isSponsored:false,minimumAge:0,contentMaturity:"minimal",genreL1:"Obby",...o});
const mock=(games,{thumbs=[]}={})=>async(url,options)=>{
  assert.equal(options.credentials,"omit");assert.equal(options.redirect,"manual");
  const u=new URL(url);
  if(u.hostname==="apis.roblox.com"){assert.equal(u.pathname,"/explore-api/v1/get-sorts");return Response.json({sorts:[{sortId:"top-trending",games:[game({universeId:99,rootPlaceId:99,name:"Wrong list"})]},{sortId:"top-playing-now",games}]})}
  assert.equal(u.hostname,"thumbnails.roblox.com");return Response.json({data:thumbs});
};
test("only all-ages, non-sponsored, well-formed games from the top playing list",async()=>{
  const games=await loadPopular(mock([
    game({universeId:1,rootPlaceId:10,name:"  Ok  "}),
    game({universeId:2,rootPlaceId:20,isSponsored:true}),
    game({universeId:3,rootPlaceId:30,minimumAge:13}),
    game({universeId:4,rootPlaceId:40,contentMaturity:"moderate"}),
    game({universeId:5,rootPlaceId:"1e9"}),
    game({universeId:-6,rootPlaceId:60}),
    game({universeId:7,rootPlaceId:70,name:""}),
    game({universeId:1,rootPlaceId:10,name:"Duplicate"}),
    game({universeId:8,rootPlaceId:80,contentMaturity:"mild",playerCount:"lots",name:"x".repeat(500)}),
  ],{thumbs:[
    {universeId:1,thumbnails:[{state:"Completed",imageUrl:"https://tr.rbxcdn.com/180DAY-abc/768/432/Image/Webp/noFilter"}]},
    {universeId:8,thumbnails:[{state:"Completed",imageUrl:"https://evil.example/768/432/Image/Webp/x"}]},
  ]}));
  assert.deepEqual(games.map(g=>g.placeId),["10","80"]);
  assert.equal(games[0].title,"Ok");assert.equal(games[0].thumbnail,"https://tr.rbxcdn.com/180DAY-abc/768/432/Image/Webp/noFilter");
  assert.equal(games[1].title.length,120);assert.equal(games[1].playing,null);assert.equal(games[1].thumbnail,null);
});
test("at most 24 games",async()=>{
  const many=Array.from({length:40},(_,i)=>game({universeId:i+1,rootPlaceId:i+1}));
  assert.equal((await loadPopular(mock(many))).length,24);
});
test("thumbnail outage keeps the list; list outage or redirect fails",async()=>{
  const games=await loadPopular(async(url)=>new URL(url).hostname==="apis.roblox.com"?Response.json({sorts:[{sortId:"top-playing-now",games:[game()]}]}):new Response("",{status:503}));
  assert.equal(games.length,1);assert.equal(games[0].thumbnail,null);
  await assert.rejects(loadPopular(async()=>new Response(null,{status:302,headers:{Location:"https://evil.example/"}})));
  await assert.rejects(loadPopular(async()=>Response.json({sorts:[]})));
});
