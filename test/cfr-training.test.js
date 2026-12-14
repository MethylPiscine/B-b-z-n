"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");
const Table = require("../js/ai/table.js");
const { actions, step, train } = require("../training/tabular_cfr_full.js");

function play(s, a, b) {
  const moves = [a,b].map((name,i) => actions(s,i).find(m => m.type === name));
  assert.ok(moves.every(Boolean));
  return step(s, moves);
}

test("双人训练：嘲讽的普通命中、攒抵挡和枪互攻", () => {
  const s = Engine.createGame({ players: [{zan:2},{zan:1}] });
  assert.equal(play(s,"taunt","noop").players[1].hp, 0);
  assert.equal(play(s,"taunt","zan").players[1].hp, 6);
  assert.deepEqual(play(s,"taunt","qiang").players.map(p => p.hp), [6,4]);
});

for (const ruleset of ["standard","melee"]) {
  test(ruleset + " 双人训练：得拳历史、蓄力窗口、互拳与模式隔离", () => {
    const s = Engine.createGame({ ruleset, players: [{zan:2},{zan:2}] });
    assert.equal(actions(s,0).some(m => m.type === "taunt"), ruleset === "standard");
    const stolen = play(s,"buyFist","absorb");
    assert.deepEqual(stolen.players.map(p => [p.zan,p.fistsReceived]), [[1,0],[2,1]]);
    const held = play(s,"buyFist","buyFist");
    const wind = play(held,"chargeFist","absorb");
    assert.equal(wind.players[0].hasFist,true);
    assert.equal(wind.players[0].chargedRound,null);
    assert.equal(wind.players[1].alive,false);
    const charged = play(held,"chargeFist","chargeFist");
    const skipped = play(charged,"zan","zan");
    assert.ok(!actions(skipped,0).some(m => m.type === "punch"));
    const spent = play(charged,"punch","punch");
    assert.ok(spent.players.every(p => p.hp === 6 && !p.hasFist && p.fistsReceived === 1));
    assert.ok(!actions(spent,0).some(m => m.type === "buyFist"));
    assert.equal(play(charged,"punch","zan").players[1].alive,false);
    for (const state of [s,held,charged,spent]) {
      assert.equal(state.ruleset,ruleset);
      assert.deepEqual(actions(Table.restore(Table.stateKey(state,0),ruleset),0), actions(state,0));
    }
    const config = {ruleset, state:Table.stateKey(charged,0), seed:2, passes:3, max_states:8};
    const data = train(config);
    Table.importEntries(data);
    assert.ok(Table.lookup(charged,"p1").options.some(o => o.type === "punch"));
    assert.throws(() => Table.importEntries({...data, rulesVersion:"old"}));
    assert.throws(() => Table.importEntries(data, ruleset === "standard" ? "melee" : "standard"));
    assert.throws(() => Table.importEntries({...data, entries:[{key:config.state,avg:[1]}]}));
    assert.ok(Table.choose(charged,"p1"));
  });
}

for (const ruleset of ["standard","melee"]) {
  test(ruleset + " 训练：新版刀轮终局和旧规则表拒绝", () => {
    const key = [6,2,0,0,0,0,0,0,2,0,0,0,0,1,1,1];
    const fresh = () => Table.restore(key,ruleset);
    for (const move of ["punch","selfdestruct"]) {
      const s = play(fresh(),"dao",move);
      assert.equal(s.winner,"p1");
      assert.equal(s.players[0].hp,6);
    }
    assert.equal(play(fresh(),"dao","wave").players[1].hp,2);
    const bothLow = Table.restore([2,1,0,0,0,0,0,0,2,1,0,0,0,0,0,0],ruleset);
    const mutual = play(bothLow,"dao","dao");
    assert.equal(mutual.phase,"gameover");
    assert.equal(mutual.winner,null);
    const second = Table.restore([6,1,0,0,0,0,0,0,6,0,0,0,0,0,1,0],ruleset);
    const regained = play(second,"buyFist","absorb");
    assert.equal(regained.winner,"p1");
    assert.equal(regained.players[0].hasFist,true);
    const meta = Table.metadata(ruleset);
    assert.throws(() => Table.importEntries({
      ...meta, version:3, rulesVersion:"2026-12-08", fields:meta.fields+",remaining", entries:[]
    }),/策略版本/);
    if (ruleset === "standard") {
      assert.throws(() => Table.importEntries({
        ...meta, version:3, rulesVersion:"2026-12-12", fields:meta.fields+",remaining", entries:[]
      }),/策略版本/);
      assert.throws(() => Table.importEntries({
        ...meta, version:3, rulesVersion:"2026-12-09", fields:meta.fields+",remaining", entries:[]
      }),/策略版本/);
    }
  });
}

test("ver0.20 双人策略不匹配超出训练血量或自定义沉默阈值", () => {
  const table = Table.createTable();
  const standard = Engine.createGame({ruleset:"standard"});
  const options = Engine.getLegalActions(standard,"p1");
  const data = {
    ...table.metadata("standard"),
    entries:[{key:table.stateKey(standard,0),avg:options.map(() => 1/options.length)}]
  };
  table.importEntries(data);
  assert.ok(table.lookup(standard,"p1"));
  standard.players[1].hp = 7;
  assert.equal(table.lookup(standard,"p1"),null);
  standard.players[1].hp = 6;
  standard.players[1].silenceThreshold = 5;
  assert.equal(table.lookup(standard,"p1"),null);
});

for (const ruleset of ["standard","melee"]) {
  test(ruleset+" 多人残局只按存活的两个座位查表，保留回合和真实目标",()=>{
    const table=Table.createTable();
    const s=Engine.createGame({ruleset,players:[{},{hp:4},{},{hp:6,zan:1}]});
    s.round=19;
    const meta=table.metadata(ruleset);
    const pair={...s,players:[s.players[1],s.players[3]]};
    const options=Engine.getLegalActions(pair,"p4");
    const key=table.stateKey(pair,1).concat(7);
    const avg=options.map(o=>Number(o.type==="dian"));
    table.importEntries({...meta,version:3,fields:meta.fields+",remaining",entries:[{key,avg}]});
    assert.equal(table.choose(s,"p4"),null);
    for (const i of [0,2]) Object.assign(s.players[i],{alive:false,hp:0,silenceThreshold:10});
    const before=structuredClone(s);
    assert.deepEqual(table.choose(s,"p4"),{type:"dian",target:"p2"});
    assert.deepEqual(table.best(s,"p4"),{type:"dian",target:"p2"});
    assert.equal(table.choose(s,"p1"),null);
    assert.equal(table.choose(s,"p2"),null);
    assert.deepEqual(s,before);
    s.round++;
    assert.equal(table.choose(s,"p4"),null);
  });
}

test("联机显式路径先校验再启用，错误文件不能覆盖现有表",async t=>{
  const fs=require("node:fs"),path=require("node:path");
  const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"bzn-table-"));
  const prev=process.env.BOBOZAN_CFR_TABLE;
  t.after(()=>{
    if(prev===undefined) delete process.env.BOBOZAN_CFR_TABLE;
    else process.env.BOBOZAN_CFR_TABLE=prev;
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const table=Table.createTable(),s=Engine.createGame({});
  const avg=Engine.getLegalActions(s,"p1").map(o=>Number(o.type==="zan"));
  const file=process.env.BOBOZAN_CFR_TABLE=path.join(dir,"sample.json");
  fs.writeFileSync(file,JSON.stringify({...table.metadata("standard"),entries:[{key:table.stateKey(s,0),avg}]}));
  assert.equal(await table.preloadServer("standard"),true);
  fs.writeFileSync(file,'{"version":3}');
  assert.equal(await table.preloadServer("standard"),false);
  assert.deepEqual(table.choose(s,"p1"),{type:"zan"});
  const empty=Table.createTable();
  assert.equal(await empty.preloadServer("standard"),false);
  assert.equal(empty.choose(s,"p1"),null);
});
