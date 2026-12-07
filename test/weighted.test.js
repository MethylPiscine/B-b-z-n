"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");
const AI = require("../js/ai.js");
const Weighted = require("../js/ai/weighted.js");
const CFR = require("../js/ai/cfr.js");

function makeGame(players) {
  return Engine.createGame({
    players: players.map(function (cfg, index) {
      return Object.assign({ id: "p" + (index + 1), name: "P" + (index + 1) }, cfg || {});
    })
  });
}

function lcg(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test("权重审计：10 攒时核弹权重高于海啸", function () {
  const s = makeGame([{ zan: 10 }, { zan: 10 }, { zan: 10 }]);
  const scored = Weighted.scoredOptions(s, "p1");
  const byType = {};
  scored.forEach(function (item) { byType[item.opt.type] = Math.max(byType[item.opt.type] || 0, item.w); });
  assert.ok(byType.nuke > byType.haixiao, "核弹应高于海啸：nuke=" + byType.nuke + " haixiao=" + byType.haixiao);
  assert.ok(byType.nuke > 0);
});

test("纯权重随机：覆盖全部合法技能，出招合法", function () {
  const s = makeGame([{ zan: 10 }, { zan: 10 }, { zan: 10 }]);
  AI.setLevel("selfplay");
  const rng = lcg(12345);
  const legal = new Set(Engine.getLegalActions(s, "p1").map(function (o) { return o.type; }));
  const seen = new Set();
  for (let i = 0; i < 1200; i++) {
    const move = AI.choose(s, "p1", rng);
    assert.ok(legal.has(move.type), "非法操作 " + move.type);
    seen.add(move.type);
  }
  assert.ok(seen.has("nuke"), "应采样到核弹");
  assert.ok(seen.has("haixiao"), "应采样到海啸");
  assert.ok(seen.has("closure") || seen.has("barrier"), "应覆盖新防御技能");
  AI.setLevel("hard");
});

test("CFR：候选集包含核弹等全部合法技能", function () {
  const s = makeGame([{ zan: 10 }, { zan: 10 }, { zan: 10 }]);
  const st = CFR.strategy(s, "p1", { iterations: 200 });
  const types = st.actions.map(function (a) { return a.opt.type; });
  assert.ok(types.indexOf("nuke") >= 0, "CFR 候选应包含核弹");
  assert.ok(types.indexOf("haixiao") >= 0, "CFR 候选应包含海啸");
  const sum = st.probs.reduce(function (a, b) { return a + b; }, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6);
});
