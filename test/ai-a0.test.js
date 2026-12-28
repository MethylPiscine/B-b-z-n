"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../js/engine");
const AI = require("../js/ai");
const fixture = require("./fixtures/ai-a0.json");

function game(ruleset, n) {
  return E.createGame({ruleset, players:Array.from({length:n},()=>({}))});
}

test("A0 双模式 2～8 席 Hard 首轮保持一致，三人以上原版默认共用多人策略", t => {
  const level = AI.getLevel();
  t.after(()=>AI.setLevel(level));
  assert.equal(fixture.games.length,14);
  for (const {ruleset,n,actions} of fixture.games) {
    const s = game(ruleset,n);
    for (const mode of n===2 ? ["hard"] : ["hard","table"]) {
      AI.setLevel(mode);
      const moves = s.players.map(p=>AI.choose(s,p.id,()=>fixture.draw,fixture.seed));
      assert.deepEqual(moves,actions,[ruleset,n,mode].join("/"));
    }
    assert.ok(E.resolveRound(s,structuredClone(actions)).ok);
  }
});

for (const mode of ["standard","melee"]) {
  test("A0 "+mode+" 原生双人及多人残局优先查表，Hard 跳过表，未命中按回合回退", t=>{
    const level = AI.getLevel();
    t.after(()=>AI.setLevel(level));
    const {table,search,heuristic}=AI.strategies;
    const local=table.createTable();
    const pair=game(mode,2);
    const meta=local.metadata(mode);
    const avg=E.getLegalActions(pair,"p1").map(o=>Number(o.type==="dian"));
    local.importEntries({...meta,version:3,fields:meta.fields+",remaining",
      entries:[{key:local.stateKey(pair,0).concat(5),avg}]});
    // 独立表只覆盖第 21 回合。替身区分两个回退分支，不加载真实大表。
    const lookup=t.mock.method(table,"choose",local.choose);
    t.mock.method(search,"choose",()=>({type:"defense"}));
    t.mock.method(heuristic,"choose",()=>({type:"zan"}));
    const four=game(mode,4);
    for (const i of [0,2]) Object.assign(four.players[i],{alive:false,hp:0,deathRound:19,deathTier:3});
    for (const [s,id,target] of [[pair,"p1","p2"],[four,"p4","p2"]]) {
      for (const round of [20,21,22]) {
        s.round=round;
        const fallback={type:round===20?"defense":"zan"};
        AI.setLevel("hard");
        const count=lookup.mock.calls.length;
        assert.deepEqual(AI.choose(s,id,()=>.5),fallback);
        assert.equal(lookup.mock.calls.length,count);
        AI.setLevel("table");
        assert.deepEqual(AI.choose(s,id,()=>.5),round===21?{type:"dian",target}:fallback);
        assert.equal(lookup.mock.calls.length,count+1);
      }
    }
  });
}
