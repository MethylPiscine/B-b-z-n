"use strict";

const test = require("node:test");
const assert = require("node:assert");
const Engine = require("../js/engine.js");
const AI = require("../js/ai.js");
const Table = require("../js/ai/table.js");

function twoPlayerState() {
  return Engine.createGame({ players: [{ name: "A" }, { name: "B" }] });
}

test("策略表：按状态键命中并返回带目标的操作", function () {
  const state = twoPlayerState();
  const legal = Engine.getLegalActions(state, "p1");
  const avg = legal.map(function (o) { return o.type === "dian" ? 1 : 0; });
  Table.loadEntries([{
    key: [6, 0, 0, 0, 0, 6, 0, 0, 0, 0],
    avg: avg
  }]);

  const move = Table.best(state, "p1");
  assert.equal(move.type, "dian");
  assert.equal(move.target, "p2");

  AI.setLevel("table");
  const viaAI = AI.best(state, "p1");
  assert.equal(viaAI.type, "dian");
  assert.equal(viaAI.target, "p2");
  AI.setLevel("hard");
});

test("策略表：支持 zanInf / 无限攒状态键", function () {
  const state = twoPlayerState();
  state.players[0].infinity = true;
  state.players[1].zan = 10;
  const legal = Engine.getLegalActions(state, "p1");
  const avg = legal.map(function (o) { return o.type === "nuke" ? 1 : 0; });
  const key = Table.keyOf(state, "p1").split(",").map(Number);
  assert.equal(key[4], 1);
  Table.loadEntries([{ key: key, avg: avg }]);
  const move = Table.choose(state, "p1", function () { return 0.5; });
  assert.equal(move.type, "nuke");
  assert.equal(move.target, undefined);
});

test("策略表：状态未覆盖或人数不符时返回 null，由 AI 回退", function () {
  Table.loadEntries([]);
  const state = twoPlayerState();
  assert.equal(Table.choose(state, "p1"), null);

  const three = Engine.createGame({ players: [{ name: "A" }, { name: "B" }, { name: "C" }] });
  assert.equal(Table.choose(three, "p1"), null);
});

test("策略表：合法动作数量不匹配时拒绝使用", function () {
  const state = twoPlayerState();
  Table.loadEntries([{
    key: [6, 0, 0, 0, 0, 6, 0, 0, 0, 0],
    avg: [1]
  }]);
  assert.equal(Table.choose(state, "p1"), null);
});

test("策略表：提高温度会抬高低概率招式", function () {
  const state = twoPlayerState();
  const legal = Engine.getLegalActions(state, "p1");
  const avg = legal.map(function (_, index) {
    if (index === 0) return 9;
    if (index === 1) return 1;
    return 0;
  });
  Table.loadEntries([{
    key: [6, 0, 0, 0, 0, 6, 0, 0, 0, 0],
    avg: avg
  }]);

  Table.setTemperature(1);
  const cold = Table.choose(state, "p1", function () { return 0.8; });
  assert.equal(cold.type, legal[0].type);

  Table.setTemperature(3);
  const hot = Table.choose(state, "p1", function () { return 0.8; });
  assert.equal(hot.type, legal[1].type);
  Table.setTemperature(1);
});
