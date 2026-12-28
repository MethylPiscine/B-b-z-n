"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {JSDOM}=require("jsdom");

test("单机八人残局中，D 系列转双人查表只依赖页面上的表",async t=>{
  const read=file=>fs.readFileSync(path.join(__dirname,"..",file),"utf8");
  const dom=new JSDOM(read("index.html"),{url:"http://127.0.0.1:5173/",runScripts:"outside-only"});
  t.after(()=>dom.window.close());
  const w=dom.window;
  for(const script of w.document.scripts){
    const file=script.getAttribute("src")?.split("?")[0];
    if(/^js\/(engine\.js|ai\/|ai\.js|ai-local\.js)/.test(file))w.eval(read(file));
  }
  const E=w.BoBoZan,L=w.BoBoZanLocal,T=w.BoBoZanAI.strategies.table;
  const g=E.createGame({players:Array.from({length:8},(_,i)=>({name:String(i+1)}))});
  g.players.forEach((p,i)=>{if(i!==2&&i!==4){p.alive=false;p.hp=0;}});
  g.round=11;
  const avg=E.getLegalActions(g,"p3").map(o=>Number(o.type==="defense"));
  T.loadEntries([{key:T.keyOf(g,"p3").split(","),avg}]);
  for(const multi of ["d3","d5","d8","dt2"]){
    const seats=g.players.map(p=>p.alive?{multi,duel:"table",temperature:2}:null);
    const rows=await L.decide(g,seats,42);
    for(const i of [2,4]){
      assert.equal(rows[i].strategy,"table");
      assert.equal(rows[i].action.type,"defense");
      assert.equal(rows[i].config.multi,multi==="dt2"?"d3":multi);
    }
    await assert.rejects(L.prepare(g,seats),/D 系列/);
    seats[2].duel="same";
    await assert.rejects(L.decide(g,seats,42),/DP-LP/);
  }
});
