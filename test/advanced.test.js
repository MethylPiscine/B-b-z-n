"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");

/* ------------------------------------------------------------------ *
 * 测试辅助
 * ------------------------------------------------------------------ */

function makeGame(players) {
  return Engine.createGame({
    mode: "hotseat",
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

function play(state, actions) {
  return Engine.resolveRound(state, actions);
}

function act(type, target) {
  const action = { type: type };
  if (target) action.target = target;
  return action;
}

function next(state) {
  Engine.beginRound(state);
}

function legalTypes(state, id) {
  return Engine.getLegalActions(state, id).map(function (o) { return o.type; });
}

/* ------------------------------------------------------------------ *
 * 海啸：全体 6 / 单体 12
 * ------------------------------------------------------------------ */

test("海啸：双人局为单体形式，造成 12 点伤害", function () {
  const s = makeGame([{ zan: 3 }, {}]);
  play(s, [act("haixiao"), act("noop")]);
  assert.equal(p(s, "p1").zan, 0);
  assert.equal(p(s, "p2").alive, false);
  assert.equal(s.winner, "p1");
});

test("海啸：三人局（敌人≥2）为群体形式，每人 6 点", function () {
  const s = makeGame([{ zan: 3 }, { hp: 20 }, { hp: 20 }]);
  play(s, [act("haixiao"), act("noop"), act("noop")]);
  assert.equal(p(s, "p2").hp, 14);
  assert.equal(p(s, "p3").hp, 14);
});

test("海啸：只剩 1 名敌人时回到单体 12 点", function () {
  const s = makeGame([{ zan: 4 }, { hp: 20 }, { hp: 6 }]);
  play(s, [act("qiang", "p3"), act("noop"), act("noop")]); // 先打死 P3
  assert.equal(p(s, "p3").alive, false);
  next(s);

  play(s, [act("haixiao"), act("noop"), act("noop")]); // 只剩 P2 一个敌人 → 单体
  assert.equal(p(s, "p2").hp, 8, "P2 应吃单体 12 点（20-12）");
});

test("海啸：目标使用攒类时完全抵御", function () {
  const s = makeGame([{ zan: 3 }, {}]);
  play(s, [act("haixiao"), act("zan")]);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p2").zan, 1);
  assert.equal(s.phase, "resolved");
});

test("海啸：防御不能挡", function () {
  const s = makeGame([{ zan: 3 }, {}]);
  play(s, [act("haixiao"), act("defense")]);
  assert.equal(p(s, "p2").hp, 0);
});

/* ------------------------------------------------------------------ *
 * 重锤：全体 15 / 单体 21
 * ------------------------------------------------------------------ */

test("重锤：双人局为单体形式，造成 21 点伤害", function () {
  const s = makeGame([{ zan: 4 }, {}]);
  play(s, [act("chui"), act("noop")]);
  assert.equal(p(s, "p1").zan, 0);
  assert.equal(p(s, "p2").hp, 0);
});

test("重锤：三人局为群体形式，每人 15 点", function () {
  const s = makeGame([{ zan: 4 }, { hp: 20 }, { hp: 20 }]);
  play(s, [act("chui"), act("noop"), act("noop")]);
  assert.equal(p(s, "p2").hp, 5);
  assert.equal(p(s, "p3").hp, 5);
});

test("重锤：高防完全抵御", function () {
  const s = makeGame([{ zan: 4 }, { zan: 1 }]);
  play(s, [act("chui"), act("gaofang")]);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p2").zan, 0);
});

test("重锤：遁地完全抵御", function () {
  const s = makeGame([{ zan: 4 }, { zan: 2 }]);
  play(s, [act("chui"), act("dodge")]);
  assert.equal(p(s, "p2").hp, 6);
});

test("重锤：防御不能挡", function () {
  const s = makeGame([{ zan: 4 }, {}]);
  play(s, [act("chui"), act("defense")]);
  assert.equal(p(s, "p2").hp, 0);
});

/* ------------------------------------------------------------------ *
 * 摄神：全体 18 / 单体 24
 * ------------------------------------------------------------------ */

test("摄神：双人局为单体形式，24 伤害，不赋予破绽", function () {
  const s = makeGame([{ zan: 5 }, { hp: 30 }]);
  play(s, [act("sheshen"), act("noop")]);

  assert.equal(p(s, "p1").zan, 0);
  assert.equal(p(s, "p2").hp, 6, "30 - 24 = 6");
  assert.equal(p(s, "p2").pendingFlaw, 0);

  next(s);
  assert.equal(p(s, "p2").flaw, 0);
  assert.ok(legalTypes(s, "p2").includes("zan"));
});

test("摄神：三人局为群体形式，每人受 18 点伤害", function () {
  const s = makeGame([{ zan: 5 }, { hp: 30 }, { hp: 30 }]);
  play(s, [act("sheshen"), act("noop"), act("noop")]);

  assert.equal(p(s, "p2").hp, 12);
  assert.equal(p(s, "p3").hp, 12);
  assert.equal(p(s, "p2").pendingFlaw, 0);
  assert.equal(p(s, "p3").pendingFlaw, 0);
});

test("摄神：命中后保留目标的无限攒", function () {
  const s = makeGame([{ zan: 5 }, { hp: 30, infinity: true }]);
  play(s, [act("sheshen"), act("noop")]);

  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p2").infinity, true);
  assert.equal(p(s, "p2").pendingFlaw, 0);
});

test("摄神：希望人没事可替全场抵御", function () {
  const s = makeGame([{ zan: 5 }, { hp: 30, zan: 1 }]);
  play(s, [act("sheshen"), act("xiwang")]);

  assert.equal(p(s, "p2").hp, 30);
  assert.equal(p(s, "p2").pendingFlaw, 0);
  assert.equal(p(s, "p2").zan, 0);
});

test("摄神：希望人没事在 3 人局保护所有玩家", function () {
  const s = makeGame([{ zan: 5 }, { hp: 30, zan: 1 }, { hp: 30 }]);
  play(s, [act("sheshen"), act("xiwang"), act("noop")]);

  assert.equal(p(s, "p2").hp, 30);
  assert.equal(p(s, "p3").hp, 30);
  assert.equal(p(s, "p3").pendingFlaw, 0);
});

test("摄神：遁地不能挡", function () {
  const s = makeGame([{ zan: 5 }, { zan: 2 }]);
  play(s, [act("sheshen"), act("dodge")]);
  assert.equal(p(s, "p2").hp, 0);
});

test("希望人没事让摄神失效，重锤照常击中摄神者", () => {
  const s = makeGame([{hp:30,zan:5},{hp:30,zan:4},{hp:30,zan:1}]);
  play(s, [act("sheshen"), act("chui"), act("xiwang")]);
  assert.deepEqual(s.players.map(player => player.hp), [15,30,15]);
  assert.equal(p(s, "p1").pendingFlaw, 1);
});

/* ------------------------------------------------------------------ *
 * 核弹：全体 27 / 单体 36
 * ------------------------------------------------------------------ */

test("核弹：双人局为单体形式，造成 36 点伤害", function () {
  const s = makeGame([{ zan: 6 }, {}]);
  play(s, [act("nuke"), act("noop")]);
  assert.equal(p(s, "p1").zan, 0);
  assert.equal(p(s, "p2").hp, 0);
});

test("核弹：三人局为群体形式，每人 27 点", function () {
  const s = makeGame([{ zan: 6 }, { hp: 30 }, { hp: 30 }]);
  play(s, [act("nuke"), act("noop"), act("noop")]);
  assert.equal(p(s, "p2").hp, 3);
  assert.equal(p(s, "p3").hp, 3);
});

test("核弹：遁地完全抵御", function () {
  const s = makeGame([{ zan: 6 }, { zan: 2 }]);
  play(s, [act("nuke"), act("dodge")]);
  assert.equal(p(s, "p2").hp, 6);
});

test("核弹：高防不能挡", function () {
  const s = makeGame([{ zan: 6 }, { zan: 1 }]);
  play(s, [act("nuke"), act("gaofang")]);
  assert.equal(p(s, "p2").hp, 0);
});

/* ------------------------------------------------------------------ *
 * 吸与免疫
 * ------------------------------------------------------------------ */

test("多人各自吸到海啸，临时海啸可随后免费使用", function () {
  const s = makeGame([{ zan: 3 }, {}, { zan: 3 }]);
  play(s, [act("haixiao"), act("absorb", "p1"), act("absorb", "p1")]);
  assert.equal(p(s, "p1").hp, 6);
  assert.deepEqual(s.players.map(player => player.temporarySkill), [null, "haixiao", "haixiao"]);
  Engine.beginRound(s);
  play(s, [act("zan"), act("noop"), act("zan")]);
  Engine.beginRound(s);
  assert.equal(p(s, "p2").temporarySkill, "haixiao");
  assert.deepEqual(Engine.getLegalActions(s, "p3").filter(o => o.type === "haixiao" || o.type === "useTemporary")
    .map(o => [o.type, o.cost]), [["haixiao", 3], ["useTemporary", 0]]);
  play(s, [act("zan"), act("zan"), act("haixiao")]);
  assert.equal(p(s, "p3").zan, 1);
  assert.equal(p(s, "p3").temporarySkill, "haixiao");
  Engine.beginRound(s);
  play(s, [act("noop"), act("useTemporary"), act("zan")]);
  assert.equal(p(s, "p1").alive, false);
  assert.equal(p(s, "p2").zan, 1);
  assert.equal(p(s, "p2").temporarySkill, null);
  assert.equal(s.lastRound.actions[1].name, "临时海啸");
});

test("反弹来袭的枪照常被吸改道，反弹留给原玩家", function () {
  const s = makeGame([{ zan: 1 }, {}, { zan: 1 }]);
  play(s, [act("reflect"), act("absorb", "p1"), act("qiang", "p1")]);
  assert.deepEqual(s.players.map(player => player.hp), [6, 0, 6]);
  assert.equal(p(s, "p2").temporarySkill, null);
  assert.ok(!s.lastRound.log.some(entry => entry.text.includes("反弹」被吸走")));
});

test("吸到的临时反弹覆盖海啸，且只能使用一次", function () {
  const s = makeGame([{ hp: 12, zan: 5 }, {}]);
  play(s, [act("haixiao"), act("absorb", "p1")]);
  Engine.beginRound(s);
  play(s, [act("reflect"), act("absorb", "p1")]);
  assert.equal(p(s, "p2").temporarySkill, "reflect");
  assert.equal(p(s, "p2").zan, 0);
  Engine.beginRound(s);
  assert.ok(!Engine.getLegalActions(s, "p2").some(o => o.type === "reflect"));
  play(s, [act("qiang", "p2"), act("useTemporary")]);
  assert.deepEqual(s.players.map(player => player.hp), [6, 6]);
  assert.equal(p(s, "p2").temporarySkill, null);
  Engine.beginRound(s);
  assert.ok(!Engine.getLegalActions(s, "p2").some(o => o.type === "useTemporary"));
});

/* ------------------------------------------------------------------ *
 * 费用与速度
 * ------------------------------------------------------------------ */

test("费用门槛：2 攒不能放海啸，3 攒可以", function () {
  const s2 = makeGame([{ zan: 2 }, {}]);
  assert.equal(legalTypes(s2, "p1").indexOf("haixiao"), -1);

  const s3 = makeGame([{ zan: 3 }, {}]);
  assert.ok(legalTypes(s3, "p1").indexOf("haixiao") >= 0);
});

test("速度：核弹先于摄神，击杀后摄神被沉默", function () {
  const s = makeGame([{ zan: 6 }, { zan: 5 }]);
  play(s, [act("nuke"), act("sheshen")]);

  assert.equal(p(s, "p2").alive, false);
  assert.equal(p(s, "p1").hp, 6, "P2 的摄神应被沉默");
});

test("速度：摄神与重锤同速，相遇时部分抵消", function () {
  const s = makeGame([{ zan: 5 }, { zan: 4 }]);
  play(s, [act("sheshen"), act("chui")]);

  assert.equal(p(s, "p1").hp, 6, "摄神使用者不受重锤伤害");
  assert.equal(p(s, "p2").hp, 2, "重锤使用者只受 4 点");
});

test("速度：重锤先于海啸，击杀后海啸被沉默", function () {
  const s = makeGame([{ zan: 4 }, { zan: 3 }]);
  play(s, [act("chui"), act("haixiao")]);

  assert.equal(p(s, "p2").alive, false);
  assert.equal(p(s, "p1").hp, 6, "P2 的海啸应被沉默");
});

test("速度：海啸与火球同速，指向海啸使用者时部分抵消", function () {
  const s = makeGame([{ zan: 3 }, { zan: 2 }]);
  play(s, [act("haixiao"), act("fireball")]);

  assert.equal(p(s, "p1").hp, 6, "海啸使用者不受火球伤害");
  assert.equal(p(s, "p2").hp, 3, "火球使用者受海啸 3 点");
});

/* ------------------------------------------------------------------ *
 * 同速攻击抵消（刀除外）
 * ------------------------------------------------------------------ */

test("刀是唯一不能相抵的技能：双人局互刀双方都受伤", function () {
  const s = makeGame([{ zan: 1 }, { zan: 1 }]);
  play(s, [act("dao", "p2"), act("dao", "p1")]);

  assert.equal(p(s, "p1").hp, 4);
  assert.equal(p(s, "p2").hp, 4);
  assert.equal(s.phase, "resolved");
});

test("同速抵消：双人局核弹 vs 核弹，双方无伤", function () {
  const s = makeGame([{ zan: 6 }, { zan: 6 }]);
  play(s, [act("nuke"), act("nuke")]);

  assert.equal(p(s, "p1").hp, 6);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(s.phase, "resolved");
});

test("同速抵消：双人局摄神 vs 摄神，双方无伤且不赋破绽", function () {
  const s = makeGame([{ zan: 5 }, { zan: 5 }]);
  play(s, [act("sheshen"), act("sheshen")]);

  assert.equal(p(s, "p1").hp, 6);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p1").pendingFlaw, 0);
  assert.equal(p(s, "p2").pendingFlaw, 0);
});

test("同速抵消：三人局两发海啸对彼此无效，但仍命中第三人", function () {
  const s = makeGame([{ zan: 3, hp: 20 }, { zan: 3, hp: 20 }, { hp: 20 }]);
  play(s, [act("haixiao"), act("haixiao"), act("noop")]);

  assert.equal(p(s, "p1").hp, 20, "两发海啸对彼此不产生效果");
  assert.equal(p(s, "p2").hp, 20);
  assert.equal(p(s, "p3").hp, 8, "第三人吃到两发群体海啸，6+6");
});

test("同速抵消：三人局三发海啸互相抵消，所有人无伤", function () {
  const s = makeGame([{ zan: 3, hp: 20 }, { zan: 3, hp: 20 }, { zan: 3, hp: 20 }]);
  play(s, [act("haixiao"), act("haixiao"), act("haixiao")]);

  assert.equal(p(s, "p1").hp, 20);
  assert.equal(p(s, "p2").hp, 20);
  assert.equal(p(s, "p3").hp, 20);
});

test("同速抵消：三人局单体火球互指则抵消，不影响第三人", function () {
  const s = makeGame([{ zan: 2, hp: 20 }, { zan: 2, hp: 20 }, { hp: 20 }]);
  play(s, [act("fireball", "p2"), act("fireball", "p1"), act("noop")]);

  assert.equal(p(s, "p1").hp, 20);
  assert.equal(p(s, "p2").hp, 20);
  assert.equal(p(s, "p3").hp, 20);
});

test("同速不抵消：三人局火球并非互指时各自结算", function () {
  const s = makeGame([{ zan: 2, hp: 20 }, { zan: 2, hp: 20 }, { hp: 20 }]);
  play(s, [act("fireball", "p2"), act("fireball", "p3"), act("noop")]);

  assert.equal(p(s, "p1").hp, 20);
  assert.equal(p(s, "p2").hp, 8, "P1 的火球命中 P2");
  assert.equal(p(s, "p3").hp, 8, "P2 的火球命中 P3");
});

test("同速抵消：三人局摄神互指时，第三人吃两发群体摄神", function () {
  const s = makeGame([{ zan: 5, hp: 30 }, { zan: 5, hp: 30 }, { hp: 60 }]);
  play(s, [act("sheshen"), act("sheshen"), act("noop")]);

  assert.equal(p(s, "p1").hp, 30);
  assert.equal(p(s, "p2").hp, 30);
  assert.equal(p(s, "p3").hp, 24, "第三人吃 18+18");
  assert.equal(p(s, "p3").pendingFlaw, 0, "两发摄神都只造成伤害");
});

/* ------------------------------------------------------------------ *
 * 回归：吸的多目标保护 / 伤害累加
 * ------------------------------------------------------------------ */

test("多人吸同一目标：以该目标为对象的多发攻击全部被吸走", function () {
  const s = makeGame([
    { zan: 1 }, // A
    { zan: 1 }, // B
    { hp: 20, maxHp: 20 }, // C（被攻击目标）
    {} // D（吸 C）
  ]);
  play(s, [
    act("qiang", "p3"),
    act("qiang", "p3"),
    act("noop"),
    act("absorb", "p3")
  ]);

  assert.equal(p(s, "p3").hp, 20, "C 不应受伤");
  assert.equal(p(s, "p4").alive, false, "D 承受了被吸来的两发枪");
});

test("同一回合 刀+枪+枪 累计伤害正确（2+6+6=14）", function () {
  const s = makeGame([
    { zan: 1 },
    { zan: 1 },
    { hp: 20, maxHp: 20 },
    { zan: 1 }
  ]);
  play(s, [
    act("dao", "p3"),
    act("qiang", "p3"),
    act("noop"),
    act("qiang", "p3")
  ]);

  assert.equal(p(s, "p3").hp, 6, "20 - (2 + 6 + 6) = 6");
});

test("阵亡玩家显示为“死亡”而不是“无行动”（声明轮放末位）", function () {
  const s = makeGame([
    { zan: 1 },
    {},
    { hp: 2 }
  ]);
  // 第 1 回合：P1 刀 P3，P3 会死；P2 无行动
  play(s, [
    act("dao", "p3"),
    act("noop"),
    act("noop")
  ]);
  assert.equal(p(s, "p3").alive, false);

  // 第 2 回合：P3 已阵亡，声明轮应出现“已阵亡”而不是“无行动”
  next(s);
  const result = play(s, [act("noop"), act("noop"), act("noop")]);
  const declare = result.log.filter(function (line) { return line.tier === "declare"; });
  const lastDeclare = declare[declare.length - 1];
  assert.ok(/阵亡|死亡/.test(lastDeclare.text), "末尾应显示死亡信息：" + lastDeclare.text);
  assert.ok(lastDeclare.text.indexOf("无行动") === -1);

  const action = result.state.lastRound.actions[2];
  assert.equal(action.aliveAtStart, false);
});
