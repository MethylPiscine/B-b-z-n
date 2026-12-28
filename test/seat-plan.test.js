"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const E=require("../js/engine"),R=require("../js/ai/router"),Plan=require("../js/ai/seat-plan");
const Runtime=require("../js/ai/auto-runtime"),Seat=require("../js/server/seat-ai");
const g=()=>E.createGame({players:[{},{},{},{}]});
test("运行版查表模块与 B1 源文件及 BZP 生成脚本同步",()=>{
  const source=fs.readFileSync(path.join(__dirname,"../js/ai/table-page.js"),"utf8");
  assert.equal(source.replace(/\r\n/g,"\n"),require("../tools/for_ai/table-page")());
});
test("自动意向每阶段只选一次，不改大厅偏好；旧 dt2、跟随及温度保留",async()=>{
  const state=g(),calls=[];
  const prefs=[null,Plan.fresh(1.5),{multi:"auto",duel:"same"},{multi:"dt2",duel:"auto",temperature:3}];
  const seats=await Plan.lock(state,prefs,async(_,phase)=>{
    calls.push(phase);return {id:phase==="multi"?"d8":"cfr"};
  });
  assert.deepEqual(calls,["multi","duel"]);
  assert.deepEqual(prefs[1],Plan.fresh(1.5));
  assert.deepEqual(seats.slice(1).map(c=>[c.multi,c.duel,c.temperature]),
    [["d8","cfr",1.5],["d8","same",1],["d3","cfr",3]]);
  state.players[0].alive=state.players[3].alive=false;
  assert.equal(R.resolve(state,seats[1]).policy,"table");
  assert.equal(R.resolve(state,seats[2]).policy,"dp-lp");
  assert.deepEqual(Plan.preference({temperature:2}),R.normalize({temperature:2}));
  assert.throws(()=>Plan.validate(g(),{...Plan.fresh(),path:"x"}));
  await assert.rejects(Plan.lock(g(),prefs,()=>{},()=>true),/取消/);
});
test("同一服务器中多席、多个房间共享正式表并分别抽样",async()=>{
  const state=g();
  state.players[0].alive=state.players[3].alive=false;
  const table=require("../js/ai/table");
  const pair=E.createGame({});
  const avg=E.getLegalActions(pair,"p1").map(o=>Number(o.type==="defense"));
  table.importEntries({...table.metadata("standard"),entries:[{key:table.stateKey(pair,0),avg}]});
  Runtime.remember("standard","cfr",table);
  const seats=[null,R.normalize({multi:"hard",duel:"cfr",temperature:2}),
    R.normalize({multi:"joint",duel:"table"}),null];
  const lookups=await Promise.all([1,2].map(()=>Runtime.prepareTables(state,seats,{legacy:table})));
  for(const lookup of lookups)for(const c of seats.slice(1,3))assert.equal(lookup(c),table);
  const rows=await Seat.decide(state,seats,77,()=>false);
  assert.deepEqual(rows.slice(1,3).map(x=>[x.strategy,x.config.temperature]),[["table",2],["table",1]]);
});
