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
