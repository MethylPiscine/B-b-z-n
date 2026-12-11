"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");

function makeGame(players) {
  return Engine.createGame({
    mode: "hotseat",
    players: players.map(function (cfg, index) {
      return Object.assign({ id: "p" + (index + 1), name: "P" + (index + 1) }, cfg || {});
    })
  });
}

function p(state, id) { return Engine.getPlayer(state, id); }

test("吸到蓄力受到 6 点伤害，存活也会打断蓄力", () => {
  const s = makeGame([{}, { hp: 10 }]);
  Object.assign(p(s, "p1"), { hasFist: true, fistsReceived: 1 });
  Engine.resolveRound(s, [act("chargeFist"), act("absorb", "p1")]);
  assert.equal(p(s, "p2").hp, 4);
  assert.equal(p(s, "p1").chargedRound, null);
  assert.equal(p(s, "p1").hasFist, true);
});

test("蓄力和出拳路径的拳风按来源叠加", () => {
  for (const [actions, hp] of [
    [[act("chargeFist"), act("punch", "p1"), act("noop"), act("absorb", "p1")], 15],
    [[act("punch", "p3"), act("punch", "p3"), act("noop"), act("absorb", "p3")], 12],
    [[act("punch", "p3"), act("noop"), act("noop"), act("absorb", "p1")], 21]
  ]) {
    const s = makeGame(Array.from({ length: 4 }, () => ({ hp: 30 })));
    s.round = 2;
    for (const player of s.players.slice(0, 2)) {
      Object.assign(player, { hasFist: true, fistsReceived: 1, chargedRound: 1 });
    }
    Engine.resolveRound(s, actions);
    assert.equal(p(s, "p4").hp, hp);
  }
});
for (const [ruleset, cap] of [["standard", 25], ["melee", 6]]) {
  test(ruleset + "：第 25 回合完整结算，按血量决胜，淘汰者保留名次", () => {
    const s = Engine.createGame({ ruleset, players: [{ zan: 99 }, { hp: 4 }, { hp: 1 }] });
    assert.equal(s.players[0].zan, cap);
    for (let round = 1; round < 25; round++) {
      Engine.resolveRound(s, [act("zan"), act("defense"), act("defense")]);
      assert.equal(s.players[0].zan, cap);
      assert.equal(s.phase, "resolved");
      Engine.beginRound(s);
    }
    Engine.resolveRound(s, [act("dian", "p3"), act("defense"), act("zan")]);
    assert.equal(s.phase, "gameover");
    assert.equal(s.winner, "p1");
    assert.deepEqual(s.ranking.map(row => row.rank), [1, 2, 3]);
    Engine.beginRound(s);
    assert.equal(s.round, 25);
  });
  test(ruleset + "：终局血量优先，其次攒数，两项相同并列", () => {
    for (const [players, winner] of [
      [[{hp: 6}, {hp: 5, zan: cap}], "p1"],
      [[{zan: 1}, {zan: 2}], "p2"],
      [[{zan: 2}, {zan: 2}], null]
    ]) {
      const s = Engine.createGame({ruleset, players});
      s.round = 25;
      Engine.resolveRound(s, [act("defense"), act("defense")]);
      assert.equal(s.winner, winner);
    }
  });
}

test("第 25 回合只剩一人时仍然独赢", () => {
  const s = makeGame([{}, {hp: 1}]);
  s.round = 25;
  Engine.resolveRound(s, [act("dian", "p2"), act("zan")]);
  assert.equal(s.winner, "p1");
});

test("十攒、吸攒和多次封闭回攒均受上限约束", () => {
  const s = makeGame([{zan: 24}, {zan: 22}, {}, {zan: 25}, {zan: 2}, {zan: 2}]);
  Engine.resolveRound(s, [act("zan10"), act("absorb", "p3"), act("zan10"),
    act("closure"), act("taunt", "p4"), act("taunt", "p4")]);
  assert.deepEqual(s.players.map(player => player.zan), [25, 25, 0, 25, 0, 0]);
  assert.equal(p(s, "p1").pendingFlaw, 1);
});
function act(type, target) {
  const action = { type: type };
  if (target) action.target = target;
  return action;
}

test("封闭：完全抵御摄神，并按精神判定获得 1 攒", function () {
  const s = makeGame([{ zan: 5 }, { zan: 1 }, {}]);
  Engine.resolveRound(s, [act("sheshen"), act("closure"), act("noop")]);
  assert.equal(p(s, "p2").hp, 6, "封闭应挡住摄神");
  assert.equal(p(s, "p2").zan, 1, "1 攒支付封闭，再因精神判定 +1");
  assert.equal(p(s, "p3").alive, false, "第三人仍吃摄神");
});

test("结界：完全抵御核弹", function () {
  const s = makeGame([{ zan: 6 }, { zan: 4 }]);
  Engine.resolveRound(s, [act("nuke"), act("barrier")]);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p1").zan, 0);
});

test("闪避花 1 攒，挡点、枪、火球、嘲讽，但挡不住刀和海啸", () => {
  for (const [attack, hp] of [["dian",6], ["qiang",6], ["fireball",6], ["taunt",6], ["dao",4], ["haixiao",0]]) {
    const s = makeGame([{zan:3}, {zan:1}]);
    Engine.resolveRound(s, [act(attack), act("flash")]);
    assert.equal(p(s, "p2").hp, hp, attack);
    assert.equal(p(s, "p2").zan, 0, attack);
  }
});

test("结界只需 3 攒，攒不足时不可用", () => {
  const s = makeGame([{zan:2}, {zan:3}]);
  assert.ok(!Engine.getLegalActions(s, "p1").some(a => a.type === "barrier"));
  assert.equal(Engine.getLegalActions(s, "p2").find(a => a.type === "barrier").cost, 3);
  Engine.resolveRound(s, [act("fireball"), act("barrier")]);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p2").zan, 0);
});

test("反弹：核弹被反弹，反弹者死亡，攻击者受原伤害", function () {
  const s = makeGame([{ zan: 6 }, { zan: 1 }]);
  Engine.resolveRound(s, [act("nuke"), act("reflect")]);
  assert.equal(p(s, "p1").alive, false, "攻击者应被反弹死");
  assert.equal(p(s, "p2").alive, false, "反弹者依然死亡");
  assert.equal(s.winner, null);
});

test("反弹：重锤被反弹，反弹者死亡，攻击者受原伤害", function () {
  const s = makeGame([{ zan: 4 }, { zan: 1 }]);
  Engine.resolveRound(s, [act("chui"), act("reflect")]);
  assert.equal(p(s, "p1").alive, false);
  assert.equal(p(s, "p2").alive, false);
});

test("摄神 vs 重锤：部分抵消，摄神使用者 0 伤害，重锤使用者受 4", function () {
  const s = makeGame([{ zan: 5 }, { zan: 4 }, { hp: 40 }]);
  Engine.resolveRound(s, [act("sheshen"), act("chui"), act("noop")]);
  assert.equal(p(s, "p1").hp, 6, "摄神使用者不受重锤伤害");
  assert.equal(p(s, "p2").hp, 2, "重锤使用者受 4 点");
  assert.equal(p(s, "p2").pendingFlaw, 0, "部分命中的摄神只造成伤害");
  assert.equal(p(s, "p3").hp, 7, "第三人受到两次攻击：18 + 15");
});

test("海啸 vs 火球：指向海啸使用者时火球无效，火球使用者受 3", function () {
  const s = makeGame([{ zan: 3 }, { zan: 2 }, { hp: 40 }]);
  Engine.resolveRound(s, [act("haixiao"), act("fireball", "p1"), act("noop")]);
  assert.equal(p(s, "p1").hp, 6, "海啸使用者不受火球伤害");
  assert.equal(p(s, "p2").hp, 3, "火球使用者受海啸 3 点");
  assert.equal(p(s, "p3").hp, 34, "第三人只吃海啸 6 点");
});

test("海啸 vs 火球：不指向海啸使用者时不发生部分抵消", function () {
  const s = makeGame([{ zan: 3 }, { zan: 2 }, { hp: 40 }]);
  Engine.resolveRound(s, [act("haixiao"), act("fireball", "p3"), act("noop")]);
  assert.equal(p(s, "p1").hp, 6);
  assert.equal(p(s, "p2").hp, 0, "海啸应直接打死火球使用者");
  assert.equal(p(s, "p3").hp, 22, "第三人吃海啸 6 + 火球 12");
});

test("希望人没事：取消摄神，摄神使用者反噬", function () {
  const s = makeGame([{ zan: 5 }, { zan: 1 }, {}]);
  Engine.resolveRound(s, [act("sheshen"), act("xiwang"), act("noop")]);
  assert.equal(p(s, "p1").hp, 6);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p3").hp, 6);
  assert.equal(p(s, "p3").pendingFlaw, 0);
  assert.equal(p(s, "p1").pendingFlaw, 1, "摄神使用者反噬受到后置 1 回合破绽");
});

test("结界：挡自爆的相邻伤害", function () {
  const s = makeGame([{}, { zan: 4 }, {}]);
  Engine.resolveRound(s, [act("selfdestruct"), act("barrier"), act("noop")]);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p3").hp, 3);
  assert.equal(p(s, "p1").alive, false);
});

test("封闭：不挡物理攻击", function () {
  const s = makeGame([{ zan: 1 }, { zan: 1 }]);
  Engine.resolveRound(s, [act("qiang"), act("closure")]);
  assert.equal(p(s, "p2").hp, 0);
});

test("封闭：海啸属于精神攻击，应被完全抵御并获得 1 攒", function () {
  const s = makeGame([{ zan: 3 }, { zan: 1 }, { hp: 40 }]);
  Engine.resolveRound(s, [act("haixiao"), act("closure"), act("noop")]);
  assert.equal(p(s, "p2").hp, 6, "封闭应挡住海啸");
  assert.equal(p(s, "p2").zan, 1, "支付 1 攒后再因精神判定 +1");
  assert.equal(p(s, "p3").hp, 34, "第三人仍吃海啸 6 点");
});

test("嘲讽逐发判断双枪互攻，并沿吸的实际路径结算", () => {
  const shot = { type: "qiang", targets: ["p1", "p3"] };
  const state = makeGame([{ zan: 2 }, { zan: 2 }, {}]);
  Engine.resolveRound(state, [act("taunt", "p2"), shot, act("noop")]);
  assert.deepEqual(state.players.map(p => p.hp), [6, 4, 0]);
  const redirected = makeGame([{ zan: 2 }, { zan: 1 }, {}]);
  Engine.resolveRound(redirected, [act("taunt", "p2"), act("qiang", "p1"), act("absorb", "p1")]);
  assert.deepEqual(redirected.players.map(p => p.hp), [6, 6, 0]);
});

test("嘲讽能被攒类或精神防御抵挡，普通防御无效", () => {
  for (const defense of ["zan", "zan10", "zanInf", "closure", "barrier", "defense"]) {
    const s = makeGame([{ zan: 2 }, { zan: 4 }]);
    Engine.resolveRound(s, [act("taunt"), act(defense)]);
    assert.equal(s.players[1].hp, defense === "defense" ? 0 : 6);
    if (defense === "closure") assert.equal(s.players[1].zan, 4);
  }
});

test("购拳按分配时生存状态结算，多名吸取者各得一拳", () => {
  const s = makeGame([{ zan: 1 }, {}, {}]);
  Engine.resolveRound(s, [act("buyFist"), act("absorb", "p1"), act("absorb", "p1")]);
  assert.deepEqual(s.players.map(p => p.fistsReceived), [0, 1, 1]);
  assert.equal(s.players[0].zan, 0);
  const dead = makeGame([{ hp: 2, zan: 1 }, {}, { zan: 1 }]);
  Engine.resolveRound(dead, [act("buyFist"), act("absorb", "p1"), act("dao", "p1")]);
  assert.equal(dead.players[1].fistsReceived, 0);
  const second = makeGame([{ zan: 1 }, {}, { zan: 1 }]);
  second.players[0].fistsReceived = 1;
  Engine.resolveRound(second, [act("buyFist"), act("absorb", "p1"), act("qiang", "p2")]);
  assert.deepEqual(second.players.map(p => p.alive), [true, false, true]);
  assert.equal(second.players[0].zan, 1, "非法购拳不扣费");
});

test("购拳、蓄力、出拳跨回合，拳风先于自爆且不改变目标", () => {
  const s = makeGame([{ zan: 2 }, {}, {}, {}]);
  function play(...actions) {
    Engine.resolveRound(s, actions);
    if (s.phase !== "gameover") Engine.beginRound(s);
  }
  play(act("buyFist"), act("zan"), act("zan"), act("zan"));
  play(act("chargeFist"), act("zan"), act("absorb", "p1"), act("zan"));
  assert.equal(s.players[2].alive, false);
  assert.equal(s.players[0].hasFist, true);
  assert.ok(!Engine.getLegalActions(s, "p1").some(o => o.type === "punch"));
  play(act("punch", "p2"), act("zan"), act("noop"), act("zan"));
  assert.equal(s.players[1].hp, 6);
  assert.equal(s.players[0].hasFist, true);
  play(act("chargeFist"), act("zan"), act("noop"), act("zan"));
  assert.ok(Engine.getLegalActions(s, "p1").some(o => o.type === "punch"));
  play(act("punch", "p2"), act("selfdestruct"), act("noop"), act("absorb", "p2"));
  assert.deepEqual(s.players.map(p => p.hp), [6, 0, 0, 0]);
  assert.equal(s.players[0].hasFist, false);
});

test("肉搏白名单及引擎对越权或未蓄力出招的处理", () => {
  const s = Engine.createGame({ ruleset: "melee", players: [{ zan: 20 }, { zan: 20 }] });
  assert.deepEqual(Engine.getLegalActions(s, "p1").map(o => o.type).sort(),
    ["zan", "dian", "dao", "defense", "gaofang", "wave", "absorb", "buyFist", "selfdestruct"].sort());
  Engine.resolveRound(s, [act("taunt"), act("punch")]);
  assert.deepEqual(s.players.map(p => p.hp), [6, 6]);
  assert.deepEqual(s.players.map(p => p.zan), [6, 6]);
});

test("持拳只在蓄力下一回合可出拳，互拳抵消，防御逐项验证", () => {
  for (const defense of ["punch", "gaofang", "dodge", "barrier", "defense", "wave"]) {
    const s = makeGame([{ hp: 24 }, { hp: 24, zan: 4 }]);
    for (const p of s.players) Object.assign(p, { hasFist: true, fistsReceived: 1 });
    Engine.resolveRound(s, [act("chargeFist"), act("chargeFist")]);
    Engine.beginRound(s);
    Engine.resolveRound(s, [act("punch"), act(defense)]);
    assert.equal(s.players[0].hp, 24);
    assert.equal(s.players[1].hp, ["punch", "gaofang", "dodge", "barrier"].includes(defense) ? 24 : 6);
    if (defense === "punch") assert.ok(s.players.every(p => !p.hasFist));
    Engine.beginRound(s);
    assert.ok(!Engine.getLegalActions(s, "p2").some(o => o.type === "punch"));
  }
});

test("甲乙对撞不抵消丙打向甲的第三拳", () => {
  const s = makeGame([{}, {}, {}]);
  for (const p of s.players) Object.assign(p, { hasFist: true, fistsReceived: 1 });
  Engine.resolveRound(s, s.players.map(() => act("chargeFist")));
  Engine.beginRound(s);
  Engine.resolveRound(s, [act("punch", "p2"), act("punch", "p1"), act("punch", "p1")]);
  assert.deepEqual(s.players.map(p => p.hp), [0, 6, 6]);
  assert.ok(s.players.every(p => !p.hasFist));
});
