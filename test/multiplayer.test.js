"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");
const Multi = require("../js/ai/multiplayer.js");
const AI = require("../js/ai.js");

/* ------------------------------------------------------------------ *
 * 测试辅助
 * ------------------------------------------------------------------ */

function makeGame(players) {
  return Engine.createGame({
    players: players.map(function (cfg, index) {
      return Object.assign({
        id: "p" + (index + 1),
        name: "P" + (index + 1)
      }, cfg || {});
    })
  });
}

function p(state, id) {
  return Engine.getPlayer(state, id);
}

function legalTypes(state, id) {
  return Engine.getLegalActions(state, id).map(function (o) { return o.type; });
}

/* ------------------------------------------------------------------ *
 * 多人 AI
 * ------------------------------------------------------------------ */

test("三人 AI 混战能正常跑完并分出胜负（带回合上限）", function () {
  const s = makeGame([{}, {}, {}]);
  let rounds = 0;
  while (s.phase !== "gameover" && rounds < 60) {
    // 走入口（2 人残局时自动切回双人搜索）
    const moves = s.players.map(function (pl) {
      if (!pl.alive) return null;
      return AI.choose(s, pl.id);
    });
    Engine.resolveRound(s, moves);
    if (s.phase !== "gameover") Engine.beginRound(s);
    rounds++;
  }
  assert.equal(s.phase, "gameover");
  assert.ok(rounds <= 25, "回合上限应在 25 回合内生效，实际 " + rounds);
});

test("多人 AI：能打死的残血优先作为攻击目标", function () {
  const s = makeGame([{ zan: 1 }, { hp: 20 }, { hp: 6 }]);
  // P1 能出枪（6 伤），P3 只有 6 血 → 可击杀
  const target = Multi.pickTarget(s, "p1");
  assert.equal(target.id, "p3");
});

test("多人 AI：打不死任何人时，挑攒最多的威胁", function () {
  const s = makeGame([{ zan: 0 }, { zan: 3 }, { zan: 0 }]);
  const target = Multi.pickTarget(s, "p1");
  assert.equal(target.id, "p2");
});

test("多人 AI：每个电脑返回的操作都合法", function () {
  const s = makeGame([{ zan: 0, hp: 3 }, { zan: 1 }, { zan: 4 }]);
  s.players.forEach(function (pl) {
    const move = Multi.choose(s, pl.id);
    const legal = Engine.getLegalActions(s, pl.id);
    assert.ok(legal.some(function (opt) { return opt.type === move.type; }),
      pl.id + " 返回了非法操作 " + move.type);
    if (move.target) {
      const other = s.players.find(function (x) { return x.id === move.target; });
      assert.ok(other && other.alive && other.id !== pl.id, pl.id + " 的目标无效");
    }
  });
});

test("入口自动路由：3 人局走多人策略，不崩溃", function () {
  const s = makeGame([{ zan: 1 }, { zan: 2 }, { zan: 0, hp: 4 }]);
  const move = AI.choose(s, "p1");
  const legal = Engine.getLegalActions(s, "p1");
  assert.ok(legal.some(function (opt) { return opt.type === move.type; }),
    "3 人局入口应给出合法操作，实际是 " + move.type);
});

test("多人决策不改原局面，跨空席与两套规则保持合法，查询可复现", () => {
  for (const ruleset of ["standard","melee"]) {
    const s = Engine.createGame({ruleset,players:Array.from({length:8},(_,i)=>({zan:i%5}))});
    s.players[1].alive = false;
    s.players[1].hp = 0;
    const before = structuredClone(s);
    const id = s.players[6].id;
    const rows = Multi.distribution(s,id);
    assert.deepEqual(Multi.distribution(s,id),rows);
    assert.ok(Math.abs(rows.reduce((sum,row)=>sum+row.prob,0)-1)<1e-9);
    assert.deepEqual(AI.best(s,id),Multi.best(s,id));
    assert.ok(Engine.getLegalActions(s,id).some(o=>o.type===AI.choose(s,id,()=>0.5).type));
    assert.deepEqual(s,before);
  }
});
