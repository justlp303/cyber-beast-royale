const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_, res) => res.json({ ok: true, game: "Cyber-Beast Royale" }));

const PORT = process.env.PORT || 10000;
const rooms = new Map();
const beasts = ["Volt-Lynx","Magma-Drake","Glacier-Leviathan","Prism-Raptor","Terra-Tortoise","Aero-Falcon","Shadow-Mantis","Hydro-Serpent"];
const colors = ["#22d3ee","#fb923c","#60a5fa","#f8fafc","#34d399","#6ee7b7","#a78bfa","#2563eb"];
const zones = ["Crystal Cavern","Volt Spire","Solar Dunes","Mist Marsh"];
const ringColors = ["#ff5c8a","#fbbf24","#a78bfa","#34d399","#60a5fa","#fb923c","#e879f9","#f87171","#2dd4bf","#c084fc"];
const rand = n => Math.floor(Math.random()*n);
const code = () => { const chars="ABCDEFGHJKLMNPQRSTUVWXYZ"; return Array.from({length:4},()=>chars[rand(chars.length)]).join(""); };
const safe = n => Math.max(0, Math.min(100, Math.round(n*10)/10));
function pub(room) {
 return {code:room.code,phase:room.phase,round:room.round,timeLeft:room.timeLeft,closedZones:room.closedZones,nextCollapse:room.nextCollapse,players:[...room.players.values()].map(p=>({id:p.id,name:p.name,beast:p.beast,zone:p.zone,x:p.x,y:p.y,energy:p.energy,battery:p.battery,shield:p.shield,alive:p.alive,sponsor:p.sponsor,ring:p.ring,score:p.score})),stats:room.stats,winner:room.winner};
}
function emit(room){io.to(room.code).emit("state",pub(room));}
function makeRoom(hostId) {
 let c=code(); while(rooms.has(c)) c=code();
 const r={code:c,hostId,phase:"lobby",round:0,timeLeft:20,players:new Map(),closedZones:[],nextCollapse:null,stats:{attempts:0,correct:0,stages:{1:0,2:0,3:0},success:{1:0,2:0,3:0}},winner:null,turnTimer:null};
 r.nextCollapse=rand(4); rooms.set(c,r); return r;
}
function questionFor(stage) {
 const bank = {
  1:[{q:"A fair die is rolled. What is P(rolling a 5)?",a:["1/6","5/6","1/2","2/6"],correct:0,frac:"1/6",pct:"16.7%"},
     {q:"A bag has 4 blue and 2 red tokens. P(blue)?",a:["2/6","4/6","1/6","1/2"],correct:1,frac:"4/6",pct:"66.7%"},
     {q:"A spinner has 3 equal sections; 1 is green. P(green)?",a:["1/3","2/3","1/2","3/3"],correct:0,frac:"1/3",pct:"33.3%"}],
  2:[{q:"Two independent events have probabilities 1/2 and 2/3. P(both)?",a:["3/5","2/6","1/6","5/6"],correct:1,frac:"2/6 = 1/3",pct:"33.3%"},
     {q:"A coin lands heads (1/2) and a die shows 6 (1/6). P(both)?",a:["2/8","1/12","7/12","1/3"],correct:1,frac:"1/12",pct:"8.3%"},
     {q:"Two independent events: 3/4 and 2/5. Multiply.",a:["5/9","6/20 = 3/10","6/9","1/20"],correct:1,frac:"6/20 = 3/10",pct:"30%"}],
  3:[{q:"Three independent events: 1/2 × 2/3 × 3/4. Result?",a:["6/24 = 1/4","6/9","1/2","1/4 × 3"],correct:0,frac:"6/24 = 1/4",pct:"25%"},
     {q:"A success chance is 5/6, then 3/6, then 2/6. Compound probability?",a:["30/216 = 5/36","10/18","10/216","5/6"],correct:0,frac:"30/216 = 5/36",pct:"13.9%"},
     {q:"Independent chances are 2/5 and 3/4. Probability both happen?",a:["5/9","6/20 = 3/10","1/9","6/9"],correct:1,frac:"6/20 = 3/10",pct:"30%"}]
 };
 return bank[stage][rand(bank[stage].length)];
}
function probability(stage, action, p, target) {
 let nums = action==="scavenge" ? [[5,6],[3,6],[2,6]] : action==="drain" ? [[5,6],[3,6],[1,6]] : [[4,6]];
 if(stage===2 && p.beast==="Glacier-Leviathan") nums[1]=[2,6];
 if(stage===3 && p.beast==="Aero-Falcon" && target) nums[2]=[3,6];
 return nums.slice(0,stage);
}
function probText(arr){let n=1,d=1;arr.forEach(([a,b])=>{n*=a;d*=b;});return {fraction:arr.map(x=>x.join("/")).join(" × "),result:n+"/"+d,percent:(100*n/d).toFixed(1)+"%"};}
function startRound(r) {
 if(r.phase!=="playing")return;
 r.timeLeft=20;
 for(const p of r.players.values()) if(p.alive){p.locked=false;p.pending=null;p.lastMove=Date.now();}
 emit(r);
 clearInterval(r.turnTimer);
 r.turnTimer=setInterval(()=>{
   if(r.phase!=="playing")return clearInterval(r.turnTimer);
   r.timeLeft--;
   if(r.timeLeft<=0){clearInterval(r.turnTimer);resolveRound(r);}
   else emit(r);
 },1000);
}
function resolveRound(r){
 for(const p of r.players.values()){
  if(!p.alive)continue;
  if(!p.locked){p.battery=safe(p.battery-2);p.score+=0;}
  if(r.closedZones.includes(p.zone))p.battery=safe(p.battery-8);
  if(p.battery<=0){p.alive=false;p.sponsor=true;}
 }
 const alive=[...r.players.values()].filter(p=>p.alive);
 if(alive.length<=1 || r.round>=6){
  r.phase="ended";r.winner=alive.sort((a,b)=>b.battery-a.battery)[0]?.name || "No winner";emit(r);return;
 }
 if(r.round===1 || r.round===2){
  const remaining=zones.map((_,i)=>i).filter(i=>!r.closedZones.includes(i));
  if(remaining.length>1){const collapse= r.nextCollapse!==null && remaining.includes(r.nextCollapse)?r.nextCollapse:remaining[rand(remaining.length)];r.closedZones.push(collapse);}
 }
 if(r.round===3){const safeZone=zones.map((_,i)=>i).find(i=>!r.closedZones.includes(i));r.closedZones=zones.map((_,i)=>i).filter(i=>i!==safeZone);}
 r.round++;
 if(r.round===6){r.nextCollapse=null;}
 else {const remaining=zones.map((_,i)=>i).filter(i=>!r.closedZones.includes(i));r.nextCollapse=remaining.length?remaining[rand(remaining.length)]:null;}
 startRound(r);
}
io.on("connection",socket=>{
 socket.on("hostCreate",({name})=>{
  const r=makeRoom(socket.id);socket.join(r.code);r.hostSocket=socket.id;
  socket.emit("joined",{role:"host",code:r.code});emit(r);
 });
 socket.on("joinRoom",({code:c,name,beast})=>{
  const r=rooms.get(String(c||"").toUpperCase());
  if(!r)return socket.emit("errorMsg","Room code not found.");
  if(r.phase!=="lobby")return socket.emit("errorMsg","This match has already started.");
  if(r.players.size>=20)return socket.emit("errorMsg","This room is full (20 players).");
  const p={id:socket.id,name:String(name||"Beast").trim().slice(0,16)||"Beast",beast:beasts.includes(beast)?beast:beasts[0],zone:rand(4),x:100+rand(220),y:100+rand(160),energy:5,battery:20,shield:0,alive:true,sponsor:false,ring:ringColors[r.players.size%ringColors.length],score:0,locked:false,pending:null,reroll:false,catalyst:r.players.size>=0};
  r.players.set(socket.id,p);socket.join(r.code);socket.emit("joined",{role:"player",code:r.code,id:socket.id});emit(r);
 });
 socket.on("startGame",({code:c})=>{
  const r=rooms.get(c);if(!r||r.hostId!==socket.id)return;
  if(r.players.size<1)return socket.emit("errorMsg","Waiting for players.");
  r.phase="playing";r.round=1;r.players.forEach(p=>{p.zone=rand(4);p.x=90+rand(230);p.y=90+rand(150);p.energy=5;p.battery=20;});startRound(r);
 });
 socket.on("move",({code:c,dx,dy})=>{
  const r=rooms.get(c),p=r?.players.get(socket.id);if(!p||!p.alive||r.phase!=="playing"||p.energy<=0)return;
  const nx=Math.max(25,Math.min(675,p.x+Math.max(-1,Math.min(1,dx))*5));
  const ny=Math.max(25,Math.min(455,p.y+Math.max(-1,Math.min(1,dy))*5));
  const dist=Math.hypot(nx-p.x,ny-p.y);p.distance=(p.distance||0)+dist;
  if(p.distance>=90){const cost=Math.floor(p.distance/90);p.energy=Math.max(0,p.energy-cost);p.distance%=90;}
  p.x=nx;p.y=ny;p.zone=(nx<350?0:1)+(ny<240?0:2);
  emit(r);
 });
 socket.on("getQuestion",({code:c,action,stage,targetId})=>{
  const r=rooms.get(c),p=r?.players.get(socket.id);if(!p||!p.alive||r.phase!=="playing"||p.locked)return;
  if(r.round===6&&action==="relocate")return socket.emit("errorMsg","Relocate & Recharge is disabled in Sudden Death.");
  if(!["scavenge","drain","relocate"].includes(action))return;
  if(action==="drain"&&!r.players.get(targetId))return socket.emit("errorMsg","Choose a rival.");
  const s=Math.max(1,Math.min(action==="relocate"?1:3,Number(stage)||1));
  const odds=probability(s,action,p,r.players.get(targetId));
  const q=questionFor(s);
  const math=probText(odds);
  p.pending={action,stage:s,targetId,question:q,math,askedAt:Date.now()};
  socket.emit("challenge",{...q,stage:s,math,action});
 });
 socket.on("answer",({code:c,index})=>{
  const r=rooms.get(c),p=r?.players.get(socket.id);if(!p||!p.pending||p.locked)return;
  const pending=p.pending;p.pending=null;p.locked=true;r.stats.attempts++;
  r.stats.stages[pending.stage]++;
  const correct=Number(index)===pending.question.correct;
  if(correct){r.stats.correct++;r.stats.success[pending.stage]++;}
  else {p.battery=safe(p.battery-1);}
  if(correct){
   const a=pending.action,s=pending.stage;
   if(a==="scavenge"){p.battery=safe(p.battery+(s===1?3:s===2?7:15));if(s===3)p.shield++;}
   if(a==="relocate"){p.zone=rand(4);p.energy=5;p.battery=safe(p.battery+4);}
   if(a==="drain"){
    const target=r.players.get(pending.targetId);
    if(target?.alive){const drain=s===1?3:s===2?7:14;target.battery=safe(target.battery-drain);if(target.battery<=0){target.alive=false;target.sponsor=true;}
      if(p.beast==="Shadow-Mantis"&&s===2)p.battery=safe(p.battery+2);
      if(p.beast==="Hydro-Serpent"&&s===2){const others=[...r.players.values()].filter(x=>x.alive&&x.zone===p.zone&&x.id!==target.id);for(const x of others.slice(0,2))x.battery=safe(x.battery-3.5);}
    }
   }
   if(p.beast==="Terra-Tortoise"&&s===1)p.shield+=2;
   if(p.beast==="Magma-Drake")p.catalyst=false;
  }
  if(p.battery<=0){p.alive=false;p.sponsor=true;}
  emit(r);socket.emit("actionResult",{correct,answer:pending.question.a[pending.question.correct],math:pending.math});
 });
 socket.on("sponsorVote",({code:c,targetId,zone})=>{
  const r=rooms.get(c),p=r?.players.get(socket.id);if(!p?.sponsor||r?.phase!=="playing")return;
  const target=r.players.get(targetId);
  if(target?.alive&&target.id!==p.id){target.battery=safe(target.battery+15);p.sponsor=false;}
  else if(Number.isInteger(zone)&&zone>=0&&zone<4){for(const x of r.players.values())if(x.alive&&x.zone===zone)x.battery=safe(x.battery-4);p.sponsor=false;}
  emit(r);
 });
 socket.on("disconnect",()=>{
  for(const r of rooms.values()){
   if(r.players.has(socket.id)){const p=r.players.get(socket.id);p.connected=false;emit(r);}
   if(r.hostId===socket.id){r.phase="ended";clearInterval(r.turnTimer);emit(r);}
  }
 });
});
server.listen(PORT,"0.0.0.0",()=>console.log("Cyber-Beast Royale listening on "+PORT));
