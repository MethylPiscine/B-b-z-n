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
  assert.equal(p(s, "p2").pendingFlaw, 1, "部分命中的摄神仍赋予破绽");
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

test("希望人没事：取消摄神，不反噬", function () {
  const s = makeGame([{ zan: 5 }, { zan: 1 }, {}]);
  Engine.resolveRound(s, [act("sheshen"), act("xiwang"), act("noop")]);
  assert.equal(p(s, "p1").hp, 6);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p3").hp, 6);
  assert.equal(p(s, "p3").pendingFlaw, 0);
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
