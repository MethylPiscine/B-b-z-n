"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");
const Personality = require("../js/ai/personality.js");

function makeGame(players) {
  return Engine.createGame({
    players: players.map(function (cfg, index) {
      return Object.assign({ id: "p" + (index + 1), name: "P" + (index + 1) }, cfg || {});
    })
  });
}

test("人格占位：五类人格已移除，未知值统一回落到默认", function () {
  assert.deepEqual(Personality.KEYS, ["default"]);
  assert.equal(Personality.normalize("collective"), "default");
  assert.equal(Personality.normalize("unknown"), "default");
  const s = makeGame([{ personality: "spiteful" }, {}]);
  assert.equal(Personality.get(s, "p1"), "default");
});

test("占位目标：优先残血，否则打领先者", function () {
  const s = makeGame([{}, { zan: 5 }, { hp: 2 }]);
  assert.equal(Personality.pickTarget("default", s, "p1").id, "p3");

  const t = makeGame([{}, { zan: 5 }, { hp: 6 }]);
  assert.equal(Personality.pickTarget("default", t, "p1").id, "p2");
});

test("名次感知：平局 > 输，死亡顺序越晚越好", function () {
  // 3 人：p3 存活第一，p2 第 4 回合死，p1 第 2 回合死
  const s = makeGame([{}, {}, {}]);
  s.phase = "gameover";
  s.players[0].alive = false; s.players[0].deathRound = 2; s.players[0].deathTier = 0;
  s.players[1].alive = false; s.players[1].deathRound = 4; s.players[1].deathTier = 0;
  s.players[2].alive = true;
  s.ranking = Engine.computeRanking(s);

  const p1 = Personality.rankingScore(s, "p1");
  const p2 = Personality.rankingScore(s, "p2");
  const p3 = Personality.rankingScore(s, "p3");
  assert.equal(p3, 1, "独自存活应为满分");
  assert.ok(p2 > p1, "死亡越晚名次越高");
  assert.ok(p1 >= 0 && p1 < p2);

  // 2 人同时倒下 = 平局，分数高于“严格输”
  const draw = makeGame([{}, {}]);
  draw.phase = "gameover";
  draw.players.forEach(function (p) {
    p.alive = false;
    p.deathRound = 5;
    p.deathTier = 0;
  });
  draw.ranking = Engine.computeRanking(draw);
  const drawScore = Personality.rankingScore(draw, "p1");
  assert.ok(drawScore > p1, "平局应好于最后一名");
  assert.ok(drawScore < 1, "平局不应等于胜利");
  assert.equal(Personality.evaluate(draw, "p1"), drawScore);
});
