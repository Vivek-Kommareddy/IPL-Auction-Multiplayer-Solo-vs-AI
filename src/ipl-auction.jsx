import { useState, useEffect, useRef, useCallback } from "react";

// ── iOS SECURITY HELPERS ─────────────────────────────────────────────────────
const sanitize = s => String(s||"").replace(/[<>'"&\/\x00-\x1f]/g,"").trim().slice(0,30);
const sanitizeCode = s => String(s||"").replace(/[^A-Za-z0-9]/g,"").toUpperCase().slice(0,24);
const safeJSON = (s,fb=null) => { try{return JSON.parse(s);}catch{return fb;} };

// ── MULTIPLAYER STORAGE ───────────────────────────────────────────────────────
// Uses window.storage when running inside Claude (artifact environment).
// For real cross-device multiplayer on iOS/web, this uses JSONBin.io (free).
//
// 👉 HOW TO ENABLE REAL MULTIPLAYER:
//   1. Sign up FREE at https://jsonbin.io
//   2. Go to Account → API Keys → Create Key (type: Master)
//   3. Paste your key below — replace the empty string
//
const JBIN_KEY = "$2a$10$s9C.7DCawUEwgbfb3.YeyeOGV1GmiOfLLTZm2uNCmcMmP6UlgQi1e";  // ← paste your JSONBin Master API key here
const JBIN_URL = "https://api.jsonbin.io/v3";

// Returns true when running in Claude's artifact sandbox
const inClaude = () => typeof window !== "undefined" &&
  typeof window.storage !== "undefined" &&
  typeof window.storage.get === "function";

// Returns true when JSONBin is configured
const hasJBin = () => Boolean(JBIN_KEY && JBIN_KEY.length > 10);

// Create a new JSONBin bin; returns the bin ID (used as room code)
async function jbinCreate(data) {
  try {
    const r = await fetch(JBIN_URL + "/b", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-ACCESS-KEY": JBIN_KEY,
        "X-BIN-PRIVATE": "false",
        "X-BIN-NAME": "ipl-room-" + Date.now(),
      },
      body: JSON.stringify(data),
    });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.metadata?.id || null;
  } catch { return null; }
}

// Read latest data from a bin
async function jbinRead(id) {
  try {
    const r = await fetch(JBIN_URL + "/b/" + id + "/latest", {
      headers: { "X-ACCESS-KEY": JBIN_KEY },
    });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.record || null;
  } catch { return null; }
}

// Overwrite a bin with new data
async function jbinWrite(id, data) {
  try {
    await fetch(JBIN_URL + "/b/" + id, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "X-ACCESS-KEY": JBIN_KEY,
      },
      body: JSON.stringify(data),
    });
  } catch {}
}

// localStorage wrapper — same-device fallback (solo mode state persistence)
const LS = {
  get: k => { try{ const v = localStorage.getItem("ipl9_"+k); return v ? safeJSON(v) : null; }catch{ return null; } },
  set: (k,v) => { try{ localStorage.setItem("ipl9_"+k, JSON.stringify(v)); }catch{} },
};

const BUDGET=12500,MAX_SQUAD=25,MIN_SQUAD=18,MAX_OV=8,T_MAIN=14,T_AI=3,T_USR=5,RTR_MAX=5;

const TEAMS=[
  {id:"MI",  name:"Mumbai Indians",             abbr:"MI",  bg:"#001F5B",accent:"#D4AF37"},
  {id:"CSK", name:"Chennai Super Kings",        abbr:"CSK", bg:"#8B6914",accent:"#0067B1"},
  {id:"RCB", name:"Royal Challengers Bengaluru",abbr:"RCB", bg:"#8B0000",accent:"#FFD700"},
  {id:"KKR", name:"Kolkata Knight Riders",      abbr:"KKR", bg:"#2D1670",accent:"#C4A139"},
  {id:"DC",  name:"Delhi Capitals",             abbr:"DC",  bg:"#004B9E",accent:"#EF1B23"},
  {id:"PBKS",name:"Punjab Kings",               abbr:"PBKS",bg:"#7A0F2C",accent:"#FFD700"},
  {id:"RR",  name:"Rajasthan Royals",           abbr:"RR",  bg:"#9E1060",accent:"#6CB4E4"},
  {id:"SRH", name:"Sunrisers Hyderabad",        abbr:"SRH", bg:"#C45E00",accent:"#FFFFFF"},
  {id:"GT",  name:"Gujarat Titans",             abbr:"GT",  bg:"#141440",accent:"#B5965A"},
  {id:"LSG", name:"Lucknow Super Giants",       abbr:"LSG", bg:"#003A75",accent:"#FBDB1F"},
];

// ── AI FRANCHISE PROFILES (20 seasons) ──────────────────────────────────────
const AIP={
  MI: {titles:5,maxPer:{M:.22,A:.13,B:.08,C:.04,D:.02,U:.01},
    rw:{"Fast Bowler":2.0,"All-Rounder":1.8,"Batter":1.3,"WK-Batter":1.1,"Medium Pacer":1.5,
        "Leg Spinner":.8,"Wrist Spinner":.8,"Mystery Spinner":.7,"Off Spinner":.65,"Left-Arm Spinner":.9},
    tgt:{wk:1,bat:5,ar:3,fast:5,spin:2},agg:1.3,res:.20,
    icons:["p003","p004","p005"],pref:["Fast Bowler","All-Rounder"],starHeavy:false,overspend:false,spinFirst:false,priorityWK:false,valueHunter:false,seekHighSR:false,preferExp:false},
  CSK:{titles:5,maxPer:{M:.18,A:.11,B:.07,C:.04,D:.02,U:.01},
    rw:{"All-Rounder":1.9,"Wrist Spinner":1.7,"Leg Spinner":1.6,"Mystery Spinner":1.5,
        "WK-Batter":1.4,"Batter":1.1,"Fast Bowler":1.0,"Medium Pacer":1.1,"Off Spinner":1.2,"Left-Arm Spinner":1.2},
    tgt:{wk:1,bat:5,ar:4,fast:3,spin:4},agg:1.1,res:.28,
    icons:["p001","p013"],pref:["All-Rounder","WK-Batter"],preferExp:true,starHeavy:false,overspend:false,spinFirst:false,priorityWK:false,valueHunter:false,seekHighSR:false},
  RCB:{titles:1,maxPer:{M:.28,A:.16,B:.08,C:.04,D:.02,U:.01},
    rw:{"Batter":2.3,"WK-Batter":2.0,"All-Rounder":1.5,"Fast Bowler":1.1,
        "Medium Pacer":.9,"Leg Spinner":.8,"Wrist Spinner":.7,"Mystery Spinner":.6,"Off Spinner":.6,"Left-Arm Spinner":.8},
    tgt:{wk:1,bat:7,ar:2,fast:4,spin:2},agg:1.6,res:.14,
    icons:["p002","p045"],pref:["Batter","WK-Batter"],starHeavy:true,overspend:false,spinFirst:false,priorityWK:false,valueHunter:false,seekHighSR:false,preferExp:false},
  KKR:{titles:3,maxPer:{M:.20,A:.12,B:.08,C:.04,D:.02,U:.01},
    rw:{"Mystery Spinner":2.3,"All-Rounder":1.8,"Batter":1.3,"WK-Batter":1.2,
        "Fast Bowler":1.2,"Wrist Spinner":1.5,"Leg Spinner":1.3,"Medium Pacer":1.0,"Off Spinner":1.0,"Left-Arm Spinner":1.1},
    tgt:{wk:1,bat:5,ar:3,fast:4,spin:4},agg:1.2,res:.22,
    icons:["p022","p039"],pref:["Mystery Spinner","All-Rounder"],starHeavy:false,overspend:false,spinFirst:false,priorityWK:false,valueHunter:false,seekHighSR:false,preferExp:false},
  DC: {titles:0,maxPer:{M:.16,A:.11,B:.07,C:.04,D:.02,U:.01},
    rw:{"Fast Bowler":1.8,"Wrist Spinner":1.7,"Batter":1.3,"WK-Batter":1.3,
        "All-Rounder":1.4,"Leg Spinner":1.3,"Medium Pacer":1.4,"Mystery Spinner":1.2,"Off Spinner":.9,"Left-Arm Spinner":1.1},
    tgt:{wk:1,bat:5,ar:3,fast:5,spin:3},agg:1.0,res:.28,
    icons:["p008","p009","p012"],pref:["Fast Bowler","Batter"],starHeavy:false,overspend:false,spinFirst:false,priorityWK:false,valueHunter:false,seekHighSR:false,preferExp:false},
  PBKS:{titles:0,maxPer:{M:.26,A:.15,B:.09,C:.05,D:.03,U:.02},
    rw:{"Batter":2.1,"Fast Bowler":1.8,"All-Rounder":1.5,"WK-Batter":1.4,
        "Medium Pacer":1.5,"Leg Spinner":.8,"Wrist Spinner":.7,"Mystery Spinner":.6,"Off Spinner":.65,"Left-Arm Spinner":.9},
    tgt:{wk:1,bat:6,ar:3,fast:5,spin:2},agg:1.5,res:.15,
    icons:["p007","p010"],pref:["Batter","Fast Bowler"],overspend:true,starHeavy:false,spinFirst:false,priorityWK:false,valueHunter:false,seekHighSR:false,preferExp:false},
  RR: {titles:1,maxPer:{M:.14,A:.10,B:.07,C:.04,D:.025,U:.015},
    rw:{"All-Rounder":2.1,"Wrist Spinner":1.7,"Fast Bowler":1.5,"Batter":1.1,
        "WK-Batter":1.4,"Mystery Spinner":1.5,"Leg Spinner":1.4,"Medium Pacer":1.2,"Off Spinner":1.1,"Left-Arm Spinner":1.1},
    tgt:{wk:1,bat:5,ar:5,fast:4,spin:4},agg:.88,res:.32,
    icons:["p027","p028","p064"],pref:["All-Rounder","Fast Bowler"],valueHunter:true,starHeavy:false,overspend:false,spinFirst:false,priorityWK:false,seekHighSR:false,preferExp:false},
  SRH:{titles:1,maxPer:{M:.23,A:.14,B:.08,C:.04,D:.02,U:.01},
    rw:{"Batter":2.1,"Fast Bowler":1.9,"All-Rounder":1.5,"WK-Batter":1.7,
        "Medium Pacer":1.5,"Leg Spinner":.8,"Wrist Spinner":.9,"Mystery Spinner":.8,"Off Spinner":.7,"Left-Arm Spinner":.9},
    tgt:{wk:1,bat:6,ar:3,fast:5,spin:2},agg:1.28,res:.20,
    icons:["p030","p018","p019"],pref:["Batter","Fast Bowler"],seekHighSR:true,starHeavy:false,overspend:false,spinFirst:false,priorityWK:false,valueHunter:false,preferExp:false},
  GT: {titles:2,maxPer:{M:.19,A:.12,B:.07,C:.04,D:.02,U:.01},
    rw:{"Leg Spinner":2.1,"Wrist Spinner":1.9,"All-Rounder":1.7,"Batter":1.2,
        "WK-Batter":1.2,"Fast Bowler":1.4,"Mystery Spinner":1.6,"Medium Pacer":1.2,"Off Spinner":1.1,"Left-Arm Spinner":1.3},
    tgt:{wk:1,bat:5,ar:4,fast:3,spin:5},agg:1.0,res:.26,
    icons:["p017","p016","p026"],pref:["Leg Spinner","All-Rounder"],spinFirst:true,starHeavy:false,overspend:false,priorityWK:false,valueHunter:false,seekHighSR:false,preferExp:false},
  LSG:{titles:0,maxPer:{M:.23,A:.14,B:.08,C:.04,D:.02,U:.01},
    rw:{"WK-Batter":2.3,"All-Rounder":1.7,"Fast Bowler":1.6,"Batter":1.2,
        "Medium Pacer":1.4,"Leg Spinner":1.0,"Wrist Spinner":1.2,"Mystery Spinner":1.0,"Off Spinner":.9,"Left-Arm Spinner":1.0},
    tgt:{wk:2,bat:4,ar:4,fast:4,spin:3},agg:1.18,res:.22,
    icons:["p006","p023"],pref:["WK-Batter","All-Rounder"],priorityWK:true,starHeavy:false,overspend:false,spinFirst:false,valueHunter:false,seekHighSR:false,preferExp:false},
};

// ── ROLE HELPERS ─────────────────────────────────────────────────────────────
const RI={"Batter":"🏏","WK-Batter":"🧤","All-Rounder":"⚡","Fast Bowler":"🎯","Medium Pacer":"🎯",
  "Leg Spinner":"🌀","Wrist Spinner":"🌀","Mystery Spinner":"🌀","Off Spinner":"🌀","Left-Arm Spinner":"🌀"};
const SPIN=new Set(["Leg Spinner","Wrist Spinner","Mystery Spinner","Off Spinner","Left-Arm Spinner"]);
const PACE=new Set(["Fast Bowler","Medium Pacer"]);
const isWK=r=>r==="WK-Batter", isBat=r=>r==="Batter"||r==="WK-Batter",
  isAR=r=>r==="All-Rounder", isSpin=r=>SPIN.has(r), isPace=r=>PACE.has(r);
function roleGroup(r){return isWK(r)?"wk":r==="Batter"?"bat":isAR(r)?"ar":isPace(r)?"fast":"spin";}
function getRoles(sq){return{wk:sq.filter(p=>isWK(p.role)).length,bat:sq.filter(p=>p.role==="Batter").length,
  ar:sq.filter(p=>isAR(p.role)).length,fast:sq.filter(p=>isPace(p.role)).length,
  spin:sq.filter(p=>isSpin(p.role)).length,total:sq.length};}
function getOC(sq){return sq.filter(p=>p.isOverseas).length;}

// ── SQUAD NEED ANALYSIS ──────────────────────────────────────────────────────
function getNeed(squad,tgt){
  const c=getRoles(squad),sl=Math.max(1,MAX_SQUAD-squad.length);
  const f={wk:Math.max(0,(tgt.wk||1)-c.wk),bat:Math.max(0,(tgt.bat||5)-c.bat),
    ar:Math.max(0,(tgt.ar||3)-c.ar),fast:Math.max(0,(tgt.fast||4)-c.fast),spin:Math.max(0,(tgt.spin||3)-c.spin)};
  const tot=Object.values(f).reduce((a,b)=>a+b,0);
  const u={};
  for(const[k,v]of Object.entries(f)) u[k]=tot>0?Math.min(2,v/sl*4):0.1;
  if(f.wk>0) u.wk=2.5;
  return u;
}

// ── PERFORMANCE BONUS ────────────────────────────────────────────────────────
function perfBonus(p){
  const s=p.stats;if(!s)return 1;
  let b=1;
  if(s.sr>160)b+=.25;else if(s.sr>145)b+=.15;
  if(s.avg>35)b+=.2;else if(s.avg>28)b+=.1;
  if(s.econ&&s.econ<7.5)b+=.3;else if(s.econ&&s.econ<8.5)b+=.1;
  if(s.wickets>100)b+=.25;else if(s.wickets>50)b+=.1;
  if(s.runs>4000)b+=.2;else if(s.runs>2000)b+=.1;
  return Math.min(b,2.2);
}

// ── CORE AI DECISION ENGINE ──────────────────────────────────────────────────
function aiDecide(tid,player,squad,budget,currentBid,playersLeft){
  const p=AIP[tid];if(!p)return{bid:false,max:0};
  if(squad.length>=MAX_SQUAD||budget<=currentBid+10)return{bid:false,max:0};
  if(player.isOverseas&&getOC(squad)>=MAX_OV)return{bid:false,max:0};

  const sqCount=squad.length;
  const slotsNeeded=Math.max(0,MIN_SQUAD-sqCount); // still need this many to reach min
  const slotsLeft=Math.max(1,MAX_SQUAD-sqCount);
  const pl=Math.max(slotsLeft,playersLeft||50); // players remaining in auction

  // PANIC MODE: must reach MIN_SQUAD — bid on almost anything if running short
  const panicMode=slotsNeeded>0&&pl<=slotsNeeded*2;

  // Hard safety: always keep budget for remaining mandatory slots at base price
  const minReserve=slotsNeeded*30; // 30L minimum per slot needed
  if(budget<=currentBid+minReserve+10&&!panicMode)return{bid:false,max:0};

  const needs=getNeed(squad,p.tgt),rg=roleGroup(player.role);
  const nu=panicMode?1.5:(needs[rg]||0.1);
  const rw=p.rw[player.role]||0.5;
  const catBase={M:1800,A:1000,B:550,C:250,D:130,U:70}[player.cat]||100;
  const pm=perfBonus(player);

  // Hard cap per player: never spend more than 30% of remaining budget on one player
  const hardCap=Math.floor(budget*0.30);
  const absMax=Math.min(hardCap,Math.floor(BUDGET*p.maxPer[player.cat]*p.agg));

  // Reserve: keep enough for slotsNeeded minimum players
  const reserve=Math.max(minReserve,BUDGET*p.res*0.5);
  const spendable=Math.max(0,budget-reserve);
  const rawVal=catBase*rw*nu*pm*p.agg;
  let max=Math.min(absMax,Math.floor(spendable*.65),Math.floor(rawVal),budget-minReserve-10);
  if((p.icons||[]).includes(player.id))max=Math.min(Math.floor(max*1.30),budget-50);
  if(player.isOverseas){
    const oc=getOC(squad);
    if(oc>=7)max=Math.floor(max*.35);else if(oc>=6)max=Math.floor(max*.65);
    if((p.pref||[]).includes(player.role))max=Math.floor(max*1.1);
  }
  if(p.valueHunter&&currentBid<=player.base*1.3)max=Math.floor(max*1.15);
  if(p.seekHighSR&&player.stats?.sr>155)max=Math.floor(max*1.18);
  if(p.spinFirst&&isSpin(player.role)&&getRoles(squad).spin<2)max=Math.floor(max*1.25);
  if(p.priorityWK&&isWK(player.role))max=Math.floor(max*1.35);
  if(p.preferExp&&player.stats?.matches>100)max=Math.floor(max*1.12);
  if(p.overspend&&player.cat==="M"&&getRoles(squad).total<3)max=Math.floor(max*1.15);
  if(p.starHeavy&&player.cat==="M"&&getRoles(squad).total<4)max=Math.floor(max*1.25);
  if(max<=currentBid)return{bid:false,max};
  // In panic mode: relax max to ensure we can bid at all
  if(panicMode){
    const panicMax=Math.min(budget-10,Math.max(max,player.base+50));
    if(panicMax>currentBid)return{bid:true,max:panicMax};
  }
  if(max<=currentBid)return{bid:false,max};

  // PACING: how much budget per remaining slot?
  const budgetPerSlot=budget/slotsLeft;
  // Is this player priced reasonably for our budget situation?
  const playerValue=catBase*rw*pm;
  const affordable=currentBid<budgetPerSlot*2.5; // won't break the bank

  // Role fill score: how much do we need THIS role right now?
  const curRoleCount=squad.filter(pl=>roleGroup(pl.role)===rg).length;
  const targetRoleCount=p.tgt[rg]||3;
  const roleOverFilled=curRoleCount>=targetRoleCount;
  const roleCritical=curRoleCount<Math.ceil(targetRoleCount*0.5); // less than half target

  // Skip probability built from need + value + franchise DNA
  let skip;
  if(roleCritical&&affordable)       skip=0.08;  // critical role + affordable = almost always bid
  else if(roleCritical)              skip=0.25;  // critical role but pricey
  else if(nu>1.5&&affordable)        skip=0.12;  // urgent + affordable
  else if(nu>1.5)                    skip=0.35;  // urgent but costs a lot
  else if(nu>0.8&&affordable)        skip=0.40;  // moderate need, good price
  else if(nu>0.8)                    skip=0.58;  // moderate need, expensive
  else if(roleOverFilled)            skip=0.88;  // already have enough of this
  else if(affordable)                skip=0.62;  // low need but cheap
  else                               skip=0.82;  // low need and expensive

  // Franchise-specific adjustments
  skip+=rw>1.8?-.15:rw>1.3?-.08:rw<0.7?.20:0;  // franchise role preference
  skip+=player.cat==="M"?-.12:player.cat==="A"?-.06:player.cat==="U"?.15:0; // category
  skip+=(p.icons||[]).includes(player.id)?-.30:0; // franchise icon: always try

  // Budget health check
  const budgetHealth=budget/BUDGET; // 1.0=full, 0.2=low
  if(budgetHealth<0.15)skip+=.45;    // nearly broke: very selective
  else if(budgetHealth<0.30)skip+=.20; // low budget: more selective
  else if(budgetHealth>0.70)skip-=.08; // lots of budget: more active

  skip=Math.max(0.04,Math.min(0.95,skip));
  return{bid:Math.random()>skip,max};
}

function aiNomRTR(tid,squad,budget,unsold){
  const p=AIP[tid];if(!p)return[];
  const gap=Math.max(0,MIN_SQUAD-squad.length);
  // If broke, only nominate very cheap players
  const maxAffordable=budget*0.4;
  const sc=unsold
    .filter(pl=>pl.base<=maxAffordable||gap>0) // always consider if need squad fill
    .map(pl=>{
      const needs=getNeed(squad,p.tgt),rg=roleGroup(pl.role),nu=needs[rg]||0;
      const urgency=gap>0?2.0:nu; // high urgency if below min squad
      return{id:pl.id,score:(p.rw[pl.role]||.5)*urgency*perfBonus(pl)*p.agg};
    })
    .filter(x=>x.score>0.1)
    .sort((a,b)=>b.score-a.score);
  return sc.slice(0,RTR_MAX).map(x=>x.id);
}

// ── WIN PREDICTION ───────────────────────────────────────────────────────────
function computePreds(squadsMap){
  const scores={};
  for(const[tid,squad]of Object.entries(squadsMap)){
    if(!squad||squad.length===0){scores[tid]=0;continue;}
    const r=getRoles(squad);
    const bats=squad.filter(p=>isBat(p.role)||isAR(p.role));
    const batS=bats.reduce((a,p)=>{const s=p.stats||{};return a+(((s.avg||20)*.45)+((s.sr||120)*.18));},0)/Math.max(bats.length,1);
    const bwls=squad.filter(p=>isPace(p.role)||isSpin(p.role)||isAR(p.role));
    const bwlS=bwls.reduce((a,p)=>{const s=p.stats||{};if(!s.wickets)return a;return a+(s.wickets/Math.max(s.matches||1,1))*Math.max(0,11-(s.econ||9))*18;},0)/Math.max(bwls.length,1);
    const bal=(r.wk>=1?22:0)+(r.bat>=4?20:r.bat*5)+(r.ar>=3?20:r.ar*7)+(r.fast>=4?20:r.fast*5)+(r.spin>=2?15:r.spin*7)+Math.min(squad.length*1.2,18);
    const stars=squad.filter(p=>p.cat==="M").length*14+squad.filter(p=>p.cat==="A").length*6;
    const hist=(AIP[tid]?.titles||0)*3+5;
    const ov=squad.filter(p=>p.isOverseas).reduce((a,p)=>a+(p.cat==="M"?9:p.cat==="A"?5:2),0);
    scores[tid]=Math.round((batS*.26+bwlS*.24+bal*.22+stars*.12+hist+ov*.14)*10)/10;
  }
  const vals=Object.values(scores),mn=Math.min(...vals),mx=Math.max(...vals),range=mx-mn||1;
  const out={};for(const[k,v]of Object.entries(scores))out[k]=Math.round(((v-mn)/range)*60+20);
  return out;
}

// ── HELPERS ──────────────────────────────────────────────────────────────────
function fmt(l){
  if(l===null||l===undefined||typeof l==="boolean"||typeof l==="string"||isNaN(Number(l)))return"₹—";
  l=Math.max(0,Math.round(Number(l)));
  if(l===0)return"₹0";
  if(l<100)return"₹"+l+"L";
  const cr=l/100;return cr%1===0?"₹"+cr+"Cr":"₹"+cr.toFixed(2)+"Cr";
}
function shuffle(a){const b=[...a];for(let i=b.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[b[i],b[j]]=[b[j],b[i]];}return b;}
function genId(){return Math.random().toString(36).slice(2,9)+Date.now().toString(36);}
function genCode(){const c="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";return Array.from({length:6},()=>c[Math.floor(Math.random()*c.length)]).join("");}
function aiInc(bid){bid=bid||0;const o=bid<200?[10,25,25,50]:bid<500?[25,50,50,100]:bid<1500?[50,100,100,200]:[100,150,200,250];return o[Math.floor(Math.random()*o.length)];}

// ── PLAYER DATA ───────────────────────────────────────────────────────────────
function B(id,n,co,ov,ba,ca,t,m,r,av,sr,fi,de){return{id,name:n,role:"Batter",country:co,isOverseas:ov,base:ba,cat:ca,team2026:t,stats:{matches:m,runs:r,avg:av,sr,fifties:fi,desc:de}};}
function W(id,n,co,ov,ba,ca,t,m,r,av,sr,fi,de){return{id,name:n,role:"WK-Batter",country:co,isOverseas:ov,base:ba,cat:ca,team2026:t,stats:{matches:m,runs:r,avg:av,sr,fifties:fi,desc:de}};}
function Bo(id,n,ro,co,ov,ba,ca,t,m,w,av,ec,be,de){return{id,name:n,role:ro,country:co,isOverseas:ov,base:ba,cat:ca,team2026:t,stats:{matches:m,wickets:w,avg:av,econ:ec,best:be,desc:de}};}
function A(id,n,co,ov,ba,ca,t,m,r,av,sr,w,ec,de){return{id,name:n,role:"All-Rounder",country:co,isOverseas:ov,base:ba,cat:ca,team2026:t,stats:{matches:m,runs:r,avg:av,sr,wickets:w,econ:ec,desc:de}};}

const PLAYERS=[
  // MARQUEE
  W("p001","MS Dhoni","India",false,200,"M","CSK",264,5243,39.4,135.8,24,"GOAT finisher. 5x champion. 220+ dismissals."),
  B("p002","Virat Kohli","India",false,200,"M","RCB",272,8661,37.4,132.6,67,"IPL all-time leading scorer. 8 centuries."),
  B("p003","Rohit Sharma","India",false,200,"M","MI",272,7046,29.6,130.4,47,"5x IPL winner as captain. MI legend."),
  Bo("p004","Jasprit Bumrah","Fast Bowler","India",false,200,"M","MI",145,175,23.3,7.4,"3/7","World #1 T20 bowler. Economy 7.4. Unplayable."),
  A("p005","Hardik Pandya","India",false,200,"M","MI",133,2893,30.1,144.0,57,9.1,"Premier all-rounder. Match-winner with bat+ball."),
  W("p006","Rishabh Pant","India",false,200,"M","LSG",111,3284,35.3,148.0,18,"₹27Cr most expensive ever. Explosive left-hand."),
  B("p007","Shreyas Iyer","India",false,200,"M","PBKS",139,3519,31.4,127.5,26,"IPL 2024 KKR champion captain. ₹26.75Cr."),
  W("p008","KL Rahul","India",false,200,"M","DC",133,4890,46.2,135.0,40,"Highest avg among IPL keepers. 4890 runs."),
  A("p009","Axar Patel","India",false,200,"M","DC",172,1487,21.5,140.2,128,7.7,"DC captain. 128 wickets. Left-arm spin + bat."),
  Bo("p010","Yuzvendra Chahal","Leg Spinner","India",false,200,"M","PBKS",179,205,22.3,7.7,"5/40","IPL ALL-TIME wicket-taker! 205 wickets."),
  Bo("p011","Arshdeep Singh","Fast Bowler","India",false,200,"M","PBKS",76,99,26.5,8.8,"4/34","Death specialist. India #1 left-arm seamer."),
  Bo("p012","Kuldeep Yadav","Wrist Spinner","India",false,200,"M","DC",107,140,22.8,8.0,"4/14","Chinaman. Lethal flipper. Best T20 wrist spinner."),
  B("p013","Ruturaj Gaikwad","India",false,200,"M","CSK",96,2959,38.4,132.1,23,"CSK captain. Orange Cap 2021. Technically superb."),
  B("p014","Suryakumar Yadav","India",false,200,"M","MI",202,3629,29.6,147.2,23,"360° batter. World T20 #1. Every shot imaginable."),
  B("p015","Yashasvi Jaiswal","India",false,200,"M","RR",57,1919,36.2,163.5,14,"Explosive opener. 163 SR. India's future superstar."),
  B("p016","Shubman Gill","India",false,200,"M","GT",97,3080,36.7,130.5,21,"GT captain. 3 IPL centuries. Technically brilliant."),
  Bo("p017","Rashid Khan","Leg Spinner","Afghanistan",true,200,"M","GT",114,153,20.0,6.85,"3/18","GT talisman. 6.85 econ – most economical IPL spinner EVER!"),
  W("p018","Heinrich Klaasen","South Africa",true,200,"M","SRH",79,1855,32.5,158.5,11,"T20's most destructive middle-order bat. ₹23Cr."),
  Bo("p019","Pat Cummins","Fast Bowler","Australia",true,200,"M","SRH",57,67,27.1,9.0,"4/34","SRH captain. World Cup winner. Finisher."),
  W("p020","Jos Buttler","England",true,200,"M","GT",103,3582,44.8,149.0,18,"6 IPL centuries! Phenomenal opener. RR legend."),
  A("p021","Cameron Green","Australia",true,200,"M","KKR",29,695,31.6,154.1,18,9.3,"₹25.2Cr record. KKR destroyer. Pace+power."),
  A("p022","Sunil Narine","West Indies",true,200,"M","KKR",175,1542,19.3,154.1,175,6.7,"KKR icon. 175 wickets+runs. Most economical spinner."),
  W("p023","Nicholas Pooran","West Indies",true,200,"M","LSG",107,2519,32.6,155.1,14,"LSG ₹21Cr. Explosive T20 finisher. Huge hitter."),
  Bo("p024","Mitchell Starc","Fast Bowler","Australia",true,200,"M","DC",23,26,26.1,8.5,"4/15","Left-arm swing king. Lethal powerplay+death."),
  Bo("p025","Matheesha Pathirana","Fast Bowler","Sri Lanka",true,200,"M","KKR",48,64,19.7,8.6,"4/31","₹18Cr slinging action. Most wickets IPL 2024."),
  Bo("p026","Kagiso Rabada","Fast Bowler","South Africa",true,200,"M","GT",77,101,23.4,8.8,"4/21","100+ wickets. World-class strike bowler."),
  Bo("p027","Jofra Archer","Fast Bowler","England",true,200,"M","RR",35,46,24.1,8.5,"3/15","RR talisman. 150+ kmph. Elite when fit."),
  A("p028","Ravindra Jadeja","India",false,200,"M","RR",236,2692,27.8,131.0,157,7.6,"157 wkts + 2692 runs. Fielding GOAT. Legend."),
  Bo("p029","Bhuvneshwar Kumar","Medium Pacer","India",false,200,"M","RCB",178,182,26.2,7.4,"5/19","Swing king. 182 wickets. Best economy pacer."),
  B("p030","Travis Head","Australia",true,200,"M","SRH",36,1269,36.8,191.4,8,"191 SR – highest among regular IPL openers!"),
  // ELITE-A
  W("p031","Ishan Kishan","India",false,150,"A","SRH",116,2959,30.3,133.0,16,"SRH. Aggressive left-hand opener. Powerplay."),
  B("p032","Abhishek Sharma","India",false,150,"A","SRH",44,1267,31.7,164.0,7,"2 IPL centuries. 164 SR explosive left-hand."),
  A("p033","Nitish Kumar Reddy","India",false,150,"A","SRH",26,602,27.4,142.0,11,9.7,"SRH young all-rounder. Test debut at 21."),
  B("p034","Rinku Singh","India",false,150,"A","KKR",60,1423,41.8,149.9,5,"KKR ₹13Cr. 5 sixes in 5 balls. Death legend."),
  B("p035","Tilak Varma","India",false,150,"A","MI",63,1634,34.0,141.7,13,"MI middle-order talent. Compact + power."),
  A("p036","Riyan Parag","India",false,150,"A","RR",77,1761,29.4,148.0,13,9.8,"RR ₹14Cr. Big hitting + off-spin. Rising star."),
  B("p037","Sai Sudarshan","India",false,150,"A","GT",49,1352,35.6,138.9,12,"GT smooth left-hander. Consistent. India-bound."),
  Bo("p038","Ravi Bishnoi","Leg Spinner","India",false,150,"A","LSG",65,83,24.8,7.8,"4/9","Googly specialist. 4/9 spell. India T20I regular."),
  Bo("p039","Varun Chakravarthy","Mystery Spinner","India",false,150,"A","KKR",81,115,22.5,7.6,"5/10","5/10 in IPL – mystery action. Unreadable."),
  Bo("p040","Harshal Patel","Fast Bowler","India",false,150,"A","SRH",111,148,23.7,8.5,"5/27","Change-up king. Purple Cap 2021. 148 wickets."),
  Bo("p041","T Natarajan","Fast Bowler","India",false,150,"A","DC",64,75,27.8,8.7,"4/23","Yorker machine. Brilliant death bowler."),
  Bo("p042","Mayank Yadav","Fast Bowler","India",false,150,"A","LSG",18,23,20.1,8.2,"3/14","LSG 155+ kmph. India's fastest young bowler."),
  Bo("p043","Prasidh Krishna","Fast Bowler","India",false,150,"A","GT",77,87,28.0,9.0,"4/30","Tall hit-the-deck. Effective new ball+death."),
  Bo("p044","Deepak Chahar","Fast Bowler","India",false,150,"A","MI",113,105,26.2,7.8,"6/7","6/7 one of T20's greatest spells!"),
  W("p045","Rajat Patidar","India",false,150,"A","RCB",55,1614,33.6,149.4,9,"RCB captain. 112 vs LSG in eliminator iconic."),
  W("p046","Jitesh Sharma","India",false,150,"A","RCB",61,1189,28.3,154.6,5,"Explosive lower-order finisher. High natural SR."),
  W("p047","Prabhsimran Singh","India",false,150,"A","PBKS",37,850,24.3,148.3,4,"PBKS explosive opener. 111 on debut."),
  B("p048","Karun Nair","India",false,150,"A","DC",34,752,31.3,144.0,5,"India comeback. 300+ score. Brilliant domestic."),
  B("p049","Aiden Markram","South Africa",true,150,"A","LSG",54,1243,27.6,139.5,8,"SA captain. Elegant bat + useful off-spin."),
  W("p050","Glenn Phillips","New Zealand",true,150,"A","GT",24,421,24.8,152.0,2,"Scored 189* for NZ! 152 SR. Hits everywhere."),
  W("p051","Phil Salt","England",true,150,"A","RCB",47,1609,37.4,175.7,8,"175+ SR! England T20 destructor. Explosive."),
  B("p052","Shimron Hetmyer","West Indies",true,150,"A","RR",77,1497,33.3,156.7,7,"Death overs destroyer. Huge hitting. Chase."),
  W("p053","Finn Allen","New Zealand",true,150,"A","KKR",25,612,30.6,178.5,4,"178 SR opener! Game-changer."),
  A("p054","Liam Livingstone","England",true,150,"A","SRH",47,952,22.1,166.7,25,9.1,"360° batter + spin/pace. 42 off 18 legendary."),
  A("p055","Will Jacks","England",true,150,"A","MI",22,558,29.4,168.6,9,9.8,"Off-spin + bat. Century in 41 balls!"),
  A("p056","Marco Jansen","South Africa",true,150,"A","PBKS",19,129,14.3,138.7,24,9.2,"Tall left-arm + big hitting. SA WC champion."),
  Bo("p057","Lockie Ferguson","Fast Bowler","New Zealand",true,150,"A","PBKS",45,52,26.0,9.1,"4/25","150+ kmph NZ quickest. Tough at death."),
  A("p058","Marcus Stoinis","Australia",true,150,"A","PBKS",111,2095,27.1,143.4,45,9.5,"Big-hitting all-rounder. World Cup hero."),
  Bo("p059","Trent Boult","Fast Bowler","New Zealand",true,150,"A","MI",103,121,24.5,8.3,"4/18","Left-arm swing. Powerplay specialist."),
  Bo("p060","Noor Ahmad","Wrist Spinner","Afghanistan",true,150,"A","CSK",36,46,22.6,8.1,"4/11","Left-arm wrist spin. Deceptive. Best young spinner."),
  Bo("p061","Wanindu Hasaranga","Leg Spinner","Sri Lanka",true,150,"A","LSG",34,44,24.1,8.4,"3/20","ICC T20 #1 ranked. Wrist spin + bat."),
  Bo("p062","Anrich Nortje","Fast Bowler","South Africa",true,150,"A","LSG",21,28,25.0,9.1,"3/28","Express 150+. DC weapon 2022. Strike bowler."),
  W("p063","Ryan Rickelton","South Africa",true,150,"A","MI",14,412,35.2,155.5,4,"SA flamboyant left-hand opener. Good gloves."),
  W("p064","Dhruv Jurel","India",false,150,"A","RR",29,573,28.6,143.3,3,"RR ₹14Cr. Young brilliant keeper. Test debut."),
  B("p065","Angkrish Raghuvanshi","India",false,150,"A","KKR",18,302,23.2,143.1,2,"17-year-old in 2024 title squad. Gifted."),
  Bo("p066","Harshit Rana","Fast Bowler","India",false,150,"A","KKR",28,33,26.1,9.3,"3/22","Young pace revelation. India future."),
  B("p067","Priyansh Arya","India",false,150,"A","PBKS",15,456,32.6,198.2,2,"198 SR! 103 off 47 balls. Electrifying."),
  B("p068","Vaibhav Suryavanshi","India",false,150,"A","RR",7,168,24.0,171.4,1,"14-yr sensation! Youngest IPL debutant."),
  W("p069","Sanju Samson","India",false,150,"A","CSK",177,4778,33.2,139.9,30,"CSK trade. 3 centuries. 4778 runs. Brilliant."),
  W("p070","Abishek Porel","India",false,150,"A","DC",22,418,24.6,139.3,2,"DC WK. Young talent. Good gloves + bat."),
  W("p071","Quinton de Kock","South Africa",true,150,"A","MI",121,3526,33.5,133.6,25,"3500+ IPL runs. Explosive opener."),
  A("p072","Rachin Ravindra","New Zealand",true,150,"A","KKR",18,398,28.4,138.7,8,8.4,"NZ Test batting star. Left-hand + spin."),
  // PREMIUM-B
  A("p073","Shivam Dube","India",false,100,"B","CSK",75,1427,27.4,158.3,20,9.8,"Slog-over specialist. Won games single-handed."),
  A("p074","Krunal Pandya","India",false,100,"B","RCB",141,1608,23.6,136.3,83,7.8,"Left-arm spin + big hitting. Experienced."),
  A("p075","Washington Sundar","India",false,100,"B","GT",95,760,21.1,132.0,89,7.0,"Off-spin all-rounder. Economy under 7."),
  A("p076","Rahul Tewatia","India",false,100,"B","GT",119,1474,25.8,143.7,22,9.5,"5 sixes off 5 balls vs Cottrell – iconic!"),
  A("p077","Abdul Samad","India",false,100,"B","LSG",72,1124,23.1,155.3,12,9.7,"Hard-hitting middle + leg-break. J&K finest."),
  B("p078","Ayush Badoni","India",false,100,"B","LSG",44,732,26.1,139.8,4,"Reliable middle-order. Steady under pressure."),
  B("p079","Shashank Singh","India",false,100,"B","PBKS",36,701,38.9,162.9,3,"Hit 2 sixes off last 2 balls twice in same season!"),
  B("p080","Devdutt Padikkal","India",false,100,"B","RCB",58,1393,27.3,128.9,9,"RCB elegant left-handed opener. Consistent."),
  B("p081","Tristan Stubbs","South Africa",true,100,"B","DC",37,710,25.4,148.7,4,"Power finisher. SA World Cup squad. Brutal."),
  Bo("p082","Avesh Khan","Fast Bowler","India",false,100,"B","LSG",77,93,27.8,9.4,"4/24","Express pacer. Good death overs. Skiddy."),
  Bo("p083","Yash Dayal","Fast Bowler","India",false,100,"B","RCB",55,53,30.0,9.5,"3/19","RCB won 2025 IPL title with his crucial spell!"),
  Bo("p084","Khaleel Ahmed","Fast Bowler","India",false,100,"B","CSK",82,89,28.5,8.9,"3/20","Left-arm seamer. Good swing in powerplay."),
  Bo("p085","Mukesh Kumar","Fast Bowler","India",false,100,"B","DC",34,37,29.3,9.1,"3/19","Bengal pacer. Deceptive variation. Growing."),
  A("p086","Shardul Thakur","India",false,100,"B","MI",100,903,20.3,132.5,80,9.8,"Lower-order bat + wicket-taking pace. Reliable."),
  A("p087","Sam Curran","England",true,100,"B","RR",63,549,19.6,137.0,65,8.7,"₹18.5Cr former record. Death + power hitting."),
  Bo("p088","Sandeep Sharma","Fast Bowler","India",false,100,"B","RR",103,104,25.7,8.4,"4/11","Swing+seam mastery. Powerplay specialist."),
  Bo("p089","Umran Malik","Fast Bowler","India",false,100,"B","KKR",43,46,29.1,9.6,"4/20","Raw 155+ kmph. Unplayable when on song."),
  A("p090","Mitchell Marsh","Australia",true,100,"B","LSG",42,873,26.5,149.5,20,9.8,"T20 WC 2024 final hero. Hard-hitting."),
  B("p091","Rovman Powell","West Indies",true,100,"B","KKR",42,763,21.8,158.3,3,"Hit 36 in an over vs England! Dangerous."),
  A("p092","Jason Holder","Barbados",true,100,"B","GT",24,189,21.0,137.0,23,8.9,"WI captain. Big lower-order + good pace."),
  B("p093","Shahrukh Khan","India",false,100,"B","GT",70,879,22.5,160.0,2,"Power finisher. Hit 3 sixes off last 3 twice!"),
  A("p094","Naman Dhir","India",false,100,"B","MI",28,371,26.5,155.6,7,10.2,"Hard-hitting lower-order. Medium pace. Young."),
  A("p095","Corbin Bosch","South Africa",true,100,"B","MI",18,189,23.6,138.5,16,9.3,"SA pace all-rounder. Big hitting potential."),
  Bo("p096","Akash Deep","Fast Bowler","India",false,100,"B","KKR",22,28,26.2,9.0,"3/21","Bengal pacer. Good seam. Test debut impressive."),
  Bo("p097","Tushar Deshpande","Fast Bowler","India",false,100,"B","RR",60,69,28.5,9.6,"4/42","Bounce + extra pace. Improved death bowling."),
  Bo("p098","Mohsin Khan","Fast Bowler","India",false,100,"B","LSG",44,62,28.5,8.5,"3/14","Left-arm seam. Good swing. Smart bowler."),
  Bo("p099","Mitchell Santner","Off Spinner","New Zealand",true,100,"B","MI",42,52,26.0,7.5,"3/15","Left-arm orthodox. Economy 7.5. Smart."),
  A("p100","AM Ghazanfar","Mystery Spinner","Afghanistan",true,100,"B","MI",14,18,23.5,7.9,"3/14","Afghan mystery spinner. Unreadable."),
  Bo("p101","Jayant Yadav","Off Spinner","India",false,100,"B","GT",52,48,27.5,8.3,"3/18","Experienced off-spinner. Middle overs."),
  A("p102","Shahbaz Ahmed","India",false,100,"B","LSG",48,605,20.5,128.0,35,8.2,"Left-arm spin + valuable runs. Smart player."),
  Bo("p103","Kwena Maphaka","Fast Bowler","South Africa",true,100,"B","RR",14,19,24.5,9.3,"3/22","Young SA express. 150+ kmph. Huge prospect."),
  A("p104","Donovan Ferreira","South Africa",true,100,"B","RR",14,298,27.1,145.0,8,9.5,"SA middle-order hard-hitter. All-rounder."),
  Bo("p105","Nandre Burger","Fast Bowler","South Africa",true,100,"B","RR",19,21,25.6,8.9,"3/20","SA left-arm pace. WC 2024 squad."),
  B("p106","Ashutosh Sharma","India",false,100,"B","DC",21,487,32.5,182.3,2,"SR of 182! Hit 61 off 18 balls in Ranji."),
  B("p107","Rahul Tripathi","India",false,100,"B","KKR",73,1613,26.3,135.7,11,"Versatile top/middle order. Important runs."),
  // STANDARD-C
  B("p108","Ayush Mhatre","India",false,75,"C","CSK",12,289,27.5,161.5,1,"CSK young opener. U19 standout. 161 SR!"),
  B("p109","Dewald Brevis","South Africa",true,75,"C","CSK",22,418,23.2,149.3,2,"Baby AB – hits like de Villiers. SA star."),
  W("p110","Urvil Patel","India",false,75,"C","CSK",8,156,24.3,182.4,1,"182 SR! Gujarat keeper. Record power hitter."),
  Bo("p111","Shreyas Gopal","Leg Spinner","India",false,75,"C","CSK",72,68,28.5,8.1,"4/20","Good googly. Middle-over specialist."),
  Bo("p112","Rahul Chahar","Leg Spinner","India",false,75,"C","CSK",54,58,27.8,8.3,"3/18","Good leg-break. Improved consistency."),
  A("p113","Prashant Veer","India",false,75,"C","CSK",5,68,22.7,170.0,6,9.5,"CSK ₹14.2Cr! Most expensive uncapped ever."),
  B("p114","Nitish Rana","India",false,75,"C","DC",98,2187,25.8,139.4,14,"Hard-hitting left-hand bat. DC trade."),
  Bo("p115","Vipraj Nigam","Wrist Spinner","India",false,75,"C","DC",10,12,26.5,8.5,"2/14","UP mystery wrist spinner. Brilliant domestic."),
  B("p116","Prithvi Shaw","India",false,75,"C","DC",67,1847,28.4,152.5,12,"Mumbai prodigy. 308 Ranji debut! Inconsistent."),
  Bo("p117","Dushmantha Chameera","Fast Bowler","Sri Lanka",true,75,"C","DC",29,32,28.5,9.3,"3/23","SL express 150 kmph. Dangerous when fit."),
  B("p118","Ben Duckett","England",true,75,"C","DC",14,298,27.1,163.5,2,"ENG opener. 163 SR. Compact attacking bat."),
  W("p119","Kumar Kushagra","India",false,75,"C","GT",11,198,24.8,148.0,1,"GT young WK. Jharkhand talent. Good gloves."),
  Bo("p120","Sai Kishore","Left-Arm Spinner","India",false,75,"C","GT",35,38,25.0,8.0,"3/14","Tamil Nadu left-arm spin. Tight lines."),
  B("p121","Tom Banton","England",true,75,"C","GT",14,276,24.8,162.5,2,"England T20I opener. Explosive bat."),
  Bo("p122","Nishant Sindhu","Off Spinner","India",false,75,"C","GT",16,18,28.0,8.5,"2/14","Young Haryana spinner. Good control."),
  A("p123","Arshin Kulkarni","India",false,75,"C","LSG",10,142,22.5,140.0,8,9.2,"Karnataka all-rounder. Left-arm + bat."),
  B("p124","Akshat Raghuwanshi","India",false,75,"C","LSG",6,134,22.3,167.5,1,"UP explosive youngster. 167 SR! Big shots."),
  Bo("p125","Digvesh Rathi","Off Spinner","India",false,75,"C","LSG",8,10,27.0,8.7,"2/18","Delhi off-spinner. Tight lines, good control."),
  B("p126","Suryansh Shedge","India",false,75,"C","PBKS",8,152,24.8,161.5,1,"Mumbai youngster. Aggressive opener."),
  Bo("p127","Yash Thakur","Fast Bowler","India",false,75,"C","PBKS",18,22,27.3,9.4,"3/23","Vidarbha pacer. Good pace + line."),
  Bo("p128","Xavier Bartlett","Fast Bowler","Australia",true,75,"C","PBKS",14,18,26.5,9.3,"3/21","QLD pacer. Aus T20I squad. Good swing."),
  Bo("p129","Ben Dwarshuis","Fast Bowler","Australia",true,75,"C","PBKS",12,14,27.0,9.1,"2/20","NSW left-arm seamer. Good swing."),
  B("p130","Jacob Bethell","England",true,75,"C","RCB",12,156,19.5,148.6,1,"England exciting young all-rounder."),
  Bo("p131","Suyash Sharma","Wrist Spinner","India",false,75,"C","RCB",18,22,26.5,8.4,"3/18","UP wrist spinner. Leg-break + googly."),
  Bo("p132","Rasikh Dar Mir","Fast Bowler","India",false,75,"C","RCB",22,24,28.0,9.5,"3/22","J&K pacer. Good pace. India A regular."),
  B("p133","Shubham Dubey","India",false,75,"C","RR",16,289,24.1,148.5,2,"RR MP middle-order. Good chase specialist."),
  Bo("p134","Yudhvir Charak","Fast Bowler","India",false,75,"C","RR",28,35,26.3,9.1,"3/17","RR pacer. Good pace. India A regular."),
  Bo("p135","Aniket Verma","Fast Bowler","India",false,75,"C","SRH",12,15,26.0,9.2,"2/17","SRH MP pacer. Good pace. Domestic standout."),
  B("p136","Ramandeep Singh","India",false,75,"C","KKR",39,412,24.2,156.3,2,"Power hitter. Punjab. 156 SR death hitting."),
  W("p137","Robin Minz","India",false,75,"C","MI",14,257,26.7,143.2,1,"MI young explosive WK. Jharkhand talent."),
  Bo("p138","Akash Singh","Fast Bowler","India",false,75,"C","LSG",20,25,27.8,9.2,"3/22","Young left-arm seamer. India A regular."),
  B("p139","Raj Bawa","India",false,75,"C","MI",14,214,22.5,144.5,1,"MI. Hit 162* in U19 World Cup! Special."),
  Bo("p140","Anshul Kamboj","Fast Bowler","India",false,75,"C","CSK",18,22,25.0,9.2,"4/28","Haryana seamer. Good control. Improving."),
  Bo("p141","Gurnoor Brar","Fast Bowler","India",false,75,"C","GT",18,22,27.0,9.3,"3/24","Young left-arm pacer. Punjab domestic."),
  Bo("p142","Auqib Nabi Dar","Wrist Spinner","India",false,75,"C","DC",6,8,24.0,8.2,"2/14","Kashmir mystery spinner. ₹8.4Cr. Googly art."),
  Bo("p143","Vaibhav Arora","Fast Bowler","India",false,75,"C","KKR",29,34,27.5,9.2,"3/16","KKR Bengal. Pace + bounce. Improving."),
  Bo("p144","Kartik Tyagi","Fast Bowler","India",false,75,"C","KKR",22,24,28.0,9.5,"3/24","Rajasthan pacer. Young express bowler."),
  B("p146","Sarfaraz Khan","India",false,75,"C","CSK",12,265,28.3,147.2,2,"India Test comeback. Big domestic scores."),
  B("p147","Matthew Short","Australia",true,75,"C","CSK",12,241,25.4,152.0,2,"Aus T20 utility. Opens or middle. Attacking."),
  Bo("p148","Manav Suthar","Off Spinner","India",false,75,"C","GT",12,14,27.5,8.5,"2/16","Left-arm orthodox. Good home conditions."),
  Bo("p149","Manimaran Siddharth","Off Spinner","India",false,75,"C","LSG",22,24,26.8,8.3,"3/17","Tamil Nadu off-spinner. Smart bowler."),
  B("p150","Ajinkya Rahane","India",false,75,"C","KKR",148,2855,29.0,119.5,16,"KKR captain. Test legend. Experienced hand."),
  // VALUE-D
  A("p151","Jason Roy","England",true,50,"D","MI",21,412,22.5,162.0,8,9.8,"ENG explosive opener. 162 SR. Power opener."),
  Bo("p152","Blessing Muzarabani","Fast Bowler","Zimbabwe",true,50,"D","KKR",18,22,26.0,9.1,"3/22","Zimbabwe express 155+ kmph. Raw talent."),
  A("p153","Azmatullah Omarzai","All-Rounder","Afghanistan",true,50,"D","PBKS",22,285,24.6,147.5,18,9.3,"Afghanistan pace all-rounder. Hard bat."),
  B("p154","Musheer Khan","India",false,50,"D","PBKS",15,312,27.6,138.5,2,"Shafali's sibling. Smooth left-hand bat."),
  Bo("p155","Swapnil Singh","Left-Arm Spinner","India",false,50,"D","RCB",18,20,27.0,8.5,"2/16","Left-arm spinner. Good control."),
  B("p156","Pathum Nissanka","Sri Lanka",true,50,"D","DC",16,312,27.5,139.5,6,"SL elegant opener. Good technique."),
  Bo("p157","Lungi Ngidi","Fast Bowler","South Africa",true,50,"D","DC",22,24,27.0,9.5,"3/25","SA pacer. Bounce + pace. Good death."),
  Bo("p158","Kyle Jamieson","Fast Bowler","New Zealand",true,50,"D","DC",18,22,26.5,8.8,"3/21","Tall NZ seamer. Uncomfortable bounce."),
  B("p159","Himmat Singh","India",false,50,"D","LSG",8,178,24.8,154.0,1,"LSG hard-hitting middle-order. Delhi."),
  Bo("p160","Atharva Ankolekar","Left-Arm Spinner","India",false,50,"D","MI",18,22,26.0,8.3,"2/17","MI left-arm spinner. Useful bat."),
  B("p161","Nehal Wadhera","India",false,50,"D","PBKS",27,515,30.3,153.0,3,"Big hitter. 153 SR. Exciting young bat."),
  B("p162","Pyla Avinash","India",false,50,"D","PBKS",10,178,24.1,152.5,1,"AP hard-hitting middle-order."),
  A("p167","Harpreet Brar","India",false,50,"D","PBKS",57,443,21.2,131.5,42,8.2,"Took ABD-Kohli-de Kock in one over 2021!"),
  Bo("p168","Cooper Connolly","All-Rounder","Australia",true,50,"D","PBKS",8,134,21.5,145.5,0,0,"WA all-rounder. Developing talent."),
  Bo("p169","Prashant Solanki","Left-Arm Spinner","India",false,50,"D","KKR",8,10,26.5,8.6,"2/19","Gujarat left-arm spinner. Tight lines."),
  // UNCAPPED-U
  Bo("p171","Ramakrishna Ghosh","Fast Bowler","India",false,30,"U","CSK",6,8,26.0,9.4,"2/18","Bengali pacer. Domestic standout."),
  B("p172","Tejasvi Singh","India",false,30,"U","KKR",5,89,22.3,152.5,1,"KKR MP youngster. Good hand-eye."),
  Bo("p173","Daksh Kamra","Fast Bowler","India",false,30,"U","KKR",4,5,25.5,9.5,"2/16","KKR young pacer. UP talent. Raw pace."),
  Bo("p174","Lhuan-Dre Pretorius","Fast Bowler","South Africa",true,30,"U","RR",8,11,22.8,9.0,"2/18","SA young fast bowler. Pace + movement."),
  Bo("p175","Nathan Ellis","Fast Bowler","Australia",true,30,"U","CSK",28,34,27.2,9.0,"3/21","Aus T20I specialist. Good yorkers."),
  Bo("p179","Gurjapneet Singh","Fast Bowler","India",false,30,"U","CSK",8,11,27.5,9.4,"2/19","Punjab left-arm pacer. Good swing."),
  Bo("p181","Pravin Dubey","Fast Bowler","India",false,30,"U","PBKS",4,5,25.0,9.5,"2/16","MP pacer. Raw pace. Domestic circuit."),
  Bo("p184","Anukul Roy","Left-Arm Spinner","India",false,30,"U","KKR",36,248,19.8,128.5,29,8.6,"Left-arm spin + bat. Smart bowler."),
  B("p186","Kartik Sharma","India",false,30,"U","CSK",5,87,21.8,165.5,1,"CSK joint most expensive uncapped. MP."),
  Bo("p187","Mukesh Choudhary","Fast Bowler","India",false,30,"U","CSK",24,28,27.5,9.3,"3/23","MP left-arm. Good swing at death."),
  // ══ REAL UNCAPPED & FRINGE IPL 2026 PLAYERS ══
  B("p195","Aman Khan","India",false,30,"U","CSK",0,0,0,0,0,"CSK ₹40L. J&K youngster. Big-hitting domestic."),
  B("p199","Sarthak Ranjan","India",false,30,"U","KKR",4,72,22.5,157.5,1,"KKR Odisha youngster. Big-hitter in domestic."),
  Bo("p210","Luke Wood","Fast Bowler","England",true,30,"U","GT",12,14,26.0,8.9,"2/18","GT ₹75L ENG left-arm seamer. County star."),
  B("p211","Ashok Sharma","India",false,30,"U","GT",8,94,21.2,144.0,0,"GT ₹90L HP all-rounder. Growing reputation."),
  Bo("p212","Arshad Khan","Off Spinner","India",false,30,"U","GT",12,14,27.5,8.8,"2/17","GT J&K off-spin all-rounder. Spin+bat."),
  B("p213","Prithvi Raj","India",false,30,"U","GT",0,0,0,0,0,"GT ₹30L Tamil Nadu youngster. Uncapped."),
  Bo("p221","Naman Tiwari","Fast Bowler","India",false,30,"U","LSG",0,0,0,0,"0/0","LSG ₹1Cr Mumbai uncapped pacer. Prospect."),
  Bo("p222","Mukul Choudhary","Fast Bowler","India",false,30,"U","LSG",6,8,26.0,9.3,"2/18","LSG ₹2.6Cr uncapped fast bowler. UP."),
  B("p223","Prince Yadav","India",false,30,"U","LSG",5,92,22.7,155.0,1,"LSG uncapped hard-hitting youngster."),
  Bo("p224","Raghu Sharma","Fast Bowler","India",false,30,"U","MI",8,10,26.0,9.3,"2/19","MI Rajasthan pacer. Good pace. Prospect."),
  Bo("p225","Ashwani Kumar","Fast Bowler","India",false,30,"U","MI",8,10,27.5,9.5,"2/18","MI HP pacer. Good pace variety. Young."),
  B("p226","Mayank Rawat","India",false,30,"U","MI",6,98,21.7,154.5,1,"MI Uttarakhand batter. Hard-hitter."),
  Bo("p227","Mayank Markande","Leg Spinner","India",false,30,"U","MI",31,38,26.8,8.7,"3/17","MI leg-break googly. Surprised Kohli in 2018."),
  B("p228","Sherfane Rutherford","West Indies",true,30,"U","MI",26,347,22.2,158.5,0,"MI trade. WI hard-hitter. Impact player."),
  B("p236","Vishal Nishad","India",false,30,"U","PBKS",4,67,21.5,158.5,0,"PBKS ₹30L UP youngster. Hard-hitter."),
  Bo("p238","Harnoor Singh Pannu","Fast Bowler","India",false,30,"U","PBKS",6,8,26.5,9.3,"2/18","PBKS Punjab left-arm. Domestic form."),
  Bo("p239","Vyshak Vijaykumar","Fast Bowler","India",false,30,"U","PBKS",22,28,27.0,9.2,"3/20","PBKS Karnataka express pacer."),
  B("p244","Abhinandan Singh","India",false,30,"U","RCB",12,214,23.5,149.5,1,"RCB Bihar youngster. Big hitting shots."),
  Bo("p245","Romario Shepherd","Fast Bowler","West Indies",true,30,"U","RCB",24,28,27.5,9.3,"3/22","RCB WI pace+hard-hitting. Impact player."),
  Bo("p246","Nuwan Thushara","Fast Bowler","Sri Lanka",true,30,"U","RCB",22,26,26.5,9.0,"3/21","RCB SL express pacer. Good pace+move."),
  Bo("p249","Yudhvir Singh Charak","Fast Bowler","India",false,30,"U","RR",28,35,26.3,9.1,"3/17","RR pacer. Good pace. India A regular."),
  B("p268","Sameer Rizvi","India",false,30,"U","DC",12,278,27.8,152.7,2,"DC UP youngster. Big batting future."),
  B("p270","Madhav Tiwari","India",false,30,"U","DC",8,167,24.4,148.5,1,"DC Delhi NCR product. Handy opener."),
  B("p272","Sahil Parikh","India",false,30,"U","DC",0,0,0,0,0,"DC ₹30L Baroda off-spinner. Good line."),
  B("p273","Ajay Mandal","India",false,30,"U","DC",18,210,21.0,131.5,0,"DC Bihar domestic star. Off-spin+bat."),
  Bo("p274","Tripurana Vijay","Fast Bowler","India",false,30,"U","DC",14,12,27.5,9.5,"2/17","DC Andhra all-rounder. Medium pace."),
  A("p282","Adam Milne","Fast Bowler","New Zealand",true,30,"U","RR",48,52,26.0,9.0,"3/24","RR NZ quick pacer. Good wicket-taking."),
  Bo("p288","Venkatesh Iyer","India",false,30,"U","RCB",76,1543,25.4,142.0,45,9.4,"RCB powerful opener+useful pace."),
  Bo("p296","Jamie Overton","Fast Bowler","England",true,30,"U","CSK",8,10,26.5,9.3,"2/18","CSK ENG hard-hitting lower-order+pace."),
  B("p297","Matthew Breetzke","South Africa",true,30,"U","LSG",8,189,27.5,148.3,1,"LSG SA elegant left-hand opener."),
  W("p298","Josh Inglis","Australia",true,30,"U","LSG",8,187,28.5,147.6,1,"LSG AUS explosive keeper-batter."),
  Bo("p299","Mitch Owen","All-Rounder","Australia",true,30,"U","PBKS",8,134,21.5,145.5,0,0,"PBKS Aus domestic batting+medium pace."),
  // ══ ADDITIONAL VERIFIED REAL PLAYERS (completing to 260) ══
  B("p301","Bava Atharvaan","India",false,30,"U","GT",0,0,0,0,0,"GT. Tamil Nadu youngster. Exciting uncapped talent."),
  Bo("p302","Saurabh Dubey","Fast Bowler","India",false,30,"U","KKR",0,0,0,0,"0/0","KKR replacement. Mumbai domestic pacer."),
  Bo("p306","Zak Foulkes","Fast Bowler","England",true,30,"U","CSK",8,10,27.0,9.3,"2/18","CSK young ENG pacer. County circuit excels."),
  A("p307","Akeal Hosein","West Indies",true,30,"U","CSK",28,142,19.8,124.5,16,9.0,"CSK WI left-arm spin. Smart+bat. ₹2Cr."),
  Bo("p308","Arjun Tendulkar","Fast Bowler","India",false,30,"U","LSG",15,16,27.8,9.3,"2/17","LSG. Left-arm seam. Sachin's son. Finding his feet."),
  Bo("p311","Ishant Sharma","Fast Bowler","India",false,30,"U","GT",40,38,28.5,9.0,"3/19","GT India legend tall seamer. Veteran."),
  Bo("p319","Adam Zampa","Leg Spinner","Australia",true,30,"U","RR",22,24,24.5,8.3,"3/18","RR leg-spin. T20I regular. Smart."),
  B("p339","Manish Pandey","India",false,30,"U","KKR",170,3787,28.5,122.5,25,"KKR experienced batter. IPL veteran."),

  // ══ 26 ADDITIONAL UNIQUE VERIFIED IPL 2026 PLAYERS ══
  Bo("p340","Baba Aparajith","Off Spinner","India",false,50,"D","CSK",28,22,27.5,8.4,"3/16","CSK Tamil Nadu off-spin all-rounder. Compact bat."),
  B("p341","Vivrant Sharma","India",false,50,"D","SRH",18,412,28.5,155.3,3,"SRH UP explosive opener. Big talent. Young gun."),
  Bo("p342","Simarjeet Singh","Fast Bowler","India",false,50,"D","DC",18,22,27.0,9.4,"3/23","DC Delhi pacer. Good pace+movement."),
  W("p343","Wriddhiman Saha","India",false,50,"D","GT",162,2427,27.8,126.5,15,"GT veteran WK. 162 matches. Safe gloves."),
  Bo("p344","Mohit Sharma","Fast Bowler","India",false,50,"D","GT",89,96,27.0,8.8,"4/16","GT experienced change-up bowler. Clever."),
  B("p345","Piyush Chawla","India",false,50,"D","MI",192,96,26.5,8.2,"4/17","MI leg-spinner. 192 IPL matches — most ever!"),
  Bo("p346","Shams Mulani","Left-Arm Spinner","India",false,30,"U","MI",12,14,27.0,8.6,"2/16","MI Mumbai left-arm spinner. Good economy."),
  B("p347","Priyank Panchal","India",false,30,"U","GT",8,134,22.8,138.5,1,"GT Gujarat opening bat. Domestic stalwart."),
  Bo("p348","Himanshu Sharma","Fast Bowler","India",false,30,"U","DC",6,8,26.5,9.4,"2/18","DC Rajasthan youngster. Developing pacer."),
  B("p349","Ripal Patel","India",false,30,"U","GT",6,98,22.4,148.5,1,"GT Gujarat hard-hitting middle-order bat."),
  Bo("p350","Lakshmi Ratan Shukla","Off Spinner","India",false,30,"U","KKR",24,18,28.0,8.6,"2/16","KKR Bengal off-spinner. Smart lines. Veteran."),
  W("p351","Kusal Perera","Sri Lanka",true,50,"D","RCB",48,982,26.8,148.3,6,"RCB explosive SL opener. WC winner 2014."),
  Bo("p352","Tim Southee","Fast Bowler","New Zealand",true,50,"D","RCB",28,32,26.4,8.9,"3/21","RCB NZ captain. Experienced seam. Smart."),
  B("p353","Suyash Prabhudessai","India",false,30,"U","RCB",14,214,23.5,149.5,1,"RCB Goa batter. Hard-hitting shots. Growing."),
  Bo("p354","Parth Sahani","Fast Bowler","India",false,30,"U","DC",8,10,26.0,9.5,"2/17","DC Bihar youngster. Raw pace talent."),
  Bo("p355","Amit Mishra","Leg Spinner","India",false,30,"U","DC",171,166,24.3,7.8,"4/13","DC leg-spinner. 166 IPL wickets. Craft still sharp."),
  Bo("p356","Mayank Dagar","Left-Arm Spinner","India",false,30,"U","SRH",14,16,27.5,8.4,"2/16","SRH left-arm spin. Haryana domestic star."),
  W("p357","Kona Bharat","India",false,30,"U","RR",14,187,23.4,138.5,1,"RR Andhra wicket-keeper. Solid glovework+bat."),
  B("p358","Shivam Mavi","India",false,50,"D","GT",42,32,28.5,9.4,"4/28","GT Bengal pacer. Decent pace+variation."),
  Bo("p359","Kulwant Khejroliya","Fast Bowler","India",false,30,"U","RCB",22,22,28.5,9.4,"3/23","RCB left-arm seamer. Delhi domestic standout."),
  B("p360","Eknath Kerkar","India",false,30,"U","RCB",6,89,21.5,152.3,1,"RCB Goa youngster. Hard-hitting middle-order."),
  Bo("p361","Darshan Nalkande","Fast Bowler","India",false,30,"U","GT",14,16,27.5,9.3,"2/19","GT Maharashtra pacer. Good pace control."),
  Bo("p362","Arzan Nagwaswalla","Fast Bowler","India",false,30,"U","DC",12,14,27.0,9.3,"2/19","DC Gujarat left-arm seamer. Skillful bowler."),
  B("p363","Sanjay Yadav","India",false,30,"U","KKR",10,142,22.5,158.3,1,"KKR MP attacking batter. Emerging talent."),
  Bo("p364","Shubham Khajuria","Fast Bowler","India",false,30,"U","LSG",8,9,27.5,9.5,"2/18","LSG J&K pacer. Good pace. Domestic standout."),
  B("p365","Ravi Teja","India",false,30,"U","SRH",6,89,21.5,158.5,1,"SRH Andhra explosive finisher. Hard-hitter."),


];

const _seen=new Set();
const ALL=PLAYERS.filter(p=>{if(_seen.has(p.id))return false;_seen.add(p.id);return true;});
const CC={M:"#FFD700",A:"#C084FC",B:"#F97316",C:"#9CA3AF",D:"#6B7280",U:"#374151"};
const CL={M:"MARQUEE",A:"ELITE-A",B:"PREMIUM",C:"STANDARD",D:"VALUE",U:"UNCAPPED"};

// ── BUDGET STRATEGIES ────────────────────────────────────────────────────────
const BS={
  star:  {label:"⭐ Star Hunter",   desc:"Max 28% on marquee. Go big on 2-3 legends.",  mp:{M:.28,A:.14,B:.08,C:.04,D:.02,U:.01},res:.15},
  bal:   {label:"⚖️ Balanced",      desc:"Even spread. Max 18% per player. Build depth.",mp:{M:.18,A:.12,B:.08,C:.05,D:.03,U:.015},res:.22},
  value: {label:"🔬 Value Hunter",  desc:"Analytics. Max 14%. Find hidden gems.",        mp:{M:.14,A:.10,B:.08,C:.06,D:.04,U:.02},res:.30},
  allout:{label:"🔥 All-Out Attack",desc:"Max 24%. Aggressive. Spend early and fast.",   mp:{M:.24,A:.16,B:.10,C:.06,D:.03,U:.015},res:.12},
};

// ── CSS ──────────────────────────────────────────────────────────────────────
const CSS=`
@import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Rajdhani:wght@400;600;700&display=swap');
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}
/* Prevent text zoom on orientation change */
@media screen and (orientation:landscape){.home,.setup,.lobby,.rscreen{min-height:auto;padding-top:max(env(safe-area-inset-top,0px),1rem);}}
:root{--g:#FFD700;--bg:#07070f;--s1:rgba(255,255,255,.025);--b1:rgba(255,255,255,.06);}
html{-webkit-text-size-adjust:100%;height:-webkit-fill-available;}
body{height:-webkit-fill-available;overscroll-behavior:none;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;overflow:hidden;}
::-webkit-scrollbar{width:4px;height:4px;}::-webkit-scrollbar-thumb{background:rgba(255,215,0,.2);border-radius:3px;}
.app{background:var(--bg);color:#F0F0F0;font-family:'Rajdhani',sans-serif;}
.home{height:100vh;height:-webkit-fill-available;overflow-y:auto;-webkit-overflow-scrolling:touch;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:max(env(safe-area-inset-top,0px),2rem) 1.25rem max(env(safe-area-inset-bottom,0px),2rem);
  background:radial-gradient(ellipse 90% 65% at 50% -5%,#1e0845 0%,var(--bg) 65%);}
.logo{font-family:'Bebas Neue',sans-serif;font-size:clamp(3.5rem,10vw,6rem);letter-spacing:6px;
  background:linear-gradient(135deg,#FFD700,#FF6B00,#FFD700);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;
  animation:glow 2.5s ease-in-out infinite;}
.logo-sub{color:#374151;font-size:.68rem;letter-spacing:5px;font-weight:700;margin-top:-6px;margin-bottom:1.75rem;text-align:center;}
.mcards{display:flex;flex-direction:column;gap:.85rem;width:100%;max-width:420px;margin-bottom:1.5rem;}
@media(min-width:540px){.mcards{flex-direction:row;max-width:740px;}}
.mc{flex:1;background:var(--s1);border:1.5px solid var(--b1);border-radius:18px;padding:1.5rem;cursor:pointer;transition:all .25s;text-align:center;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}
.mc:hover,.mc.act{border-color:rgba(255,215,0,.4);background:rgba(255,215,0,.06);transform:translateY(-3px);}
.mi{font-size:2.8rem;margin-bottom:8px;}.mt{font-family:'Bebas Neue',sans-serif;font-size:1.55rem;color:var(--g);letter-spacing:3px;}
.md{color:#6B7280;font-size:.82rem;font-weight:600;margin-top:3px;}
.ib{background:var(--s1);border:1px solid var(--b1);border-radius:16px;padding:1.75rem;width:100%;max-width:420px;}
.lbl{color:#6B7280;font-size:.65rem;letter-spacing:3px;font-weight:700;margin-bottom:7px;}
input.tf{width:100%;background:rgba(255,255,255,.06);border:1.5px solid var(--b1);border-radius:10px;padding:12px 15px;color:#F0F0F0;-webkit-appearance:none;font-size:16px;-webkit-user-select:text!important;user-select:text!important;
  font-family:'Rajdhani',sans-serif;font-size:1.02rem;font-weight:600;outline:none;transition:border .2s;}
input.tf:focus{border-color:var(--g);}input.tf::placeholder{color:#1F2937;}
input.cf{letter-spacing:7px;font-family:'Bebas Neue',sans-serif;font-size:1.8rem;text-align:center;}
.dv{display:flex;align-items:center;gap:10px;color:#1F2937;margin:.85rem 0;font-size:.7rem;font-weight:700;letter-spacing:2px;}
.dv::before,.dv::after{content:'';flex:1;height:1px;background:var(--b1);}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;border:none;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;
  font-family:'Rajdhani',sans-serif;font-weight:700;letter-spacing:1.5px;transition:all .15s;text-transform:uppercase;border-radius:10px;}
.bf{width:100%;padding:13px;font-size:1rem;}
.bs{padding:5px 12px;font-size:.8rem;border-radius:7px;}
.bsm{padding:4px 9px;font-size:.72rem;border-radius:6px;}
.bg{background:linear-gradient(135deg,#FFD700,#FF7A00);color:#000;box-shadow:0 4px 20px rgba(255,140,0,.2);}
.bg:hover:not(:disabled){transform:translateY(-2px);box-shadow:0 8px 28px rgba(255,140,0,.4);}
.bo{background:transparent;color:var(--g);border:1.5px solid rgba(255,215,0,.3);}
.bo:hover:not(:disabled){background:rgba(255,215,0,.07);}
.br{background:#DC2626;color:#fff;}.br:hover:not(:disabled){background:#B91C1C;}
.bbl{background:rgba(99,102,241,.12);color:#818CF8;border:1.5px solid rgba(99,102,241,.2);}
.bbl:hover:not(:disabled){background:rgba(99,102,241,.22);}
.bp{background:rgba(168,85,247,.12);color:#C084FC;border:1.5px solid rgba(168,85,247,.22);}
.bp:hover:not(:disabled){background:rgba(168,85,247,.22);}
.btn:disabled{opacity:.22;cursor:not-allowed!important;transform:none!important;}
.err{color:#F87171;font-size:.83rem;margin-top:9px;text-align:center;font-weight:600;}
.setup{height:100vh;height:-webkit-fill-available;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:max(env(safe-area-inset-top,0px),1.5rem) 1.5rem max(env(safe-area-inset-bottom,0px),3rem);background:radial-gradient(ellipse 80% 55% at 50% -10%,#1a0840 0%,var(--bg) 70%);box-sizing:border-box;}
.st{font-family:'Bebas Neue',sans-serif;font-size:1.35rem;color:var(--g);letter-spacing:3px;margin-bottom:10px;}
.tgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px;}
.tc{border-radius:12px;padding:12px 8px;cursor:pointer;border:2px solid rgba(255,255,255,.05);transition:all .2s;
  display:flex;flex-direction:column;align-items:center;gap:4px;min-height:82px;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}
.tc:hover{transform:translateY(-3px);border-color:rgba(255,255,255,.2);}
.ta{font-family:'Bebas Neue',sans-serif;font-size:2rem;}.tn{font-size:.66rem;font-weight:600;text-align:center;color:#4B5563;}
.cgrd{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:.75rem;margin-bottom:1.5rem;}
.cc{background:var(--s1);border:2px solid var(--b1);border-radius:14px;padding:1rem;cursor:pointer;transition:all .2s;}
.cc:hover,.cc.act{border-color:rgba(255,215,0,.4);background:rgba(255,215,0,.05);}
.ccl{font-family:'Bebas Neue',sans-serif;font-size:1.1rem;letter-spacing:2px;color:var(--g);margin-bottom:4px;}
.ccd{font-size:.72rem;color:#4B5563;font-weight:600;line-height:1.4;}
.lobby{height:100vh;height:-webkit-fill-available;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:max(env(safe-area-inset-top,0px),1.5rem) 1.5rem max(env(safe-area-inset-bottom,0px),3rem);background:radial-gradient(ellipse 80% 55% at 50% -10%,#1a0840 0%,var(--bg) 70%);box-sizing:border-box;}
.lhdr{display:flex;align-items:center;justify-content:space-between;margin-bottom:1.5rem;flex-wrap:wrap;gap:10px;}
.rc{display:flex;align-items:center;gap:12px;background:rgba(255,215,0,.05);border:1px solid rgba(255,215,0,.18);border-radius:12px;padding:8px 16px;cursor:pointer;}
.rclbl{color:#374151;font-size:.58rem;letter-spacing:3px;font-weight:700;}
.rcval{font-family:'Bebas Neue',sans-serif;font-size:1.85rem;color:var(--g);letter-spacing:5px;}
.pr{display:flex;align-items:center;gap:9px;background:var(--s1);border:1px solid rgba(255,255,255,.04);border-radius:8px;padding:7px 11px;margin-bottom:5px;}
.dot{width:8px;height:8px;border-radius:50%;flex-shrink:0;}
.lcols{display:grid;grid-template-columns:1fr 285px;gap:1.5rem;align-items:start;}
@media(max-width:700px){.lcols{grid-template-columns:1fr;}}
.note{background:rgba(255,215,0,.04);border:1px solid rgba(255,215,0,.1);border-radius:10px;padding:11px 13px;font-size:.78rem;color:#9CA3AF;margin-top:11px;}
.notet{font-weight:700;color:var(--g);margin-bottom:4px;font-size:.84rem;}
.asc{height:100vh;height:-webkit-fill-available;background:var(--bg);overflow-y:auto;-webkit-overflow-scrolling:touch;display:flex;flex-direction:column;}
.topbar{position:sticky;top:0;z-index:50;display:flex;align-items:center;justify-content:space-between;padding:max(env(safe-area-inset-top,0px),7px) 12px 7px;
  background:rgba(0,0,0,.7);border-bottom:1px solid rgba(255,255,255,.05);flex-wrap:wrap;gap:6px;flex-shrink:0;}
.tl,.tr{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
.bud{background:rgba(74,222,128,.09);border:1px solid rgba(74,222,128,.2);border-radius:7px;padding:3px 8px;font-weight:700;color:#4ADE80;font-size:.84rem;}
.bow{background:rgba(59,130,246,.1);border:1px solid rgba(59,130,246,.2);border-radius:6px;padding:2px 8px;font-size:.72rem;font-weight:700;color:#60A5FA;}
.bctr{background:rgba(255,255,255,.05);border-radius:6px;padding:2px 8px;font-size:.72rem;font-weight:700;color:#6B7280;}
.pbr{height:3px;background:rgba(255,255,255,.03);position:sticky;top:calc(max(env(safe-area-inset-top,0px),0px) + 50px);z-index:49;flex-shrink:0;}
.pbf{height:100%;background:linear-gradient(90deg,#FFD700,#FF5500);transition:width .5s;}
.agrid{flex:1;display:flex;flex-direction:column;}
.lp{padding:1rem;display:flex;flex-direction:column;align-items:center;gap:.7rem;border-bottom:1px solid rgba(255,255,255,.08);}
.pav{width:80px;height:80px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:2.2rem;border:3px solid;flex-shrink:0;}
.pbn{font-family:'Bebas Neue',sans-serif;font-size:1.6rem;text-align:center;letter-spacing:2px;line-height:1.1;}
.cpill{padding:2px 9px;border-radius:20px;font-size:.6rem;font-weight:700;letter-spacing:2px;}
.chips{display:flex;gap:5px;flex-wrap:wrap;justify-content:center;}
.chip{padding:2px 7px;border-radius:6px;font-size:.72rem;font-weight:600;background:rgba(255,255,255,.05);color:#6B7280;}
.chip-ov{background:rgba(59,130,246,.1);color:#60A5FA;border:1px solid rgba(59,130,246,.2);}
.sbox{width:100%;background:var(--s1);border:1px solid var(--b1);border-radius:10px;padding:9px 11px;}
.sgrid{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:5px;}
.si{text-align:center;}.sv{font-family:'Bebas Neue',sans-serif;font-size:1.1rem;color:var(--g);line-height:1;}
.sl{font-size:.58rem;color:#4B5563;font-weight:700;letter-spacing:1px;}
.sdesc{margin-top:6px;font-size:.67rem;color:#374151;line-height:1.4;}
.mp{padding:1rem;display:flex;flex-direction:column;align-items:center;gap:.7rem;border-bottom:1px solid rgba(255,255,255,.08);}
.bl{font-size:.62rem;letter-spacing:3px;color:#374151;font-weight:700;}
.ba{font-family:'Bebas Neue',sans-serif;font-size:clamp(1.8rem,4vw,3.2rem);color:var(--g);line-height:1;}
.lbox{text-align:center;padding:5px 12px;border-radius:10px;background:var(--s1);border:1px solid var(--b1);min-width:160px;}
.bidzone{width:100%;max-width:360px;}
.clmbtn{width:100%;padding:16px;border-radius:12px;border:none;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;
  background:linear-gradient(135deg,#22C55E,#16A34A);color:#fff;font-family:'Rajdhani',sans-serif;
  font-size:1.05rem;font-weight:700;letter-spacing:1px;transition:all .15s;margin-bottom:6px;}
.clmbtn:hover:not(:disabled){transform:translateY(-2px);box-shadow:0 6px 20px rgba(34,197,94,.35);}
.clmbtn:disabled{opacity:.2;cursor:not-allowed;transform:none;}
.incgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;}
.incbtn{padding:11px 4px;border-radius:9px;border:1.5px solid;cursor:pointer;font-family:'Rajdhani',sans-serif;touch-action:manipulation;-webkit-tap-highlight-color:transparent;
  font-size:.85rem;font-weight:700;transition:all .15s;text-align:center;background:transparent;}
.incbtn:hover:not(:disabled){transform:scale(1.06);}
.incbtn:disabled{opacity:.14;cursor:not-allowed;transform:none;}
.wtag{color:#4ADE80;font-weight:700;font-size:.82rem;letter-spacing:1px;animation:pulse 1s infinite;}
.aifeed{max-height:60px;overflow:hidden;width:100%;max-width:280px;}
.aif{font-size:.72rem;padding:1px 0;animation:sfade .3s ease;}
.sqwrap{width:100%;max-width:360px;}
.sqlist{height:160px;overflow-y:auto;border:1px solid var(--b1);border-radius:8px;padding:3px 5px;scrollbar-width:thin;-webkit-overflow-scrolling:touch;}
.smi{display:flex;justify-content:space-between;align-items:center;font-size:.73rem;padding:3px 1px;border-bottom:1px solid rgba(255,255,255,.04);}
.smi:last-child{border-bottom:none;}
.rp{padding:1rem;padding-bottom:max(env(safe-area-inset-bottom,0px),4rem);}
.brow{margin-bottom:8px;}
.brt{display:flex;justify-content:space-between;font-size:.7rem;margin-bottom:2px;}
.bbar{height:4px;background:rgba(255,255,255,.04);border-radius:2px;}
.bfil{height:100%;border-radius:2px;transition:width .4s;}
.tw{position:relative;width:68px;height:68px;flex-shrink:0;}
.tnum{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-family:'Bebas Neue',sans-serif;font-size:1.75rem;}
.sqbg{position:fixed;inset:0;background:rgba(0,0,0,.9);backdrop-filter:blur(8px);z-index:300;overflow-y:scroll;-webkit-overflow-scrolling:touch;padding:max(env(safe-area-inset-top,0px),1rem) 1rem max(env(safe-area-inset-bottom,0px),3rem);}
.sqin{max-width:1100px;width:100%;margin:0 auto;}
.sqhdr{display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;}
.sqgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(195px,1fr));gap:.8rem;}
.sqcard{background:var(--s1);border:1px solid var(--b1);border-radius:12px;padding:11px;}
.sqp{display:flex;justify-content:space-between;align-items:center;font-size:.73rem;padding:3px 0;border-bottom:1px solid rgba(255,255,255,.04);}
.sqp:last-child{border-bottom:none;}
.ov{position:fixed;inset:0;background:rgba(0,0,0,.88);backdrop-filter:blur(14px);display:flex;align-items:center;justify-content:center;z-index:200;padding:max(env(safe-area-inset-top,0px),1rem) 1rem max(env(safe-area-inset-bottom,0px),1rem);}
.ovc{background:linear-gradient(135deg,#110926,#0a0a1a);border-radius:20px;padding:2rem 1.8rem;text-align:center;max-width:360px;width:100%;animation:popin .3s cubic-bezier(.34,1.56,.64,1);}
.sold-t{font-family:'Bebas Neue',sans-serif;font-size:4.5rem;color:var(--g);letter-spacing:8px;line-height:1;}
.unsold-t{font-family:'Bebas Neue',sans-serif;font-size:4rem;color:#EF4444;letter-spacing:5px;line-height:1;}
.rtr{height:100vh;height:-webkit-fill-available;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:max(env(safe-area-inset-top,0px),1.5rem) 1.5rem max(env(safe-area-inset-bottom,0px),3rem);background:radial-gradient(ellipse 80% 55% at 50% -10%,#0c2040 0%,var(--bg) 70%);box-sizing:border-box;}
.rtrgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:.7rem;max-height:55vh;overflow-y:auto;border:1px solid var(--b1);border-radius:12px;padding:.85rem;-webkit-overflow-scrolling:touch;}
.rtritem{background:var(--s1);border:2px solid var(--b1);border-radius:10px;padding:9px 11px;cursor:pointer;transition:all .2s;display:flex;justify-content:space-between;align-items:center;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}
.rtritem:hover{border-color:rgba(255,215,0,.3);}
.rtritem.sel{border-color:#4ADE80;background:rgba(74,222,128,.06);}
.cfd{background:rgba(15,10,30,.98);border:1px solid rgba(255,100,100,.3);border-radius:16px;padding:1.5rem;text-align:center;max-width:300px;width:100%;}
.rscreen{height:100vh;height:-webkit-fill-available;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:max(env(safe-area-inset-top,0px),2rem) 1.5rem max(env(safe-area-inset-bottom,0px),4rem);background:radial-gradient(ellipse 80% 55% at 50% -10%,#1a0840 0%,var(--bg) 70%);box-sizing:border-box;}
.rsgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:1rem;margin-top:1.2rem;}
.sc{background:var(--s1);border-radius:14px;padding:1.1rem;border:1px solid var(--b1);}
.scp{display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid rgba(255,255,255,.04);font-size:.75rem;}
.scp:last-child{border-bottom:none;}
.pcard{background:rgba(255,215,0,.04);border:1px solid rgba(255,215,0,.15);border-radius:12px;padding:1.2rem;margin-top:1.5rem;}
.pbg{height:8px;background:rgba(255,255,255,.06);border-radius:4px;overflow:hidden;margin-top:4px;}
.pbfil{height:100%;border-radius:4px;transition:width 1s ease;}
.toast{position:fixed;bottom:max(env(safe-area-inset-bottom,0px),3rem);left:50%;transform:translateX(-50%);background:rgba(255,215,0,.1);border:1px solid rgba(255,215,0,.28);
  color:var(--g);padding:7px 20px;border-radius:100px;font-weight:700;font-size:.9rem;z-index:400;white-space:nowrap;animation:tin .3s ease;pointer-events:none;}
@keyframes glow{0%,100%{filter:drop-shadow(0 0 14px rgba(255,165,0,.45));}50%{filter:drop-shadow(0 0 30px rgba(255,165,0,.85));}}
@keyframes popin{from{transform:scale(.4);opacity:0;}to{transform:scale(1);opacity:1;}}
@keyframes tin{from{opacity:0;transform:translate(-50%,14px);}to{opacity:1;transform:translate(-50%,0);}}
@keyframes sfade{from{opacity:0;transform:translateY(-5px);}to{opacity:1;transform:translateY(0);}}
@keyframes pulse{0%,100%{opacity:1;}50%{opacity:.6;}}
`;

// ── MAIN ─────────────────────────────────────────────────────────────────────
export default function IPLAuction(){
  const [uid]   =useState(()=>genId());
  const [sc,    setSc]   =useState("home");
  const [mode,  setMode] =useState(null);
  const [name,  setName] =useState("");
  const [code,  setCode] =useState("");
  const [err,   setErr]  =useState("");
  const [busy,  setBusy] =useState(false);
  const [toast, setToast]=useState("");
  const [showSq,setShowSq]=useState(false);
  const [showECf,setShowECf]=useState(false);
  const [copied,setCopied]=useState(false);
  const [tid,   setTid]  =useState(null);   // my team id
  const [bstyle,setBstyle]=useState("bal"); // budget style
  const [sg,    setSg]   =useState(null);   // solo game
  const [rcode, setRcode]=useState("");
  const [rdata, setRdata]=useState(null);
  const [rtrSel,setRtrSel]=useState([]);
  const [tLeft, setTLeft]=useState(0);
  const timerR=useRef(null),aiR=useRef(null),pollR=useRef(null);

  const toast_=useCallback(msg=>{setToast(msg);setTimeout(()=>setToast(""),2500);},[]);
  // iOS keyboard dismiss on background tap
  const dismissKbd=()=>{
    const el=document.activeElement;
    if(el&&(el.tagName==="INPUT"||el.tagName==="TEXTAREA")){el.blur();}
  };
  const myTeam=TEAMS.find(t=>t.id===(mode==="solo"?tid:(rdata?.participants?.[uid]?.team||null)));
  const isHost=rdata?.hostId===uid;
  const meD=rdata?.participants?.[uid];
  const auc=rdata?.auction;
  const myBS=BS[bstyle]||BS.bal;

  // ── TRI-MODE ROOM STORAGE ──────────────────────────────────────────────────
  // Priority 1: window.storage  → running inside Claude artifact (works now)
  // Priority 2: JSONBin.io API  → real cross-device multiplayer (set JBIN_KEY)
  // Priority 3: localStorage    → same-device only fallback
  async function ldRoom(c){
    try{
      // In-memory is always most up-to-date (updated by svRoom every time)
      if(window.__iplRooms&&window.__iplRooms[c]) return window.__iplRooms[c];
      if(inClaude()){
        const r=await window.storage.get("ipl9:"+c,true);
        return r?safeJSON(r.value):null;
      }
      if(hasJBin()) return await jbinRead(c);
      try{
        const v=localStorage.getItem("ipl9_room_"+c);
        return v?safeJSON(v):null;
      }catch{}
      return null;
    }catch{return null;}
  }
  async function svRoom(c,d){
    // Always update in-memory immediately (instant, never fails)
    window.__iplRooms=window.__iplRooms||{};
    window.__iplRooms[c]=d;
    // Then persist to backing store
    try{
      if(inClaude()){
        await window.storage.set("ipl9:"+c,JSON.stringify(d),true);
        return;
      }
      if(hasJBin()){ await jbinWrite(c,d); return; }
      try{ localStorage.setItem("ipl9_room_"+c,JSON.stringify(d)); }catch{}
    }catch{}
  }
  // Create room: returns code (bin ID for JSONBin, random for others)
  async function mkRoom(data){
    const c=genCode();
    if(inClaude()){
      try{ await window.storage.set("ipl9:"+c,JSON.stringify(data),true); }catch{}
      return c;
    }
    if(hasJBin()){
      try{
        const id=await jbinCreate(data);
        if(id) return id;
      }catch{}
    }
    // Always works: in-memory + try localStorage as bonus
    window.__iplRooms=window.__iplRooms||{};
    window.__iplRooms[c]=JSON.parse(JSON.stringify(data));
    try{ localStorage.setItem("ipl9_room_"+c,JSON.stringify(data)); }catch{}
    return c;
  }

  useEffect(()=>{
    if(!rcode)return;
    const f=async()=>{const d=await ldRoom(rcode);if(d)setRdata(p=>JSON.stringify(p)!==JSON.stringify(d)?d:p);};
    f();pollR.current=setInterval(f,2000);return()=>clearInterval(pollR.current);
  },[rcode]);
  useEffect(()=>{
    if(!rdata)return;
    if(rdata.status==="auction"&&sc==="lobby")setSc("auction");
    if(rdata.status==="finished"&&sc!=="results")setSc("results");
  },[rdata?.status]);

  const aEnd=mode==="solo"?(sg?.timerEnd||null):(auc?.timerEnd||null);
  const aSt=mode==="solo"?(sg?.status||null):(auc?.status||null);
  useEffect(()=>{
    clearInterval(timerR.current);
    if(!aEnd||aSt!=="bidding"){setTLeft(0);return;}
    const t=()=>setTLeft(Math.max(0,Math.ceil(((aEnd||0)-Date.now())/1000)));
    t();timerR.current=setInterval(t,250);return()=>clearInterval(timerR.current);
  },[aEnd,aSt]);

  // AI tick
  useEffect(()=>{
    if(mode!=="solo"||!sg||sg.status!=="bidding")return;
    const sched=()=>{
      aiR.current=setTimeout(()=>{
        setSg(prev=>{
          if(!prev||prev.status!=="bidding"||Date.now()>=prev.timerEnd)return prev;
          const cur=prev.currentIndex<prev.playerQueue.length?ALL.find(p=>p.id===prev.playerQueue[prev.currentIndex]):null;
          if(!cur)return prev;
          const playersLeft=prev.playerQueue.length-prev.currentIndex-1;
          const elig=prev.aiTeams.filter(ai=>{
            if(ai.id===prev.leaderId)return false;
            const d=aiDecide(ai.id,cur,ai.squad,ai.budget,prev.currentBid,playersLeft);
            if(!d.bid)return false;
            const nb=prev.currentBid+aiInc(prev.currentBid);
            return d.max>=nb&&nb<=ai.budget;
          });
          if(!elig.length)return prev;
          const bidder=elig[Math.floor(Math.random()*elig.length)];
          const inc=Math.max(10,aiInc(prev.currentBid)),nb=prev.currentBid+inc;
          if(nb>bidder.budget)return prev;
          const nt=Math.max(prev.timerEnd,Date.now()+T_AI*1000);
          const bt=TEAMS.find(t=>t.id===bidder.id);
          const feed=[{t:(bt?.abbr||bidder.id)+" "+fmt(nb)},...(prev.aiFeed||[])].slice(0,4);
          return{...prev,currentBid:nb,leaderId:bidder.id,leaderName:bt?.abbr||bidder.id,timerEnd:nt,aiFeed:feed};
        });
        sched();
      },800+Math.random()*1500);
    };
    sched();return()=>clearTimeout(aiR.current);
  },[sg?.status,sg?.timerEnd,mode]);

  // Solo auto-finalize
  useEffect(()=>{
    if(mode!=="solo"||!sg||sg.status!=="bidding"||tLeft!==0)return;
    setSg(prev=>{
      if(!prev||prev.status!=="bidding"||prev.timerEnd>Date.now())return prev;
      const cur=prev.currentIndex<prev.playerQueue.length?ALL.find(p=>p.id===prev.playerQueue[prev.currentIndex]):null;
      if(!cur)return prev;
      if(prev.leaderId){
        const isMe=prev.leaderId===tid;
        const nai=prev.aiTeams.map(ai=>ai.id!==prev.leaderId?ai:{...ai,budget:Math.max(0,ai.budget-prev.currentBid),squad:[...ai.squad,{...cur,soldPrice:prev.currentBid}]});
        return{...prev,status:"sold",
          lastSold:{playerName:cur.name,winnerTeamId:prev.leaderId,winnerName:prev.leaderName,price:prev.currentBid,isUser:isMe},
          aiTeams:nai,userBudget:isMe?Math.max(0,prev.userBudget-prev.currentBid):prev.userBudget,
          userSquad:isMe?[...prev.userSquad,{...cur,soldPrice:prev.currentBid}]:prev.userSquad};
      }
      return{...prev,status:"unsold",lastSold:null,unsold:[...(prev.unsold||[]),cur.id]};
    });
  },[tLeft,mode,sg?.status]);

  // Multi host finalize
  useEffect(()=>{
    if(mode!=="multi"||!isHost||tLeft!==0||!auc||auc.status!=="bidding")return;
    const run=async()=>{
      const f=await ldRoom(rcode);
      if(!f||f.auction.status!=="bidding"||f.auction.timerEnd>Date.now())return;
      const u={...f,participants:{...f.participants}};
      if(f.auction.currentBidder){
        const wid=f.auction.currentBidder,price=f.auction.currentBid;
        const player=ALL.find(p=>p.id===f.auction.playerQueue[f.auction.currentIndex]);
        u.participants[wid]={...u.participants[wid],budget:Math.max(0,u.participants[wid].budget-price),
          squad:[...(u.participants[wid].squad||[]),{...player,soldPrice:price}]};
        u.auction={...f.auction,status:"sold",lastSold:{playerName:player.name,winnerTeamId:u.participants[wid].team,winnerName:u.participants[wid].name,price}};
      }else u.auction={...f.auction,status:"unsold"};
      await svRoom(rcode,u);setRdata(u);
    };
    setTimeout(run,400);
  },[tLeft,isHost,auc?.status,mode]);

  // ── ACTIONS ──────────────────────────────────────────────────────────────
  async function createRoom(){
    const safeName=sanitize(name);
    if(!safeName){setErr("Enter your name");return;}
    setBusy(true);setErr("");
    try{
      const data={hostId:uid,status:"lobby",
        participants:{[uid]:{id:uid,name:safeName,team:"",budget:BUDGET,squad:[]}},
        auction:null};
      const c=await mkRoom(data);
      if(!c)throw new Error("no code");
      data.code=c;
      setRcode(c);setRdata(data);setSc("lobby");
    }catch(e){
      setErr("Could not create room – try again");
    }finally{
      setBusy(false);
    }
  }
  async function joinRoom(){
    if(!name.trim()){setErr("Enter name");return;}
    if(!code.trim()){setErr("Enter code");return;}
    setBusy(true);setErr("");
    const c=sanitizeCode(code),d=await ldRoom(c);
    if(!d){setErr("Room not found");setBusy(false);return;}
    if(d.status!=="lobby"){setErr("Auction started");setBusy(false);return;}
    if(!d.participants[uid])d.participants[uid]={id:uid,name:name.trim(),team:"",budget:BUDGET,squad:[]};
    await svRoom(c,d);setRcode(c);setRdata(d);setSc("lobby");setBusy(false);
  }
  async function pickTeamMulti(t){
    const taken=Object.values(rdata.participants).some(p=>p.id!==uid&&p.team===t);
    if(taken){toast_("⚠️ Taken!");return;}
    const u={...rdata,participants:{...rdata.participants,[uid]:{...rdata.participants[uid],team:t}}};
    await svRoom(rcode,u);setRdata(u);
  }
  async function startMulti(){
    if(!isHost)return;
    const ps=Object.values(rdata.participants);
    if(ps.length<2){setErr("Need 2+ players");return;}
    if(ps.some(p=>!p.team)){setErr("All must pick teams");return;}
    const q=shuffle(ALL.map(p=>p.id)),fp=ALL.find(p=>p.id===q[0]);
    const u={...rdata,status:"auction",auction:{playerQueue:q,currentIndex:0,currentBid:fp?.base||30,currentBidder:null,timerEnd:null,status:"waiting",lastSold:null}};
    await svRoom(rcode,u);setRdata(u);setSc("auction");
  }
  async function startBidMulti(){
    if(!isHost||!auc)return;
    const cur=ALL.find(p=>p.id===auc.playerQueue[auc.currentIndex]);
    const u={...rdata,auction:{...auc,status:"bidding",timerEnd:Date.now()+T_MAIN*1000,currentBid:cur?.base||30,currentBidder:null}};
    await svRoom(rcode,u);setRdata(u);
  }
  async function claimMulti(){
    if(!auc||auc.status!=="bidding")return;
    const f=await ldRoom(rcode);
    if(!f||f.auction.currentBidder)return;
    const sq=f.participants[uid]?.squad||[];
    if(sq.length>=MAX_SQUAD){toast_("⛔ Squad full!");return;}
    const cp=ALL.find(p=>p.id===f.auction.playerQueue[f.auction.currentIndex]);
    if(cp?.isOverseas&&getOC(sq)>=MAX_OV){toast_("⛔ Overseas limit!");return;}
    if(f.auction.currentBid>(f.participants[uid]?.budget||0)){toast_("❌ Not enough budget");return;}
    f.auction={...f.auction,currentBidder:uid,timerEnd:Math.max(f.auction.timerEnd||0,Date.now()+T_USR*1000)};
    await svRoom(rcode,f);setRdata(f);toast_("📍 Claimed at base!");
  }
  async function bidMulti(inc){
    if(!auc||auc.status!=="bidding")return;
    const f=await ldRoom(rcode);
    if(!f||f.auction.status!=="bidding"){toast_("⏱️ Closed");return;}
    const nb=f.auction.currentBid+inc,mb=f.participants[uid]?.budget||0;
    if(nb>mb){toast_("❌ Budget: "+fmt(mb));return;}
    const sq=f.participants[uid]?.squad||[];
    if(sq.length>=MAX_SQUAD){toast_("⛔ Squad full!");return;}
    const cp=ALL.find(p=>p.id===f.auction.playerQueue[f.auction.currentIndex]);
    if(cp?.isOverseas&&getOC(sq)>=MAX_OV){toast_("⛔ Overseas limit!");return;}
    const mm=myBS.mp[cp?.cat||"U"]*BUDGET;
    if(nb>mm)toast_("⚠️ Over your strategy cap!");
    f.auction={...f.auction,currentBid:nb,currentBidder:uid,timerEnd:Math.max(f.auction.timerEnd||0,Date.now()+T_USR*1000)};
    await svRoom(rcode,f);setRdata(f);toast_("🔥 "+fmt(nb));
  }
  async function nextMulti(){
    if(!isHost)return;
    const f=await ldRoom(rcode);if(!f)return;
    const ni=f.auction.currentIndex+1;
    if(ni>=f.auction.playerQueue.length){const u={...f,status:"finished"};await svRoom(rcode,u);setRdata(u);setSc("results");return;}
    const np=ALL.find(p=>p.id===f.auction.playerQueue[ni]);
    f.auction={...f.auction,currentIndex:ni,currentBid:np?.base||30,currentBidder:null,timerEnd:null,status:"waiting",lastSold:null};
    await svRoom(rcode,f);setRdata(f);
  }
  function endAuction(){
    setShowECf(false);
    if(mode==="solo"){const u=(sg?.unsold)||[];if(u&&u.length>0){setRtrSel([]);setSc("rtr");}else setSc("results");}
    else if(mode==="multi"&&isHost){const u={...rdata,status:"finished"};svRoom(rcode,u);setRdata(u);setSc("results");}
    else setSc("results");
  }
  function startSolo(){
    if(!tid){setErr("Pick a team");return;}
    if(!name.trim()){setErr("Enter name");return;}
    const ai=TEAMS.filter(t=>t.id!==tid).map(t=>({id:t.id,budget:BUDGET,squad:[]}));
    const q=shuffle(ALL.map(p=>p.id)),fp=ALL.find(p=>p.id===q[0]);
    setSg({aiTeams:ai,playerQueue:q,currentIndex:0,currentBid:fp?.base||30,leaderId:null,
      leaderName:null,timerEnd:null,status:"waiting",lastSold:null,aiFeed:[],
      userBudget:BUDGET,userSquad:[],unsold:[],phase:"main"});
    setSc("solo");
  }
  function startSoloBid(){
    const cur=ALL.find(p=>p.id===sg.playerQueue[sg.currentIndex]);
    setSg(p=>({...p,status:"bidding",timerEnd:Date.now()+T_MAIN*1000,currentBid:cur?.base||30,leaderId:null,leaderName:null,aiFeed:[]}));
  }
  function claimSolo(){
    setSg(prev=>{
      if(!prev||prev.status!=="bidding"||prev.leaderId)return prev;
      if(prev.userSquad.length>=MAX_SQUAD){toast_("⛔ Squad full!");return prev;}
      const cp=ALL.find(p=>p.id===prev.playerQueue[prev.currentIndex]);
      if(cp?.isOverseas&&getOC(prev.userSquad)>=MAX_OV){toast_("⛔ Overseas limit!");return prev;}
      if(prev.currentBid>prev.userBudget){toast_("❌ Not enough budget");return prev;}
      toast_("📍 Claimed at base!");
      return{...prev,leaderId:tid,leaderName:"You",timerEnd:Math.max(prev.timerEnd,Date.now()+T_USR*1000)};
    });
  }
  function bidSolo(inc){
    setSg(prev=>{
      if(!prev||prev.status!=="bidding")return prev;
      if(prev.userSquad.length>=MAX_SQUAD){toast_("⛔ Squad full!");return prev;}
      const cp=ALL.find(p=>p.id===prev.playerQueue[prev.currentIndex]);
      if(cp?.isOverseas&&getOC(prev.userSquad)>=MAX_OV){toast_("⛔ Overseas limit!");return prev;}
      const nb=prev.currentBid+inc;
      if(nb>prev.userBudget){toast_("❌ Budget: "+fmt(prev.userBudget));return prev;}
      const mm=myBS.mp[cp?.cat||"U"]*BUDGET;
      if(nb>mm)toast_("⚠️ Over your strategy cap!");
      toast_("🔥 "+fmt(nb));
      return{...prev,currentBid:nb,leaderId:tid,leaderName:"You",timerEnd:Math.max(prev.timerEnd,Date.now()+T_USR*1000)};
    });
  }
  function nextSolo(){
    setSg(prev=>{
      if(!prev||!prev.playerQueue)return prev;
      const ni=prev.currentIndex+1;
      if(ni>=prev.playerQueue.length){
        const u=prev.unsold||[];
        if(u.length>0){setRtrSel([]);setTimeout(()=>setSc("rtr"),50);}
        else setTimeout(()=>setSc("results"),50);
        return prev;
      }
      const np=ALL.find(p=>p.id===prev.playerQueue[ni]);
      return{...prev,currentIndex:ni,currentBid:np?.base||30,leaderId:null,leaderName:null,timerEnd:null,status:"waiting",lastSold:null,aiFeed:[]};
    });
  }
  function submitRTR(){
    if(!sg)return;
    const uList=(sg.unsold||[]).map(id=>ALL.find(p=>p.id===id)).filter(Boolean);
    const aiNoms={};
    sg.aiTeams.forEach(ai=>{
      const gap=Math.max(0,MIN_SQUAD-ai.squad.length);
      const strategic=aiNomRTR(ai.id,ai.squad,ai.budget,uList);
      if(gap>0){
        const extra=uList
          .filter(p=>!strategic.includes(p.id)&&(!p.isOverseas||getOC(ai.squad)<MAX_OV))
          .slice(0,Math.max(0,gap-strategic.length))
          .map(p=>p.id);
        aiNoms[ai.id]=[...strategic,...extra].slice(0,RTR_MAX);
      }else{
        aiNoms[ai.id]=strategic;
      }
    });
    const allIds=new Set([...rtrSel,...Object.values(aiNoms).flat()]);
    const q=[...allIds].filter(id=>uList.some(p=>p.id===id));
    if(!q||!q.length){setSc("results");return;}
    const sq=shuffle(q),fp=ALL.find(p=>p.id===sq[0]);
    setSg(prev=>({...prev,phase:"rtr",playerQueue:sq,currentIndex:0,currentBid:fp?.base||30,
      leaderId:null,leaderName:null,timerEnd:null,status:"waiting",lastSold:null,aiFeed:[]}));
    setSc("solo");
  }
  function reset(){
    setSc("home");setMode(null);setTid(null);setSg(null);setBstyle("bal");
    setRcode("");setRdata(null);setName("");setErr("");setShowSq(false);setShowECf(false);setRtrSel([]);
  }

  // ── SQUAD MODAL ──────────────────────────────────────────────────────────
  function SquadModal({sqMap}){
    return(
      <div className="sqbg" onClick={()=>setShowSq(false)}>
        <div className="sqin" onClick={e=>e.stopPropagation()}>
          <div className="sqhdr">
            <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.55rem",color:"#FFD700",letterSpacing:3}}>👥 ALL SQUADS</div>
            <button className="btn br bs" onClick={()=>setShowSq(false)}>✕ Close</button>
          </div>
          <div className="sqgrid">
            {TEAMS.map(t=>{
              const sq=sqMap[t.id]||[];
              const isMe=t.id===(mode==="solo"?tid:(meD?.team||null));
              return(
                <div key={t.id} className="sqcard" style={{borderColor:isMe?t.accent:"rgba(255,255,255,.07)",background:isMe?"rgba(255,215,0,.04)":undefined}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:7}}>
                    <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.35rem",color:t.accent,letterSpacing:2}}>{t.abbr}{isMe?" ★":""}</div>
                    <div style={{textAlign:"right",fontSize:".67rem",color:"#4B5563",fontWeight:700}}>
                      <div>{sq.length}/{MAX_SQUAD}</div><div style={{color:"#60A5FA"}}>{getOC(sq)}/{MAX_OV}🌍</div>
                    </div>
                  </div>
                  {sq.length===0?<div style={{color:"#1F2937",fontSize:".72rem"}}>No players yet</div>:
                    sq.map((p,i)=>(
                      <div key={i} className="sqp">
                        <span style={{color:i<5?"#E5E7EB":"#6B7280"}}>{p.isOverseas?"🌍":""}{RI[p.role]||"🏏"} {p.name}</span>
                        <span style={{color:"#4ADE80",fontWeight:700,fontSize:".67rem"}}>{fmt(p.soldPrice)}</span>
                      </div>
                    ))
                  }
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ── AUCTION PANEL ──────────────────────────────────────────────────────────
  function AucPanel({status,currentBid,leaderId,leaderName,pQueue,pIndex,allTeams,aiFeed,showFeed,myBudget,mySquad,pct,lastSold,sqMap,phase,onStart,onClaim,onBid,onNext}){
    const cp=ALL.find(p=>p.id===pQueue[pIndex]);
    const lt=leaderId?TEAMS.find(t=>t.id===leaderId):null;
    const R=28,C=2*Math.PI*R,tP=aEnd?Math.min(1,Math.max(0,tLeft/T_MAIN)):0;
    const tc=tLeft<=3?"#EF4444":tLeft<=6?"#F97316":"#4ADE80";
    const isMe=leaderId===tid;
    const oMy=getOC(mySquad);
    const blocked=mySquad.length>=MAX_SQUAD?"Squad full":cp?.isOverseas&&oMy>=MAX_OV?"Overseas limit (8)":null;
    const mm=myBS.mp[cp?.cat||"U"]*BUDGET;
    const incs=[10,25,50,100,200,500].filter(i=>(currentBid+i)<=myBudget);

    function Stats({p}){
      if(!p?.stats)return null;
      const s=p.stats,isB=isPace(p.role)||isSpin(p.role),isA=isAR(p.role);
      return(
        <div className="sbox">
          <div style={{color:"#374151",fontSize:".58rem",letterSpacing:2,fontWeight:700}}>{p.team2026}·{CL[p.cat]}</div>
          <div className="sgrid">
            <div className="si"><div className="sv">{s.matches||"—"}</div><div className="sl">MATCHES</div></div>
            {isB?<>
              <div className="si"><div className="sv">{s.wickets||0}</div><div className="sl">WICKETS</div></div>
              <div className="si"><div className="sv">{s.avg?""+s.avg:"—"}</div><div className="sl">AVG</div></div>
              <div className="si"><div className="sv">{s.econ?""+s.econ:"—"}</div><div className="sl">ECON</div></div>
            </>:<>
              <div className="si"><div className="sv">{s.runs?s.runs.toLocaleString():"—"}</div><div className="sl">RUNS</div></div>
              <div className="si"><div className="sv">{s.avg?""+s.avg:"—"}</div><div className="sl">AVG</div></div>
              <div className="si"><div className="sv">{s.sr?""+s.sr:"—"}</div><div className="sl">SR</div></div>
            </>}
            {isA&&s.wickets?<div className="si"><div className="sv">{s.wickets}</div><div className="sl">WKTS</div></div>:null}
          </div>
          <div className="sdesc">{s.desc}</div>
        </div>
      );
    }

    return(
      <div className="asc">
        <div className="topbar">
          <div className="tl">
            <span style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.15rem",color:"#FFD700",letterSpacing:3}}>🏏 IPL 2026</span>
            {phase&&<span style={{background:"rgba(168,85,247,.15)",color:"#C084FC",border:"1px solid rgba(168,85,247,.25)",borderRadius:6,padding:"2px 7px",fontSize:".68rem",fontWeight:700}}>{phase}</span>}
            {myTeam&&<span style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:".95rem",color:myTeam.accent,letterSpacing:2}}>{myTeam.abbr}</span>}
            {mode==="multi"&&<span style={{color:"#374151",fontSize:".68rem",fontWeight:700}}>{rcode}</span>}
          </div>
          <div className="tr">
            <span className="bud">💰 {fmt(myBudget)}</span>
            <span className="bow">🌍 {oMy}/{MAX_OV}</span>
            <span className="bctr">{pIndex+1}/{pQueue.length}</span>
            <button className="btn bp bsm" onClick={()=>setShowSq(true)}>👥</button>
            <button className="btn br bsm" onClick={()=>setShowECf(true)}>End</button>
          </div>
        </div>
        <div className="pbr"><div className="pbf" style={{width:pct+"%"}}/></div>
        <div className="agrid">
          {/* Left */}
          <div className="lp">
            <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:".62rem",color:"#1F2937",letterSpacing:3}}>ON THE BLOCK</div>
            {cp&&<>
              <div className="pav" style={{borderColor:CC[cp.cat],background:CC[cp.cat]+"14"}}>{RI[cp.role]||"🏏"}</div>
              <div className="pbn">{cp.name}</div>
              <div className="chips">
                <span className="cpill" style={{background:CC[cp.cat]+"22",color:CC[cp.cat]}}>{CL[cp.cat]}</span>
                <span className="chip">{cp.role}</span>
                {cp.isOverseas&&<span className="chip chip-ov">🌍</span>}
              </div>
              <div style={{textAlign:"center"}}>
                <div style={{color:"#1F2937",fontSize:".58rem",letterSpacing:3,fontWeight:700}}>BASE PRICE</div>
                <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.6rem",color:"#9CA3AF"}}>{fmt(cp.base)}</div>
              </div>
              <Stats p={cp}/>
              {status==="waiting"&&onStart&&<button className="btn bg bf" style={{marginTop:6,fontSize:".9rem"}} onClick={onStart}>🎯 Start Bidding</button>}
              {(status==="sold"||status==="unsold")&&onNext&&<button className="btn bg bf" style={{marginTop:6,fontSize:".9rem"}} onClick={onNext}>⏭ Next Player</button>}
              {status==="waiting"&&!onStart&&<div style={{color:"#1F2937",fontSize:".75rem",fontWeight:600,marginTop:6,textAlign:"center"}}>⏳ Host starting…</div>}
            </>}
          </div>
          {/* Mid */}
          <div className="mp">
            {status==="bidding"&&<div className="tw">
              <svg width={68} height={68} style={{transform:"rotate(-90deg)"}}>
                <circle cx={34} cy={34} r={R} fill="none" stroke="rgba(255,255,255,.04)" strokeWidth="5"/>
                <circle cx={34} cy={34} r={R} fill="none" stroke={tc} strokeWidth="5"
                  strokeDasharray={`${C*tP} ${C}`} strokeLinecap="round" style={{transition:"stroke-dasharray .25s,stroke .25s"}}/>
              </svg>
              <div className="tnum" style={{color:tc}}>{tLeft}</div>
            </div>}
            <div className="bl">CURRENT BID</div>
            <div className="ba">{fmt(currentBid)}</div>
            {leaderName?<div className="lbox">
              <div style={{color:"#374151",fontSize:".58rem",letterSpacing:2,fontWeight:700}}>LEADING</div>
              <div style={{fontWeight:700,fontSize:".95rem",color:lt?lt.accent:"#FFD700"}}>{isMe?"🔥 YOU":leaderName}</div>
              {lt&&!isMe&&<div style={{fontSize:".63rem",color:"#6B7280"}}>{lt.name}</div>}
            </div>:status==="bidding"?<div style={{color:"#1F2937",fontSize:".82rem",fontWeight:600}}>No bids — claim it!</div>:null}
            {isMe&&status==="bidding"&&<div className="wtag">🏆 You're winning!</div>}
            {blocked&&status==="bidding"&&<div style={{color:"#F87171",fontSize:".72rem",fontWeight:700,textAlign:"center"}}>⛔ {blocked}</div>}

            {status==="bidding"&&<div className="bidzone">
              {!leaderId&&!blocked&&<button className="clmbtn" disabled={!onClaim||currentBid>myBudget} onClick={onClaim}>
                📍 BID AT BASE PRICE: {fmt(currentBid)}
              </button>}
              {!isMe&&!blocked&&<div className="incgrid">
                {incs.map(i=>{
                  const nb=currentBid+i,oc=nb>mm;
                  return(
                    <button key={i} className="incbtn" disabled={!onBid}
                      style={{color:oc?"#F87171":"#FFD700",borderColor:oc?"rgba(220,38,38,.3)":myTeam?myTeam.accent+"88":"rgba(255,215,0,.3)",
                        background:oc?"rgba(220,38,38,.06)":myTeam?myTeam.bg+"88":"rgba(255,215,0,.06)"}}
                      onClick={()=>onBid&&onBid(i)}>
                      +{i<100?i+"L":fmt(i)}
                      {oc&&<div style={{fontSize:".52rem"}}>⚠️cap</div>}
                    </button>
                  );
                })}
              </div>}
              {isMe&&<div style={{color:"#6B7280",fontSize:".75rem",textAlign:"center",marginTop:4}}>Waiting for others…</div>}
            </div>}

            {showFeed&&aiFeed?.length>0&&<div className="aifeed">
              {aiFeed.map((f,i)=><div key={i} className="aif" style={{color:i===0?"#F97316":"#374151"}}>🤖 {f.t}</div>)}
            </div>}

            <div className="sqwrap">
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:4}}>
                <div style={{color:"#1F2937",fontSize:".6rem",letterSpacing:2,fontWeight:700}}>MY SQUAD ({mySquad.length}/{MAX_SQUAD})</div>
                <div style={{color:"#60A5FA",fontSize:".6rem",fontWeight:700}}>🌍{oMy}/{MAX_OV}</div>
              </div>
              <div className="sqlist">
                {mySquad.length===0&&<div style={{color:"#1F1F2E",fontSize:".72rem",padding:"6px 2px"}}>No players yet</div>}
                {[...mySquad].reverse().map((p,i)=>(
                  <div key={i} className="smi">
                    <span style={{color:"#9CA3AF"}}>{p.isOverseas?"🌍":""}{RI[p.role]||"🏏"} {p.name}</span>
                    <span style={{color:"#4ADE80",fontWeight:700}}>{fmt(p.soldPrice)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          {/* Right */}
          <div className="rp">
            <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:".88rem",color:"#FFD700",letterSpacing:2,marginBottom:7}}>BUDGETS</div>
            {allTeams.map(t=>{
              const tm=TEAMS.find(x=>x.id===t.teamId);
              return(
                <div key={t.teamId} className="brow">
                  <div className="brt">
                    <span style={{fontWeight:700,color:tm?.accent||"#6B7280",fontSize:".7rem"}}>{tm?.abbr||"?"}{t.isMe?" ★":""}{t.isAI?" 🤖":""}</span>
                    <span style={{color:"#4ADE80",fontWeight:700,fontSize:".73rem"}}>{fmt(t.budget)}</span>
                  </div>
                  <div className="bbar"><div className="bfil" style={{width:(t.budget/BUDGET*100)+"%",background:tm?.accent||"#4ADE80"}}/></div>
                  <div style={{fontSize:".58rem",color:"#1F2937",marginTop:1}}>{t.sqCount}/{MAX_SQUAD}·🌍{t.ovCount}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* SOLD overlay */}
        {status==="sold"&&lastSold&&(()=>{
          const wt=TEAMS.find(t=>t.id===lastSold.winnerTeamId);
          return(<div className="ov"><div className="ovc" style={{borderTop:"4px solid "+(wt?.accent||"#FFD700")}}>
            <div className="sold-t">SOLD!</div>
            <div style={{fontSize:"1.4rem",fontWeight:700,margin:"5px 0"}}>{lastSold.playerName}</div>
            <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"2.4rem",color:"#4ADE80"}}>{fmt(lastSold.price)}</div>
            <div style={{color:"#9CA3AF",marginTop:4,fontSize:".88rem"}}>to <span style={{color:wt?.accent||"#FFD700",fontWeight:700}}>{lastSold.isUser?"YOU":lastSold.winnerName}</span></div>
            {wt&&<div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.1rem",letterSpacing:2,color:wt.accent,marginTop:2}}>{wt.name}</div>}
            {onNext&&<button className="btn bg bf" style={{marginTop:15}} onClick={onNext}>⏭ Next Player</button>}
          </div></div>);
        })()}
        {status==="unsold"&&<div className="ov"><div className="ovc" style={{borderTop:"4px solid #EF4444"}}>
          <div className="unsold-t">UNSOLD</div>
          <div style={{fontSize:"1.4rem",fontWeight:700,margin:"5px 0"}}>{cp?.name||""}</div>
          <div style={{color:"#6B7280",fontSize:".82rem"}}>Available in 2nd auction (RTR)</div>
          {onNext&&<button className="btn bg bf" style={{marginTop:15}} onClick={onNext}>⏭ Next Player</button>}
        </div></div>}

        {/* End confirm */}
        {showECf&&<div className="ov"><div className="cfd">
          <div style={{fontSize:"1.6rem",marginBottom:8}}>⚠️</div>
          <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.5rem",color:"#F87171",letterSpacing:2}}>END AUCTION?</div>
          <div style={{color:"#6B7280",fontSize:".84rem",margin:"8px 0 16px"}}>
            Moves to {(sg?.unsold?.length||0)>0?"RTR 2nd Auction →":"Results"}
          </div>
          <div style={{display:"flex",gap:10,justifyContent:"center"}}>
            <button className="btn br bs" style={{padding:"8px 20px"}} onClick={endAuction}>Yes, End</button>
            <button className="btn bbl bs" style={{padding:"8px 20px"}} onClick={()=>setShowECf(false)}>Cancel</button>
          </div>
        </div></div>}

        {showSq&&<SquadModal sqMap={sqMap}/>}
      </div>
    );
  }

  // ── HOME ───────────────────────────────────────────────────────────────────
  if(sc==="home")return(
    <><style>{CSS}</style>
    <div className="app" onClick={e=>{if(e.target===e.currentTarget){const a=document.activeElement;if(a&&(a.tagName==="INPUT"||a.tagName==="TEXTAREA"))a.blur();}}}><div className="home">
      <div style={{fontSize:"2.8rem",marginBottom:2}}>🇮🇳🏏🇮🇳</div>
      <div className="logo">IPL AUCTION</div>
      <div className="logo-sub">TATA IPL 2026 · 240 REAL PLAYERS · ₹125 CR · SMART AI</div>
      <div className="mcards">
        <div className={"mc"+(mode==="solo"?" act":"")} onClick={()=>{setMode("solo");setErr("");}}>
          <div className="mi">🤖</div><div className="mt">Solo vs AI</div>
          <div className="md">You vs 9 AI teams with 20-season franchise strategies</div>
        </div>
        <div className={"mc"+(mode==="multi"?" act":"")} onClick={()=>{setMode("multi");setErr("");}}>
          <div className="mi">🌍</div><div className="mt">Multiplayer</div>
          <div className="md">Auction with friends worldwide</div>
        </div>
      </div>
      {mode&&<div className="ib">
        <div className="lbl">YOUR NAME</div>
        <input className="tf" placeholder="Enter your name…" value={name} onClick={e=>e.stopPropagation()} autoComplete="off" autoCorrect="off" autoCapitalize="words" spellCheck={false} enterKeyHint="done" onKeyDown={e=>{if(e.key==="Enter")dismissKbd();}} onChange={e=>{setName(sanitize(e.target.value));setErr("");}} maxLength={20}/>
        {mode==="solo"&&<div style={{marginTop:12}}><button className="btn bg bf" onClick={()=>{if(!name.trim()){setErr("Enter name");return;}setSc("setup");setErr("");}}>🎮 Choose Team →</button></div>}
        {mode==="multi"&&<>
          <div style={{marginTop:12}}><button className="btn bg bf" onClick={createRoom} disabled={busy}>{busy?"Creating…":"🏟️ Create Room"}</button></div>
          <div className="dv">OR JOIN</div>
          <div className="lbl">ROOM CODE</div>
          <input className="tf cf" placeholder="XXXXXX" value={code} onClick={e=>e.stopPropagation()} autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="join" onKeyDown={e=>{if(e.key==="Enter")joinRoom();}} onChange={e=>{setCode(sanitizeCode(e.target.value));setErr("");}} maxLength={6}/>
          <div style={{marginTop:10}}><button className="btn bo bf" onClick={joinRoom} disabled={busy}>{busy?"Joining…":"🎟️ Join Room"}</button></div>
          {!hasJBin()&&<div style={{marginTop:10,padding:"9px 12px",background:"rgba(245,158,11,.07)",border:"1px solid rgba(245,158,11,.2)",borderRadius:9,fontSize:".74rem",color:"#FCD34D",lineHeight:1.5}}>
            ⚠️ <b>Multiplayer needs a free API key</b> to work across devices.<br/>
            Get one free at <b>jsonbin.io</b> → paste into <code style={{color:"#FCD34D",fontSize:".72rem"}}>JBIN_KEY</code> near line 17 of ipl-auction.jsx.<br/>
            <span style={{color:"#78350F",fontSize:".68rem"}}>Without it: rooms only work on same device.</span>
          </div>}
          {hasJBin()&&<div style={{marginTop:8,fontSize:".74rem",color:"#4ADE80",textAlign:"center"}}>✅ Cross-device multiplayer active</div>}
        </>}
        {err&&<div className="err">⚠️ {err}</div>}
      </div>}
    </div></div>
    {toast&&<div className="toast">{toast}</div>}
    </>
  );

  // ── SETUP ──────────────────────────────────────────────────────────────────
  if(sc==="setup")return(
    <><style>{CSS}</style>
    <div className="app" onClick={e=>{if(e.target===e.currentTarget){const a=document.activeElement;if(a&&(a.tagName==="INPUT"||a.tagName==="TEXTAREA"))a.blur();}}}><div className="setup">
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:"1.25rem",flexWrap:"wrap",gap:10}}>
        <div>
          <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.3rem",color:"#FFD700",letterSpacing:3}}>PICK YOUR TEAM</div>
          <div style={{color:"#374151",fontSize:".62rem",letterSpacing:3,fontWeight:700}}>SOLO vs 9 AI FRANCHISES</div>
        </div>
        <button className="btn bbl bs" onClick={()=>setSc("home")}>← Back</button>
      </div>
      <div className="tgrid" style={{marginBottom:"1.5rem"}}>
        {TEAMS.map(t=>{
          const p=AIP[t.id];
          return(
            <div key={t.id} className="tc" onClick={()=>{setTid(t.id);setErr("");}}
              style={{background:tid===t.id?t.bg+"55":"rgba(255,255,255,.02)",borderColor:tid===t.id?t.accent:"rgba(255,255,255,.05)"}}>
              <div className="ta" style={{color:tid===t.id?t.accent:"#4B5563"}}>{t.abbr}</div>
              <div className="tn">{t.name}</div>
              {p?.titles?<div style={{fontSize:".58rem",color:"#D4AF37",fontWeight:700}}>{"🏆".repeat(p.titles)} {p.titles}×</div>:null}
              {tid===t.id&&<div style={{fontSize:".62rem",color:t.accent,fontWeight:700}}>✓ YOUR PICK</div>}
            </div>
          );
        })}
      </div>
      <div className="st">YOUR BIDDING STRATEGY</div>
      <div className="cgrd">
        {Object.entries(BS).map(([k,v])=>(
          <div key={k} className={"cc"+(bstyle===k?" act":"")} onClick={()=>setBstyle(k)}>
            <div className="ccl">{v.label}</div>
            <div className="ccd">{v.desc}</div>
            <div style={{marginTop:6,fontSize:".63rem",color:bstyle===k?"#4ADE80":"#1F2937",fontWeight:700}}>
              Max Marquee: {fmt(BUDGET*v.mp.M)} · Reserve: {fmt(BUDGET*v.res)}
            </div>
          </div>
        ))}
      </div>
      {err&&<div className="err">⚠️ {err}</div>}
      {tid&&<>
        <div className="note">
          <div className="notet">🤖 FRANCHISE AI — 20 SEASONS OF IPL DATA</div>
          <div style={{lineHeight:1.6,fontSize:".8rem"}}>
            AI tracks WK/bat/bowler/AR gaps in real-time. Budget caps prevent overspending single players.
            MI hunts pace, CSK buys experience, RCB splurges on stars, RR values analytics picks.
            <b style={{color:"#4ADE80"}}> Unsold players get a 2nd chance in RTR!</b>
          </div>
        </div>
        <button className="btn bg bf" style={{marginTop:14,marginBottom:40}} onClick={startSolo}>🚀 Start Auction!</button>
      </>}
    </div></div>
    {toast&&<div className="toast">{toast}</div>}
    </>
  );

  // ── LOBBY ──────────────────────────────────────────────────────────────────
  if(sc==="lobby"&&rdata){
    const ps=Object.values(rdata.participants||{});
    const taken=new Set(ps.filter(p=>p.id!==uid).map(p=>p.team));
    const rdy=ps.length>=2&&ps.every(p=>p.team);
    return(
      <><style>{CSS}</style>
      <div className="app" onClick={e=>{if(e.target===e.currentTarget){const a=document.activeElement;if(a&&(a.tagName==="INPUT"||a.tagName==="TEXTAREA"))a.blur();}}}><div className="lobby">
        <div className="lhdr">
          <div>
            <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.3rem",color:"#FFD700",letterSpacing:3}}>IPL AUCTION 2026</div>
            <div style={{color:"#374151",fontSize:".62rem",letterSpacing:3,fontWeight:700}}>MULTIPLAYER LOBBY</div>
          </div>
          <div className="rc" onClick={()=>{if(navigator.clipboard)navigator.clipboard.writeText(rcode).catch(()=>{});setCopied(true);setTimeout(()=>setCopied(false),2000);}}>
            <div><div className="rclbl">ROOM CODE</div><div className="rcval">{rcode}</div></div>
            <div style={{color:copied?"#4ADE80":"#374151",fontSize:".67rem",fontWeight:700}}>{copied?"✓ COPIED":"📋 COPY"}</div>
          </div>
        </div>
        <div className="lcols">
          <div>
            <div className="st">SELECT YOUR TEAM</div>
            <div className="tgrid">
              {TEAMS.map(t=>{
                const tk=taken.has(t.id),sel=meD?.team===t.id;
                const by=ps.find(p=>p.id!==uid&&p.team===t.id);
                return(
                  <div key={t.id} className="tc" onClick={()=>!tk&&pickTeamMulti(t.id)}
                    style={{background:sel?t.bg+"44":"rgba(255,255,255,.02)",borderColor:sel?t.accent:"rgba(255,255,255,.05)",opacity:tk?.5:1,cursor:tk?"not-allowed":"pointer"}}>
                    <div className="ta" style={{color:sel?t.accent:"#4B5563"}}>{t.abbr}</div>
                    <div className="tn">{t.name}</div>
                    {tk&&<div style={{fontSize:".6rem",color:"#EF4444",fontWeight:700}}>✗ {by?.name||""}</div>}
                    {sel&&<div style={{fontSize:".62rem",color:t.accent,fontWeight:700}}>✓ YOURS</div>}
                  </div>
                );
              })}
            </div>
            {err&&<div className="err" style={{marginTop:10}}>⚠️ {err}</div>}
          </div>
          <div>
            <div className="st">PLAYERS ({ps.length}/10)</div>
            {ps.map(p=>{const t=TEAMS.find(x=>x.id===p.team);return(
              <div key={p.id} className="pr">
                <div className="dot" style={{background:t?.accent||"#1F2937"}}/>
                <div style={{flex:1}}>
                  <div style={{fontWeight:700,fontSize:".88rem"}}>{p.name}{p.id===uid?" (You)":""}{p.id===rdata.hostId?" 👑":""}</div>
                  <div style={{fontSize:".67rem",color:t?.accent||"#374151"}}>{t?.name||"Choosing…"}</div>
                </div>
                <div>{p.team?"✅":"⏳"}</div>
              </div>
            );})}
            <div className="note" style={{marginTop:10}}>
              <div className="notet">📋 RULES</div>
              <div>Budget: <b style={{color:"#4ADE80"}}>₹125 Cr</b> · Squad: <b>25</b> · Overseas: <b>8</b> · Players: <b>300</b></div>
              <div>Unsold → RTR 2nd auction</div>
            </div>
            {isHost?
              <div style={{marginTop:12}}><button className="btn bg bf" onClick={startMulti} disabled={!rdy}>{rdy?"🚀 Start Auction!":"Waiting "+ps.filter(p=>p.team).length+"/"+ps.length}</button></div>:
              <div style={{marginTop:12,textAlign:"center",color:"#374151",fontSize:".84rem",fontWeight:600,padding:12,background:"rgba(255,255,255,.02)",borderRadius:10}}>⏳ Waiting for host…</div>}
          </div>
        </div>
      </div></div>
      {toast&&<div className="toast">{toast}</div>}
      </>
    );
  }

  // ── SOLO AUCTION ──────────────────────────────────────────────────────────
  if(sc==="solo"&&sg){
    const isRTR=sg.phase==="rtr";
    const pct=sg.playerQueue.length?(((sg.currentIndex+1)/sg.playerQueue.length)*100):0;
    const isML=sg.leaderId===tid;
    const allTeams=[
      {teamId:tid,budget:sg.userBudget,sqCount:sg.userSquad.length,ovCount:getOC(sg.userSquad),isMe:true,isAI:false},
      ...sg.aiTeams.map(ai=>({teamId:ai.id,budget:ai.budget,sqCount:ai.squad.length,ovCount:getOC(ai.squad),isMe:false,isAI:true})),
    ].sort((a,b)=>b.budget-a.budget);
    const sqMap={[tid]:sg.userSquad};sg.aiTeams.forEach(ai=>{sqMap[ai.id]=ai.squad;});
    return(
      <><style>{CSS}</style>
      <div className="app">
        <AucPanel status={sg.status} currentBid={sg.currentBid} leaderId={sg.leaderId} leaderName={sg.leaderName}
          pQueue={sg.playerQueue} pIndex={sg.currentIndex} allTeams={allTeams}
          aiFeed={sg.aiFeed} showFeed={true} myBudget={sg.userBudget} mySquad={sg.userSquad}
          pct={pct} lastSold={sg.lastSold} sqMap={sqMap}
          phase={isRTR?"🔄 2ND AUCTION (RTR)":"📋 MAIN AUCTION"}
          onStart={sg.status==="waiting"?startSoloBid:null}
          onClaim={sg.status==="bidding"&&!sg.leaderId&&!isML?claimSolo:null}
          onBid={sg.status==="bidding"&&!isML?bidSolo:null}
          onNext={(sg.status==="sold"||sg.status==="unsold")?nextSolo:null}/>
      </div>
      {toast&&<div className="toast">{toast}</div>}
      </>
    );
  }

  // ── MULTI AUCTION ──────────────────────────────────────────────────────────
  if(sc==="auction"&&rdata){
    const a=rdata.auction,ps=Object.values(rdata.participants||{});
    const pct=a?((a.currentIndex+1)/a.playerQueue.length)*100:0;
    const iAL=a?.currentBidder===uid;
    const bd=a?.currentBidder?rdata.participants[a.currentBidder]:null;
    const allTeams=[...ps].sort((x,y)=>y.budget-x.budget).map(p=>({teamId:p.team,budget:p.budget,sqCount:(p.squad||[]).length,ovCount:getOC(p.squad||[]),isMe:p.id===uid,isAI:false}));
    const sqMap={};ps.forEach(p=>{sqMap[p.team]=p.squad||[];});
    const lsD=a?.lastSold?{...a.lastSold,isUser:a.lastSold.winnerTeamId===(meD?.team||null)}:null;
    return(
      <><style>{CSS}</style>
      <div className="app">
        <AucPanel status={a?.status||"waiting"} currentBid={a?.currentBid||30}
          leaderId={bd?.team||null} leaderName={bd?.name||null}
          pQueue={a?.playerQueue||[]} pIndex={a?.currentIndex||0}
          allTeams={allTeams} aiFeed={[]} showFeed={false}
          myBudget={meD?.budget||BUDGET} mySquad={meD?.squad||[]}
          pct={pct} lastSold={lsD} sqMap={sqMap} phase="🌍 MULTIPLAYER"
          onStart={isHost&&a?.status==="waiting"?startBidMulti:null}
          onClaim={a?.status==="bidding"&&!a?.currentBidder&&!iAL?claimMulti:null}
          onBid={a?.status==="bidding"&&!iAL?bidMulti:null}
          onNext={isHost&&(a?.status==="sold"||a?.status==="unsold")?nextMulti:null}/>
      </div>
      {toast&&<div className="toast">{toast}</div>}
      </>
    );
  }

  // ── RTR SCREEN ──────────────────────────────────────────────────────────
  if(sc==="rtr"&&sg){
    const uList=(sg.unsold||[]).map(id=>ALL.find(p=>p.id===id)).filter(Boolean);
    return(
      <><style>{CSS}</style>
      <div className="app"><div className="rtr">
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:"1.25rem",flexWrap:"wrap",gap:10}}>
          <div>
            <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.8rem",color:"#FFD700",letterSpacing:4}}>🔄 RIGHT TO RE-INTRODUCE</div>
            <div style={{color:"#6B7280",fontSize:".75rem",fontWeight:600}}>NOMINATE UP TO {RTR_MAX} UNSOLD PLAYERS — JUST LIKE REAL IPL!</div>
          </div>
          <div style={{background:"rgba(74,222,128,.1)",border:"1px solid rgba(74,222,128,.2)",borderRadius:10,padding:"8px 16px",textAlign:"center"}}>
            <div style={{color:"#374151",fontSize:".6rem",fontWeight:700,letterSpacing:2}}>SELECTED</div>
            <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.75rem",color:"#4ADE80"}}>{rtrSel.length}/{RTR_MAX}</div>
          </div>
        </div>
        <div style={{background:"rgba(255,215,0,.04)",border:"1px solid rgba(255,215,0,.12)",borderRadius:12,padding:"10px 14px",marginBottom:12,fontSize:".8rem",color:"#9CA3AF"}}>
          <b style={{color:"#FFD700"}}>How it works:</b> You + 9 AI teams each nominate up to {RTR_MAX} unsold players. 
          All unique nominations go into a faster 2nd auction. AI picks strategically based on squad needs!
        </div>
        <div style={{marginBottom:"1rem"}}>
          <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.1rem",color:"#9CA3AF",letterSpacing:2,marginBottom:8}}>{uList.length} UNSOLD PLAYERS</div>
          <div className="rtrgrid">
            {uList.map(p=>{
              const sel=rtrSel.includes(p.id),canSel=sel||rtrSel.length<RTR_MAX;
              return(
                <div key={p.id} className={"rtritem"+(sel?" sel":"")}
                  style={{opacity:canSel?1:.35,cursor:canSel?"pointer":"not-allowed"}}
                  onClick={()=>{if(!canSel)return;setRtrSel(prev=>sel?prev.filter(x=>x!==p.id):[...prev,p.id]);}}>
                  <div>
                    <div style={{fontWeight:700,fontSize:".88rem",color:sel?"#4ADE80":"#E5E7EB"}}>{p.isOverseas?"🌍":""}{RI[p.role]||"🏏"} {p.name}</div>
                    <div style={{fontSize:".67rem",color:"#4B5563"}}>{p.role} · {CL[p.cat]} · Base: {fmt(p.base)}</div>
                  </div>
                  <div style={{fontSize:"1.1rem"}}>{sel?"✅":"⬜"}</div>
                </div>
              );
            })}
          </div>
        </div>
        <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
          <button className="btn bg" style={{padding:"12px 32px"}} onClick={submitRTR}>
            {rtrSel.length>0?`🔄 Re-Auction ${rtrSel.length} Players →`:"Skip 2nd Auction →"}
          </button>
          <button className="btn bbl bs" style={{padding:"10px 20px"}} onClick={()=>setSc("results")}>Skip to Results</button>
        </div>
      </div></div>
      {toast&&<div className="toast">{toast}</div>}
      </>
    );
  }

  // ── RESULTS ──────────────────────────────────────────────────────────────
  if(sc==="results"){
    let results=[],sqMap={};
    if(mode==="solo"&&sg){
      results=[{teamId:tid,name:name||"You",squad:sg.userSquad,budget:sg.userBudget,isMe:true},
        ...sg.aiTeams.map(ai=>{const t=TEAMS.find(x=>x.id===ai.id);return{teamId:ai.id,name:t?.name||ai.id,squad:ai.squad,budget:ai.budget,isMe:false};})
      ].sort((a,b)=>b.squad.length-a.squad.length||(a.budget-b.budget));
      results.forEach(r=>{sqMap[r.teamId]=r.squad;});
    }else if(mode==="multi"&&rdata){
      results=Object.values(rdata.participants||{}).map(p=>({teamId:p.team,name:p.name,squad:p.squad||[],budget:p.budget,isMe:p.id===uid})).sort((a,b)=>b.squad.length-a.squad.length);
      results.forEach(r=>{sqMap[r.teamId]=r.squad;});
    }
    const preds=computePreds(sqMap);
    const sorted=Object.entries(preds).sort((a,b)=>b[1]-a[1]);
    const top4=sorted.slice(0,4);
    const winner=sorted[0],wt=winner?TEAMS.find(t=>t.id===winner[0]):null;
    const medals=["🥇","🥈","🥉","4️⃣"];

    return(
      <><style>{CSS}</style>
      <div className="app"><div className="rscreen">
        <div style={{textAlign:"center",marginBottom:"1.75rem"}}>
          <div style={{fontSize:"3.5rem"}}>🏆</div>
          <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"clamp(2rem,7vw,3.5rem)",
            background:"linear-gradient(135deg,#FFD700,#FF5500)",WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent",backgroundClip:"text",letterSpacing:5}}>AUCTION COMPLETE</div>
          <div style={{color:"#374151",fontSize:".68rem",letterSpacing:3,fontWeight:700,marginTop:3}}>TATA IPL 2026 · FRANCHISE AI ANALYSIS</div>
        </div>

        {sorted.length>0&&<div className="pcard">
          <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.4rem",color:"#FFD700",letterSpacing:3,marginBottom:8}}>🏆 IPL 2026 WIN PREDICTIONS</div>
          <div style={{fontSize:".78rem",color:"#6B7280",marginBottom:14}}>Based on batting depth, bowling quality, squad balance, star power, overseas picks & 20 seasons of franchise history</div>

          <div style={{marginBottom:14}}>
            <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.1rem",color:"#4ADE80",letterSpacing:2,marginBottom:8}}>🎯 PREDICTED TOP 4 PLAYOFFS</div>
            {top4.map(([tid2,score],i)=>{
              const tm=TEAMS.find(t=>t.id===tid2);
              const me=results.find(r=>r.teamId===tid2);
              const r=getRoles(me?.squad||[]);
              return(
                <div key={tid2} style={{display:"flex",alignItems:"center",gap:10,marginBottom:12}}>
                  <div style={{fontSize:"1.3rem",width:24}}>{medals[i]}</div>
                  <div style={{flex:1}}>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:3}}>
                      <div style={{display:"flex",alignItems:"center",gap:7}}>
                        <span style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.1rem",color:tm?.accent||"#FFD700",letterSpacing:2}}>{tm?.abbr||tid2}</span>
                        {me?.isMe&&<span style={{color:"#FFD700",fontSize:".68rem",fontWeight:700}}>★ YOU</span>}
                        {i===0&&<span style={{background:"rgba(255,215,0,.15)",color:"#FFD700",fontSize:".6rem",fontWeight:700,padding:"1px 7px",borderRadius:20}}>PREDICTED WINNER</span>}
                      </div>
                      <span style={{color:"#4ADE80",fontWeight:700,fontSize:".82rem"}}>{score}%</span>
                    </div>
                    <div className="pbg"><div className="pbfil" style={{width:score+"%",background:tm?`linear-gradient(90deg,${tm.accent},${tm.bg})`:undefined}}/></div>
                    <div style={{fontSize:".64rem",color:"#374151",marginTop:2}}>
                      {me?.squad.length||0} players · {me?.squad.filter(p=>p.cat==="M").length||0} marquee · 🌍{me?getOC(me.squad):0} · 
                      WK:{r.wk} Bat:{r.bat} AR:{r.ar} Pace:{r.fast} Spin:{r.spin}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:".95rem",color:"#9CA3AF",letterSpacing:2,marginBottom:8}}>ALL TEAMS STRENGTH</div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(180px,1fr))",gap:6,marginBottom:14}}>
            {sorted.map(([tid2,score])=>{
              const tm=TEAMS.find(t=>t.id===tid2);
              const me=results.find(r=>r.teamId===tid2);
              return(
                <div key={tid2} style={{background:me?.isMe?"rgba(255,215,0,.04)":"rgba(255,255,255,.02)",border:"1px solid "+(me?.isMe?"rgba(255,215,0,.15)":"rgba(255,255,255,.05)"),borderRadius:8,padding:"7px 10px"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                    <span style={{fontFamily:"'Bebas Neue',sans-serif",color:tm?.accent||"#FFD700",letterSpacing:1}}>{tm?.abbr||tid2}{me?.isMe?" ★":""}</span>
                    <span style={{color:"#4ADE80",fontWeight:700,fontSize:".82rem"}}>{score}%</span>
                  </div>
                  <div className="pbg" style={{marginTop:4}}><div className="pbfil" style={{width:score+"%",background:tm?.accent||"#4ADE80"}}/></div>
                  <div style={{fontSize:".6rem",color:"#374151",marginTop:2}}>{me?.squad.length||0} players · {fmt(BUDGET-(me?.budget||BUDGET))} spent</div>
                </div>
              );
            })}
          </div>

          {winner&&wt&&<div style={{background:"rgba(255,215,0,.05)",border:"1px solid rgba(255,215,0,.15)",borderRadius:10,padding:"12px 14px"}}>
            <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.05rem",color:"#FFD700",letterSpacing:2,marginBottom:5}}>🔍 ANALYSIS</div>
            <div style={{fontSize:".79rem",color:"#9CA3AF",lineHeight:1.7}}>
              <b style={{color:wt.accent}}>{wt.name}</b> {preds[wt.id]>65?"has built an exceptional squad with depth across all departments.":" look competitive with a solid balance."} 
              {top4[1]&&<> <b style={{color:TEAMS.find(t=>t.id===top4[1][0])?.accent||"#9CA3AF"}}>{TEAMS.find(t=>t.id===top4[1][0])?.name}</b> are strong challengers.</>}
              {(results.find(r=>r.isMe)?.squad.length||0)<13&&" Your squad needs more players — try the RTR 2nd auction next time."}
              {(results.find(r=>r.isMe)?.squad.filter(p=>p.cat==="M").length||0)>=3&&<> Your marquee selections give you championship potential!</>}
            </div>
          </div>}
        </div>}

        <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.3rem",color:"#FFD700",letterSpacing:3,marginTop:"1.8rem",marginBottom:8}}>ALL SQUADS</div>
        <div className="rsgrid">
          {results.map((r,i)=>{
            const t=TEAMS.find(x=>x.id===r.teamId);
            const spent=BUDGET-r.budget,oc=getOC(r.squad),roles=getRoles(r.squad);
            return(
              <div key={r.teamId} className="sc" style={{borderColor:i<3?["#FFD700","#C0C0C0","#CD7F32"][i]:"rgba(255,255,255,.06)",background:r.isMe?"rgba(255,215,0,.03)":undefined}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:9}}>
                  <div>
                    <div style={{fontFamily:"'Bebas Neue',sans-serif",fontSize:"1.5rem",color:t?.accent||"#FFD700",letterSpacing:2}}>{t?.abbr||"?"}</div>
                    <div style={{fontSize:".75rem",color:r.isMe?"#FFD700":"#9CA3AF",fontWeight:700}}>{r.isMe?"★ "+r.name:r.name}</div>
                    <div style={{fontSize:".62rem",color:"#374151",marginTop:1}}>
                      {r.squad.length}pl · WK:{roles.wk} Bat:{roles.bat} AR:{roles.ar} Pace:{roles.fast} Spin:{roles.spin} · 🌍{oc}
                    </div>
                  </div>
                  <div style={{textAlign:"right"}}>
                    {i<3&&<div style={{fontSize:"1.1rem"}}>{["🥇","🥈","🥉"][i]}</div>}
                    <div style={{color:"#4ADE80",fontWeight:700,fontSize:".86rem"}}>{fmt(r.budget)}</div>
                    <div style={{color:"#374151",fontSize:".64rem"}}>{fmt(spent)} spent</div>
                    <div style={{color:"#818CF8",fontSize:".62rem"}}>{preds[r.teamId]||0}% strength</div>
                  </div>
                </div>
                {r.squad.length===0?<div style={{color:"#1F2937",fontSize:".74rem"}}>No players</div>:
                  r.squad.map((p,j)=>(
                    <div key={j} className="scp">
                      <span style={{color:j<4?"#E5E7EB":"#6B7280"}}>{p.isOverseas?"🌍":""}{RI[p.role]||"🏏"} {p.name}</span>
                      <span style={{color:"#4ADE80",fontWeight:700,fontSize:".68rem"}}>{fmt(p.soldPrice)}</span>
                    </div>
                  ))
                }
              </div>
            );
          })}
        </div>

        <div style={{textAlign:"center",marginTop:"2.5rem"}}>
          <button className="btn bg" style={{padding:"12px 40px"}} onClick={reset}>🔄 Play Again</button>
        </div>
      </div></div>
      {toast&&<div className="toast">{toast}</div>}
      </>
    );
  }

  return(<><style>{CSS}</style><div className="app" style={{display:"flex",alignItems:"center",justifyContent:"center",minHeight:"100vh",fontSize:"2rem",color:"#FFD700"}}>Loading…</div></>);
}