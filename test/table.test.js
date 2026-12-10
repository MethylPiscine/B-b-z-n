"use strict";

const test = require("node:test");
const assert = require("node:assert");
const Engine = require("../js/engine.js");
const AI = require("../js/ai.js");
const Table = require("../js/ai/table.js");

function twoPlayerState() {
  return Engine.createGame({ players: [{ name: "A" }, { name: "B" }] });
}

test("出招温度只调整查表采样，保留原始概率与零概率动作", () => {
  const table = Table.createTable();
  const state = twoPlayerState();
  const avg = Engine.getLegalActions(state, "p1").map(o =>
    o.type === "zan" ? 0.9 : o.type === "dian" ? 0.1 : 0);
  table.importEntries({ ...table.metadata("standard"), entries: [{ key: table.stateKey(state, 0), avg }] });
  const pick = roll => table.choose(state, "p1", () => roll).type;
  assert.equal(pick(0.8), "zan");
  table.setTemperature(2);
  assert.equal(pick(0.749), "zan");
  assert.equal(pick(0.751), "dian");
  table.setTemperature(3);
  assert.equal(pick(0.7), "dian");
  for (const t of [0.9, 3.1, NaN]) assert.throws(() => table.setTemperature(t), RangeError);
  table.setTemperature(1);
  assert.equal(pick(0.8), "zan");
  assert.equal(table.lookup(state, "p1").probs[0], 0.9);
});

test("大表分块导入：跨块读取，末尾损坏或跨块重复时保留已选表", async () => {
  const table = Table.createTable();
  const state = twoPlayerState();
  const key = table.stateKey(state, 0);
  const avg = Engine.getLegalActions(state, "p1").map(o => Number(o.type === "dian"));
  const row = JSON.stringify({ key, avg });
  const prefix = JSON.stringify(table.metadata("standard")).slice(0, -1) + ',"entries":[';
  const padding = " ".repeat(1024 * 1024);
  const next = JSON.stringify({ key: [5, ...key.slice(1)], avg });
  const file = new Blob([prefix, row, ",", padding, next, "]}"]);
  assert.equal(await table.importFile(file, "standard"), 2);
  await assert.rejects(table.importFile(file, "melee"), /模式/);
  for (const tail of [row + "]}", next + ",]}", next + "]", next + "]}x"]) {
    await assert.rejects(table.importFile(new Blob([prefix, row, ",", padding, tail]), "standard"));
    assert.equal(table.size(), 2);
    assert.equal(table.choose(state, "p1").type, "dian");
  }
});

test("自选策略表整表验证失败时保留上次成功导入的策略", function () {
  const state = twoPlayerState();
  const key = Table.keyOf(state, "p1").split(",").map(Number);
  const avg = Engine.getLegalActions(state, "p1").map(a => Number(a.type === "dian"));
  const entry = { key, avg };
  assert.equal(Table.importEntries([entry]), 1);
  for (const invalid of [[], {}, [null], [entry, entry], [{key, avg:[1]}],
    [{key, avg:avg.map(() => 0)}], [{key, avg:avg.map(() => -1)}]]) {
    assert.throws(() => Table.importEntries(invalid));
    assert.equal(Table.choose(state, "p1", () => 0).type, "dian");
  }
});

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
