"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");
const LevelK = require("../js/ai/levelk.js");
const CFR = require("../js/ai/cfr.js");
const Multi = require("../js/ai/multiplayer.js");
const AI = require("../js/ai.js");

function makeGame(players) {
  return Engine.createGame({
    players: players.map(function (cfg, index) {
      return Object.assign({ id: "p" + (index + 1), name: "P" + (index + 1) }, cfg || {});
    })
  });
}

function legalTypes(state, id) {
  return Engine.getLegalActions(state, id).map(function (o) { return o.type; });
}

function round(state, actions) {
  state.history.push({ round: state.history.length + 1, actions: actions });
}

function attack(playerId, type, target) {
  return { playerId: playerId, type: type, category: "attack", target: target };
}

/* ------------------------------------------------------------------ *
 * Level-k
 * ------------------------------------------------------------------ */

test("Level-k：L1/L2 都返回合法动作", function () {
  const s = makeGame([{ zan: 1 }, { zan: 2 }, { hp: 4 }]);

  const l1 = LevelK.best(s, "p1", 1);
  assert.ok(legalTypes(s, "p1").indexOf(l1.type) >= 0, "L1 非法操作 " + l1.type);

  const l2 = LevelK.best(s, "p1", 2);
  assert.ok(legalTypes(s, "p1").indexOf(l2.type) >= 0, "L2 非法操作 " + l2.type);

  const scores = LevelK.scoreCandidates(s, "p1", 2);
  assert.ok(scores.length > 0);
  assert.ok(scores.every(function (item) { return isFinite(item.value); }));
});

test("Level-k：L1 会针对 L0 的最可能动作做回应", function () {
  const s = makeGame([{ zan: 2 }, { hp: 2 }, { zan: 1 }]);
  const scores = LevelK.level1Scores(s, "p1");
  assert.ok(scores.length > 0);
  const best = scores.slice().sort(function (a, b) { return b.value - a.value; })[0];
  assert.ok(best.value > -1, "L1 应给出有限收益");
});

/* ------------------------------------------------------------------ *
 * CFR
 * ------------------------------------------------------------------ */

test("CFR：2x2 零和矩阵收敛到近似纳什混合", function () {
  // 行收益 [[3,0],[0,1]]，纳什：行以 0.25 概率选第一行
  const probs = CFR.solveMatrix([[3, 0], [0, 1]], 20000);
  assert.ok(Math.abs(probs[0] - 0.25) < 0.05, "第一行概率应接近 0.25，实际 " + probs[0]);
  assert.ok(Math.abs(probs[0] + probs[1] - 1) < 1e-9);
});

test("CFR：对真实局面给出合法的混合策略", function () {
  const s = makeGame([{ zan: 2 }, { zan: 1 }, { hp: 4 }]);
  const result = CFR.strategy(s, "p1");

  assert.ok(result.actions.length > 0);
  assert.equal(result.probs.length, result.actions.length);
  const sum = result.probs.reduce(function (a, b) { return a + b; }, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6, "概率和应为 1，实际 " + sum);
  assert.ok(result.probs.every(function (p) { return p >= 0; }));

  const move = CFR.choose(s, "p1");
  assert.ok(legalTypes(s, "p1").indexOf(move.type) >= 0, "CFR 非法操作 " + move.type);
});

test("入口：CFR 路由与 expert 难度都能给出合法动作", function () {
  const s = makeGame([{ zan: 1 }, { zan: 2 }, { hp: 4 }]);

  const move = AI.choose(s, "p1");
  assert.ok(legalTypes(s, "p1").indexOf(move.type) >= 0);

  AI.setLevel("expert");
  const expertMove = AI.choose(s, "p1");
  assert.ok(legalTypes(s, "p1").indexOf(expertMove.type) >= 0);
  AI.setLevel("hard");
});
