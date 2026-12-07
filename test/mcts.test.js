"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");
const MCTS = require("../js/ai/mcts.js");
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

test("MCTS：返回合法动作且目标有效", function () {
  const s = makeGame([{ zan: 2 }, { hp: 5 }, { zan: 1 }]);
  const move = MCTS.best(s, "p1");
  assert.ok(legalTypes(s, "p1").indexOf(move.type) >= 0, "非法操作 " + move.type);

  if (move.target) {
    const t = Engine.getPlayer(s, move.target);
    assert.ok(t && t.alive && t.id !== "p1");
  }
  if (move.targets) {
    assert.equal(move.targets.length, 2);
    move.targets.forEach(function (id) {
      const t = Engine.getPlayer(s, id);
      assert.ok(t && t.alive && t.id !== "p1");
    });
  }
});

test("MCTS：根候选会考虑不同目标", function () {
  const s = makeGame([{ zan: 1 }, {}, {}]);
  const candidates = MCTS.rootCandidates(s, "p1");
  const qiangTargets = candidates
    .filter(function (c) { return c.type === "qiang" && c.target; })
    .map(function (c) { return c.target; });
  assert.ok(qiangTargets.indexOf("p2") >= 0);
  assert.ok(qiangTargets.indexOf("p3") >= 0);
});

test("MCTS：8 人局能给出合法动作", function () {
  const players = [];
  for (let i = 0; i < 8; i++) players.push({ zan: i % 3, hp: 6 });
  const s = makeGame(players);
  const move = AI.choose(s, "p1");
  assert.ok(legalTypes(s, "p1").indexOf(move.type) >= 0, "8 人局非法操作 " + move.type);
});

test("入口在 3 人局走 MCTS，不崩溃", function () {
  const s = makeGame([{ zan: 1 }, { zan: 2 }, { zan: 0, hp: 4 }]);
  const move = AI.choose(s, "p1");
  assert.ok(legalTypes(s, "p1").indexOf(move.type) >= 0);
});
