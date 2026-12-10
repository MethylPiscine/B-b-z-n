"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");

/* ------------------------------------------------------------------ *
 * 测试辅助
 * ------------------------------------------------------------------ */

function makeGame(players, mode) {
  return Engine.createGame({
    mode: mode || "hotseat",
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

function act(type, target, extra) {
  const action = { type: type };
  if (target) action.target = target;
  return Object.assign(action, extra || {});
}

function next(state) {
  Engine.beginRound(state);
}

function legalTypes(state, id) {
  return Engine.getLegalActions(state, id).map(function (o) { return o.type; });
}

/* ------------------------------------------------------------------ *
 * 攒与资源
 * ------------------------------------------------------------------ */

test("攒：双方各获得 1 个攒", function () {
  const s = makeGame([{}, {}]);
  play(s, [act("zan"), act("zan")]);
  assert.equal(p(s, "p1").zan, 1);
  assert.equal(p(s, "p2").zan, 1);
  assert.equal(s.phase, "resolved");
});

test("十攒：获得 10 个攒并后置 1 回合破绽", function () {
  const s = makeGame([{}, {}]);
  play(s, [act("zan10"), act("noop")]);
  assert.equal(p(s, "p1").zan, 10);
  assert.equal(p(s, "p1").pendingFlaw, 1);
  assert.equal(p(s, "p1").flaw, 0);

  next(s);
  assert.equal(p(s, "p1").flaw, 1);
  assert.deepEqual(legalTypes(s, "p1").sort(), ["noop", "selfdestruct"]);

  play(s, [act("noop"), act("noop")]);
  next(s);
  assert.equal(p(s, "p1").flaw, 0);
  assert.ok(legalTypes(s, "p1").indexOf("zan") >= 0);
});

test("无限攒：获得 buff，之后 3 回合破绽，技能免费", function () {
  const s = makeGame([{}, {}]);
  play(s, [act("zanInf"), act("noop")]);
  assert.equal(p(s, "p1").infinity, true);
  assert.equal(p(s, "p1").pendingFlaw, 3);

  next(s);
  assert.equal(p(s, "p1").flaw, 3);
  assert.deepEqual(legalTypes(s, "p1").sort(), ["noop", "selfdestruct"]);

  for (let i = 0; i < 3; i++) {
    play(s, [act("noop"), act("noop")]);
    next(s);
  }
  assert.equal(p(s, "p1").flaw, 0);

  const fireball = Engine.getLegalActions(s, "p1").find(function (o) {
    return o.type === "fireball";
  });
  assert.ok(fireball);
  assert.equal(fireball.cost, 0);

  const zanBefore = p(s, "p1").zan;
  play(s, [act("fireball", "p2"), act("noop")]);
  assert.equal(p(s, "p2").alive, false);
  assert.equal(p(s, "p1").zan, zanBefore);
});

test("破绽期间只能自爆或无行动", function () {
  const s = makeGame([{ flaw: 1 }, {}]);
  assert.deepEqual(legalTypes(s, "p1").sort(), ["noop", "selfdestruct"]);

  play(s, [act("qiang", "p2"), act("noop")]);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p1").zan, 0);
});

/* ------------------------------------------------------------------ *
 * 防御
 * ------------------------------------------------------------------ */

test("防御：完全挡下枪", function () {
  const s = makeGame([{ zan: 1 }, {}]);
  play(s, [act("qiang", "p2"), act("defense")]);
  assert.equal(p(s, "p1").zan, 0);
  assert.equal(p(s, "p2").hp, 6);
});

test("防御：完全挡下火球", function () {
  const s = makeGame([{ zan: 2 }, {}]);
  play(s, [act("fireball", "p2"), act("defense")]);
  assert.equal(p(s, "p2").hp, 6);
});

test("防御：不挡刀", function () {
  const s = makeGame([{ zan: 1 }, {}]);
  play(s, [act("dao", "p2"), act("defense")]);
  assert.equal(p(s, "p2").hp, 4);
});

test("反弹：完全反弹枪", function () {
  const s = makeGame([{ zan: 1 }, { zan: 1 }]);
  play(s, [act("qiang", "p2"), act("reflect")]);
  assert.equal(p(s, "p1").alive, false);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(s.phase, "gameover");
  assert.equal(s.winner, "p2");
});

test("反弹：部分反弹火球", function () {
  const s = makeGame([{ zan: 2 }, { zan: 1 }]);
  play(s, [act("fireball", "p2"), act("reflect")]);
  assert.equal(p(s, "p1").alive, false);
  assert.equal(p(s, "p2").hp, 3);
  assert.equal(s.winner, "p2");
});

test("反弹：完全抵消点", function () {
  const s = makeGame([{}, { zan: 1 }]);
  play(s, [act("dian", "p2"), act("reflect")]);
  assert.equal(p(s, "p1").hp, 6);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p2").zan, 0);
});

test("遁地：完全挡下火球", function () {
  const s = makeGame([{ zan: 2 }, { zan: 2 }]);
  play(s, [act("fireball", "p2"), act("dodge")]);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p2").zan, 0);
});

test("波：完全挡下刀", function () {
  const s = makeGame([{ zan: 1 }, {}]);
  play(s, [act("dao", "p2"), act("wave")]);
  assert.equal(p(s, "p2").hp, 6);
});

test("防御姿态在回合结束后清除", function () {
  const s = makeGame([{ zan: 1 }, {}]);
  play(s, [act("qiang", "p2"), act("defense")]);
  assert.equal(p(s, "p2").defense, null);
  next(s);
  assert.equal(p(s, "p2").defense, null);
});

/* ------------------------------------------------------------------ *
 * 自爆
 * ------------------------------------------------------------------ */

test("自爆：双人局自己倒下，对手受 3 点", function () {
  const s = makeGame([{}, {}]);
  play(s, [act("selfdestruct"), act("noop")]);
  assert.equal(p(s, "p1").alive, false);
  assert.equal(p(s, "p2").hp, 3);
  assert.equal(p(s, "p2").alive, true);
  assert.equal(s.winner, "p2");
});

test("自爆：被吸后原自爆取消，吸的使用者自爆", function () {
  const s = makeGame([{}, {}]);
  play(s, [act("selfdestruct"), act("absorb", "p1")]);
  assert.equal(p(s, "p1").alive, true);
  assert.equal(p(s, "p1").hp, 3);
  assert.equal(p(s, "p2").alive, false);
  assert.equal(s.winner, "p1");
});

test("自爆链：A 自爆，B 吸 A，C 吸 B，A 不爆，B 和 C 爆", function () {
  const s = makeGame([{}, {}, {}, {}]);
  play(s, [
    act("selfdestruct"),
    act("absorb", "p1"),
    act("absorb", "p2"),
    act("noop")
  ]);

  assert.equal(p(s, "p1").alive, true, "A 的原自爆应被取消");
  assert.equal(p(s, "p1").hp, 3, "A 被 B 的自爆波及 3 点");
  assert.equal(p(s, "p2").alive, false, "B 应自爆");
  assert.equal(p(s, "p3").alive, false, "C 应接过自爆");
  assert.equal(p(s, "p4").alive, true, "D 只被 C 波及 3 点");
  assert.equal(p(s, "p4").hp, 3);
  assert.equal(s.phase, "resolved", "还有两名存活者，对局继续");
});

test("自爆：防御不能挡相邻伤害", function () {
  const s = makeGame([{}, {}]);
  play(s, [act("selfdestruct"), act("defense")]);
  assert.equal(p(s, "p2").hp, 3);
});

/* ------------------------------------------------------------------ *
 * 刀与假不死
 * ------------------------------------------------------------------ */

test("刀：致命伤立即确认，后续火球被沉默", function () {
  const s = makeGame([{ zan: 1 }, { hp: 2, zan: 2 }]);
  play(s, [act("dao", "p2"), act("fireball", "p1")]);

  assert.equal(p(s, "p2").alive, false);
  assert.equal(p(s, "p1").hp, 6, "火球在死亡确认后被沉默");
  assert.equal(s.winner, "p1");
});

test("刀：被刀砍倒的人不能继续自爆", function () {
  const s = makeGame([{ zan: 1 }, { hp: 2 }]);
  play(s, [act("dao", "p2"), act("selfdestruct")]);

  assert.equal(p(s, "p2").alive, false);
  assert.equal(p(s, "p1").hp, 6);
  assert.equal(s.winner, "p1");
});

test("刀：被刀砍倒的人不能继续吸走自爆", function () {
  const s = makeGame([{ zan: 1 }, { hp: 2 }, {}, {}]);
  play(s, [
    act("dao", "p2"),
    act("absorb", "p3"),
    act("selfdestruct"),
    act("noop")
  ]);

  assert.equal(p(s, "p2").alive, false, "P2 最终因刀伤倒下");
  assert.equal(p(s, "p3").alive, false, "P3 仍完成自爆");
  assert.equal(p(s, "p4").hp, 3, "P3 的自爆波及相邻的 P4");
  assert.equal(p(s, "p1").hp, 6, "P2 已死，不能再吸走自爆");
});

/* ------------------------------------------------------------------ *
 * 吸
 * ------------------------------------------------------------------ */

test("吸：吸走点会反噬 12 点", function () {
  const s = makeGame([{}, {}]);
  play(s, [act("dian", "p2"), act("absorb", "p1")]);

  assert.equal(p(s, "p1").hp, 6);
  assert.equal(p(s, "p2").alive, false);
  assert.equal(s.winner, "p1");
});

test("吸：多人吸同一发枪，每人承受原伤害", function () {
  const s = makeGame([{ zan: 1 }, {}, {}]);
  play(s, [
    act("qiang", "p2"),
    act("absorb", "p1"),
    act("absorb", "p1")
  ]);

  assert.equal(p(s, "p1").alive, true);
  assert.equal(p(s, "p2").alive, false);
  assert.equal(p(s, "p3").alive, false);
});

test("吸：改道可以保护原目标", function () {
  const s = makeGame([{ zan: 1 }, {}, {}]);
  play(s, [
    act("qiang", "p2"),
    act("noop"),
    act("absorb", "p2")
  ]);

  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p3").alive, false);
  assert.equal(s.phase, "resolved");
});

test("吸：吸走攒类，自己获得攒", function () {
  const s = makeGame([{}, {}]);
  play(s, [act("zan"), act("absorb", "p1")]);

  assert.equal(p(s, "p1").zan, 0);
  assert.equal(p(s, "p2").zan, 1);
});

test("吸：多人吸十攒向上取整均分；吸的人不受破绽，原主仍后置破绽", function () {
  const s = makeGame([{}, {}, {}]);
  play(s, [
    act("zan10"),
    act("absorb", "p1"),
    act("absorb", "p1")
  ]);

  assert.equal(p(s, "p1").zan, 0);
  assert.equal(p(s, "p1").pendingFlaw, 1, "原使用者仍承担后置破绽");
  assert.equal(p(s, "p2").zan, 5);
  assert.equal(p(s, "p3").zan, 5);
  assert.equal(p(s, "p2").pendingFlaw, 0);
  assert.equal(p(s, "p3").pendingFlaw, 0);

  next(s);
  assert.equal(p(s, "p1").flaw, 1);
  assert.deepEqual(legalTypes(s, "p1").sort(), ["noop", "selfdestruct"]);
});

test("吸：吸走无限攒会获得无限攒且不受破绽，原主仍后置 3 回合破绽", function () {
  const s = makeGame([{}, {}]);
  play(s, [act("zanInf"), act("absorb", "p1")]);

  assert.equal(p(s, "p1").infinity, false);
  assert.equal(p(s, "p1").pendingFlaw, 3, "原使用者仍承担后置破绽");
  assert.equal(p(s, "p2").infinity, true);
  assert.equal(p(s, "p2").pendingFlaw, 0);

  next(s);
  assert.equal(p(s, "p1").flaw, 3);
  assert.deepEqual(legalTypes(s, "p1").sort(), ["noop", "selfdestruct"]);
});

/* ------------------------------------------------------------------ *
 * 速度、同速与胜负
 * ------------------------------------------------------------------ */

test("同速火球：双人局两发攻击直接抵消，双方无伤", function () {
  const s = makeGame([{ zan: 2 }, { zan: 2 }]);
  play(s, [act("fireball", "p2"), act("fireball", "p1")]);

  assert.equal(p(s, "p1").hp, 6);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p1").alive, true);
  assert.equal(p(s, "p2").alive, true);
  assert.equal(s.phase, "resolved");
  assert.equal(s.winner, null);
});

test("三人双枪：消耗 2 攒，同时命中两个目标", function () {
  const s = makeGame([{ zan: 2 }, {}, {}]);
  const dual = Engine.getLegalActions(s, "p1").find(function (o) {
    return o.type === "qiang" && o.dual;
  });
  assert.ok(dual);

  play(s, [
    act("qiang", null, { targets: ["p2", "p3"] }),
    act("noop"),
    act("noop")
  ]);

  assert.equal(p(s, "p1").zan, 0);
  assert.equal(p(s, "p2").alive, false);
  assert.equal(p(s, "p3").alive, false);
});

test("双人局不允许双枪", function () {
  const s = makeGame([{ zan: 2 }, {}]);
  assert.equal(Engine.getLegalActions(s, "p1").some(function (o) {
    return o.dual;
  }), false);

  play(s, [
    act("qiang", null, { targets: ["p2", "p2"] }),
    act("noop")
  ]);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p1").zan, 2);
});

test("无行动：不产生任何效果", function () {
  const s = makeGame([{}, {}]);
  play(s, [act("noop"), act("noop")]);
  assert.equal(p(s, "p1").hp, 6);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p1").zan, 0);
  assert.equal(p(s, "p2").zan, 0);
});

test("技术性爆炸：自身最先出局，不伤害邻位", function () {
  const s = makeGame([{ flaw: 1 }, {}, {}]);
  play(s, [
    act("technicalExplosion"),
    act("zan"),
    act("noop")
  ]);

  assert.equal(p(s, "p1").alive, false);
  assert.equal(p(s, "p1").hp, 0);
  assert.equal(p(s, "p1").deathTier, -1);
  assert.equal(p(s, "p2").alive, true);
  assert.equal(p(s, "p2").hp, 6);
  assert.equal(p(s, "p3").alive, true);
  assert.equal(s.history[0].actions[0].type, "technicalExplosion");
  assert.ok(s.history[0].log.some(function (line) {
    return line.text.indexOf("技术性爆炸") >= 0;
  }));
});

test("技术性爆炸：双人局触发后由另一名玩家获胜", function () {
  const s = makeGame([{}, {}]);
  play(s, [act("technicalExplosion"), act("noop")]);
  assert.equal(s.phase, "gameover");
  assert.equal(s.winner, "p2");
});

test("技术性爆炸：单体技能指向已阵亡玩家时触发", function () {
  const s = makeGame([{}, {}, {}]);
  const dead = p(s, "p3");
  dead.alive = false;
  dead.hp = 0;
  dead.deathRound = 0;
  dead.deathTier = 0;

  play(s, [act("dian", "p3"), act("noop"), act("noop")]);

  assert.equal(p(s, "p1").alive, false);
  assert.equal(p(s, "p1").deathTier, -1);
  assert.equal(p(s, "p2").alive, true);
  assert.equal(s.history[0].actions[0].type, "technicalExplosion");
  assert.ok(s.history[0].log.some(function (line) {
    return line.text.indexOf("已阵亡的 P3") >= 0;
  }));
});

test("购拳、蓄力、出拳：完整生命周期与每局一次限制", function () {
  const s = makeGame([{ zan: 1 }, { hp: 18 }]);

  play(s, [act("buyFist"), act("noop")]);
  assert.equal(p(s, "p1").hasFist, true);
  assert.equal(p(s, "p1").fistsReceived, 1);
  assert.equal(p(s, "p1").zan, 0);

  next(s);
  assert.equal(Engine.getLegalActions(s, "p1").some(function (o) { return o.type === "buyFist"; }), false);
  play(s, [act("chargeFist"), act("noop")]);
  assert.equal(p(s, "p1").chargedRound, 2);
  assert.equal(p(s, "p1").hasFist, true);

  next(s);
  play(s, [act("punch", "p2"), act("noop")]);
  assert.equal(p(s, "p1").hasFist, false);
  assert.equal(p(s, "p2").alive, false);
});
