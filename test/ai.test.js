"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");
const AI = require("../js/ai.js");
const cases = AI.strategies.cases;

test("Hard 模拟分支隔离，完整历史、存档与逐回合复盘保持原样", () => {
  const files = require("../js/game-files.js");
  const search = AI.strategies.search;
  const state = Engine.createGame();
  const initial = structuredClone(state.players);
  const snapshots = [];
  for (let round = 1; round <= 9; round++) {
    const before = structuredClone(state.players);
    Engine.resolveRound(state, [{type: round === 9 ? "zan10" : "defense"}, {type:"defense"}]);
    snapshots.push(files.snapshot(state, before));
    Engine.beginRound(state);
  }
  assert.ok(state.activatedFlaws.length);
  const save = () => files.stringify(files.match(state, initial, snapshots));
  const archive = save();
  const original = structuredClone(state);
  function freeze(value) {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return;
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  freeze(state);
  const scores = search.scoreCandidates(state, "p2");
  assert.ok(scores.length);
  assert.deepEqual(scores, search.scoreCandidates(original, "p2"));
  assert.deepEqual(search.choose(state, "p2", () => 0.1), search.choose(original, "p2", () => 0.1));
  assert.deepEqual(state, original);
  const replay = files.readMatch(save());
  const baseline = files.readMatch(archive);
  assert.equal(replay.history.length, 9);
  assert.deepEqual(replay.history, original.history);
  assert.deepEqual(replay.snapshots, baseline.snapshots);
  for (let round = 1; round <= 10; round++) {
    assert.deepEqual(files.positionAt(replay, round), files.positionAt(baseline, round));
  }
});

/* ------------------------------------------------------------------ *
 * 测试辅助
 * ------------------------------------------------------------------ */

function makeGame(players) {
  return Engine.createGame({
    mode: "ai",
    players: players.map(function (cfg, index) {
      return Object.assign({
        id: "p" + (index + 1),
        name: "P" + (index + 1),
        isAI: index === 1
      }, cfg || {});
    })
  });
}

function p(state, id) {
  return Engine.getPlayer(state, id);
}

function play(state, actions) {
  return Engine.resolveRound(state, actions);
}

function next(state) {
  Engine.beginRound(state);
}

/* ------------------------------------------------------------------ *
 * 利己性测试
 * ------------------------------------------------------------------ */

test("开局双方 0 攒：电脑不应空防御，应攒或点", function () {
  const s = makeGame([{}, {}]);
  const move = AI.best(s, "p2");
  assert.ok(["zan", "dian"].indexOf(move.type) >= 0, "实际是 " + move.type);
  assert.notEqual(move.type, "defense");
});

test("破绽且资源大优：电脑应无行动，绝不无谓自爆", function () {
  const s = makeGame([{ zan: 0 }, { zan: 10, flaw: 1 }]);
  const move = AI.best(s, "p2");
  assert.equal(move.type, "noop");
});

test("10 攒在手：能击杀时果断开火（枪更省，火球也可）", function () {
  const s = makeGame([{ zan: 0 }, { zan: 10 }]);
  const move = AI.best(s, "p2");
  assert.ok(["qiang", "fireball", "haixiao", "chui", "sheshen", "nuke"].indexOf(move.type) >= 0,
    "期望用能击杀的攻击终结，实际是 " + move.type);
});

test("对手 2 血：优先用刀/枪补刀", function () {
  const s = makeGame([{ zan: 0, hp: 2 }, { zan: 1 }]);
  const move = AI.best(s, "p2");
  assert.ok(["dao", "qiang"].indexOf(move.type) >= 0, "期望刀或枪补刀，实际是 " + move.type);
});

test("对手 1 血：免费点即可补掉", function () {
  const s = makeGame([{ zan: 0, hp: 1 }, { zan: 0 }]);
  const move = AI.best(s, "p2");
  assert.equal(move.type, "dian");
});

test("玩家点、电脑十攒的完整对局：破绽轮等待，下一回合终结", function () {
  // 第 1 回合：玩家点（1 伤），电脑十攒（10 攒 + 后置破绽）
  const s = makeGame([{}, {}]);
  play(s, [
    { type: "dian", target: "p2" },
    { type: "zan10" }
  ]);

  assert.equal(p(s, "p2").zan, 10);
  assert.equal(p(s, "p2").hp, 5, "玩家点打掉电脑 1 血");
  assert.equal(p(s, "p2").pendingFlaw, 1);

  // 第 2 回合：电脑处于破绽，只能自爆或无行动
  next(s);
  assert.equal(p(s, "p2").flaw, 1);
  const flawMove = AI.best(s, "p2");
  assert.equal(flawMove.type, "noop", "破绽轮应等待，而不是自爆送掉大优局");

  play(s, [
    { type: "noop" },
    { type: "noop" }
  ]);

  // 第 3 回合：破绽结束，10 攒在手，用能击杀的攻击终结
  next(s);
  assert.equal(p(s, "p2").flaw, 0);
  const killMove = AI.best(s, "p2");
  assert.ok(["qiang", "fireball", "haixiao", "chui", "sheshen", "nuke"].indexOf(killMove.type) >= 0,
    "10 攒在手、玩家 6 血，应用能击杀的攻击终结，实际是 " + killMove.type);
});

test("电脑被十攒破绽困住时不会自爆（多局随机抽样）", function () {
  const s = makeGame([{ zan: 0, hp: 5 }, { zan: 8, flaw: 2 }]);
  for (let i = 0; i < 200; i++) {
    const move = AI.choose(s, "p2", function () { return (i + 0.5) / 201; });
    assert.equal(move.type, "noop", "第 " + i + " 次随机选择应为无行动");
  }
});

test("被吸过一次后，电脑不会继续送攒", function () {
  const s = makeGame([{}, {}]);
  // 玩家开局吸，电脑攒 → 玩家得到 1 攒
  play(s, [
    { type: "absorb", target: "p2" },
    { type: "zan" }
  ]);
  next(s);

  const move = AI.best(s, "p2");
  assert.equal(["zan", "zan10", "zanInf"].indexOf(move.type), -1,
    "刚被吸过，不应马上再送攒，实际是 " + move.type);
});

test("玩家连续攒到 3 攒时，电脑改用攒类挡海啸，而不是继续防御", function () {
  // 这个测试验证搜索本身；先清空案例库，避免示例案例覆盖
  cases.clear();
  try {
    const s = makeGame([{}, {}]);

    // T1：玩家吸，电脑攒
    play(s, [
      { type: "absorb", target: "p2" },
      { type: "zan" }
    ]);
    next(s);

    // T2：玩家继续攒，电脑按最优走
    play(s, [
      { type: "zan" },
      AI.best(s, "p2")
    ]);
    next(s);

    // T3：玩家再攒到 3，电脑按最优走
    play(s, [
      { type: "zan" },
      AI.best(s, "p2")
    ]);
    next(s);

    // T4：玩家 3 攒，防御已经挡不住海啸；电脑应改用攒类
    assert.equal(p(s, "p1").zan, 3);
    const move = AI.best(s, "p2");
    assert.equal(move.type, "zan", "应使用攒类抵御海啸，实际是 " + move.type);
  } finally {
    cases.load(cases.examples);
  }
});

test("案例库：默认示例命中吸，add/clear/load 可用", function () {
  const s = makeGame([{}, {}]);
  play(s, [
    { type: "absorb", target: "p2" },
    { type: "zan" }
  ]);
  next(s);

  // 默认示例：对手 1 攒、自己 0 攒 → 返回吸
  const defaultMove = cases.strategy(s, "p2");
  assert.equal(defaultMove.type, "absorb");
  assert.equal(defaultMove.target, "p1");

  // 清空后不命中
  cases.clear();
  assert.equal(cases.strategy(s, "p2"), null);

  // 自定义案例
  cases.add({
    feature: cases.featureOf(s, "p2"),
    action: { type: "dian", target: "opp" }
  });
  const customMove = cases.strategy(s, "p2");
  assert.equal(customMove.type, "dian");
  assert.equal(customMove.target, "p1");

  // 恢复默认示例
  cases.load(cases.examples);
  assert.equal(cases.strategy(s, "p2").type, "absorb");
});

test("AI 入口默认 hard，且可切换策略", function () {
  assert.equal(AI.getLevel(), "hard");
  assert.ok(AI.strategies.heuristic);
  assert.ok(AI.strategies.search);
  assert.ok(AI.strategies.cases);

  AI.setLevel("normal");
  assert.equal(AI.getLevel(), "normal");
  AI.setLevel("hard");
  assert.equal(AI.getLevel(), "hard");
});
