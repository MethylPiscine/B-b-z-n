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

test("结界：仅剩 1 血时也能挡下同轮的两把刀，只扣一次费用", () => {
  const s = makeGame([{ zan: 1 }, { zan: 1 }, { hp: 1, zan: 3 }]);
  const { log } = Engine.resolveRound(s, [act("dao", "p3"), act("dao", "p3"), act("barrier")]);
  assert.equal(s.players[2].hp, 1);
  assert.equal(s.players[2].zan, 0);
  assert.equal(log.filter(e => e.tier === "dao" && e.kind === "block" && e.text.includes("「结界」")).length, 2);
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

test("反弹：初始血量下单体核弹双方同归于尽", function () {
  const s = makeGame([{ zan: 6 }, { zan: 1 }]);
  Engine.resolveRound(s, [act("nuke"), act("reflect")]);
  assert.equal(p(s, "p1").alive, false, "攻击者应被反弹死");
  assert.equal(p(s, "p2").alive, false, "反弹者依然死亡");
  assert.equal(s.winner, null);
});

test("反弹：单体伤害最多返还 9 点，剩余伤害按实际血量结算", function () {
  for (const [type, returned, remaining] of [
    ["qiang", 6, 0], ["fireball", 9, 3], ["chui", 9, 12], ["nuke", 9, 27]
  ]) {
    const s = makeGame([{ hp: 40, zan: 6 }, { hp: 40, zan: 1 }]);
    Engine.resolveRound(s, [act(type, "p2"), act("reflect")]);
    assert.deepEqual(s.players.map(player => player.hp), [40 - returned, 40 - remaining], type);
  }
});

test("反弹：两人同速攻击各自返还 9 点，余伤累计", function () {
  for (const [type, remaining] of [["nuke", 36], ["chui", 12], ["fireball", 6]]) {
    const s = makeGame([{ hp: 40, zan: 6 }, { hp: 40, zan: 6 }, { hp: 40, zan: 1 }]);
    Engine.resolveRound(s, [act(type, "p3"), act(type, "p3"), act("reflect")]);
    assert.deepEqual(s.players.map(player => player.hp), [31, 31, 40 - remaining], type);
  }
});

test("反弹：同速余伤足以致死也不漏掉第二次反弹", function () {
  const s = makeGame([{ hp: 12, zan: 6 }, { hp: 12, zan: 6 }, { zan: 1 }]);
  Engine.resolveRound(s, [act("nuke"), act("nuke"), act("reflect")]);
  assert.deepEqual(s.players.map(player => player.hp), [3, 3, 0]);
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

test("购拳、蓄力、出拳跨回合，吸走的自爆先于拳风和出拳", () => {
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
  assert.deepEqual(s.players.map(p => p.hp), [3, 0, 0, 0]);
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

test("速度 0～13 连续，同速关系与临时槽实际速度正确", () => {
  assert.deepEqual(Engine.SPEED_TIERS.map(t => t.speed), Array.from({ length: 14 }, (_, i) => i));
  for (const t of Engine.SPEED_TIERS) {
    for (const skill of t.types || []) assert.equal(Engine.ACTIONS[skill].speed, t.speed);
  }
  const s = makeGame([{}, {}]);
  for (const skill of ["reflect", "haixiao"]) {
    s.players[0].temporarySkill = skill;
    const slot = Engine.getLegalActions(s, "p1").find(a => a.type === "useTemporary");
    assert.equal(slot.speed, Engine.ACTIONS[skill].speed);
  }
});

test("拳风分来源，合并扣血，过量伤害和死亡速度可复盘", () => {
  const s = makeGame([{}, {}, {}]);
  s.round = 2;
  for (const player of s.players.slice(0, 2)) Object.assign(player, { hasFist: true, chargedRound: 1 });
  const { events, log } = Engine.resolveRound(s, [act("chargeFist"), act("punch", "p1"), act("absorb", "p1")]);
  assert.deepEqual(events.filter(e => e.speed === 4 && e.kind === "hit").map(e => [e.attackerId, e.damage]),
    [["p1", 6], ["p2", 9]]);
  const death = events.find(e => e.kind === "death");
  assert.deepEqual([death.hpBefore, death.damage, death.hpAfter, death.loss, death.overkill], [6, 15, 0, 6, 9]);
  assert.deepEqual(s.players.map(p => p.deathTier), [5, null, 4]);
  assert.ok(log.some(e => e.speed === 5 && e.text.includes("一拳命中")));
  assert.deepEqual(JSON.parse(JSON.stringify(s.history))[0].events, events);
});

test("双枪改道保留两条原路径，吸取者先死后十攒归原主", () => {
  const s = makeGame([{}, {}, { zan: 2 }, {}]);
  const { events } = Engine.resolveRound(s, [act("zan10"), act("absorb", "p3"),
    { type: "qiang", targets: ["p1", "p4"] }, act("noop")]);
  assert.deepEqual(events.filter(e => e.kind === "redirect").map(e => [e.originalTargetId, e.targetId]),
    [["p1", "p2"], ["p4", "p2"]]);
  assert.equal(events.find(e => e.kind === "death").damage, 12);
  assert.equal(events.find(e => e.kind === "gain").playerId, "p1");
  Engine.beginRound(s);
  const next = Engine.resolveRound(s, [act("zan"), null, act("noop"), act("noop")]);
  assert.equal(next.events.find(e => e.kind === "activateFlaw").amount, 1);
  assert.equal(next.events.find(e => e.kind === "invalid").reason, "flaw");
});

test("反弹逐次记录，双核弹各返 9，剩余伤害一次扣除", () => {
  const s = makeGame([{ zan: 6 }, { zan: 6 }, { zan: 1 }]);
  const { events } = Engine.resolveRound(s, [act("nuke"), act("nuke"), act("reflect")]);
  assert.deepEqual(events.filter(e => e.kind === "reflect").map(e => [e.attackerId, e.reflected, e.remaining]),
    [["p1", 9, 18], ["p2", 9, 18]]);
  assert.equal(events.find(e => e.kind === "death" && e.playerId === "p3").damage, 36);
  assert.equal(events.at(-1).reason, "allDead");
});

test("第二拳无限伤害可序列化，吸取者全灭时购拳者取回", () => {
  const s = makeGame([{ zan: 1 }, {}]);
  s.players[1].fistsReceived = 1;
  const { events } = Engine.resolveRound(s, [act("buyFist"), act("absorb", "p1")]);
  assert.equal(JSON.parse(JSON.stringify(events)).find(e => e.kind === "death").damage, "Infinity");
  assert.ok(events.some(e => e.kind === "fist" && e.returned && e.playerId === "p1"));
});

test("封闭多次抵挡嘲讽，满攒后仍记录每次判定", () => {
  const s = makeGame([{ zan: 25 }, { zan: 2 }, { zan: 2 }]);
  const { events, log } = Engine.resolveRound(s, [act("closure"), act("taunt", "p1"), act("taunt", "p1")]);
  assert.deepEqual(events.filter(e => e.kind === "gain").map(e => [e.before, e.gained, e.after]),
    [[24, 1, 25], [25, 0, 25]]);
  assert.ok(log.some(e => e.text.includes("嘲讽") && e.text.includes("获得 1 个攒")));
});

test("十攒被吸，改道已生效，分配时分别检查死亡、沉默和仍可吸取", () => {
  for (const [hp, silenceThreshold, reason] of [[6, 6, "absorberDead"], [7, 6, "absorberSilenced"], [7, 7, null]]) {
    const s = makeGame([{}, { hp, silenceThreshold }, { zan: 1 }]);
    const { events } = Engine.resolveRound(s, [act("zan10"), act("absorb", "p1"), act("qiang", "p1")]);
    const gain = events.find(e => e.kind === "gain");
    assert.deepEqual([gain.playerId, gain.gained, gain.speed], reason ? ["p1", 10, 13] : ["p2", 10, 12]);
    assert.equal(events.find(e => e.kind === "withdraw")?.reason ?? null, reason);
    assert.equal(events.find(e => e.kind === "pendingFlaw").playerId, "p1");
    assert.equal(s.players[1].hp, hp - 6);
  }
});

test("枪与嘲讽互指时仅枪被抵消，嘲讽只记一条部分命中", () => {
  const s = makeGame([{ zan: 1 }, { zan: 2 }]);
  const { events } = Engine.resolveRound(s, [act("qiang"), act("taunt")]);
  assert.deepEqual(events.filter(e => e.speed === 10 && e.attackerId).map(e => [e.skill, e.kind]),
    [["qiang", "cancel"], ["taunt", "hit"]]);
  assert.equal(events.find(e => e.kind === "hit").damage, 2);
});

test("吸在重锤后、海啸前，已死的吸取者不能替原目标接枪", () => {
  assert.deepEqual(Engine.SPEED_TIERS.slice(2, 10).map(t => t.key),
    ["absorbSelf", "selfdestruct", "fistWind", "punch", "nuke", "chui", "absorbAttack", "haixiao"]);
  const s = makeGame([{}, { hp: 3 }, {}, { zan: 1 }]);
  const { events } = Engine.resolveRound(s, [act("zan"), act("absorb", "p1"), act("selfdestruct"), act("qiang", "p1")]);
  assert.equal(events.some(e => e.kind === "redirect"), false);
  assert.equal(s.winner, "p4");
});

test("自爆已击杀枪手，原指定不再保护海啸", () => {
  const s = makeGame([{ zan: 3 }, {}, {}, { zan: 1, hp: 3 }]);
  const { events } = Engine.resolveRound(s, [act("haixiao"), act("absorb", "p1"), act("selfdestruct"), act("qiang", "p1")]);
  assert.equal(events.find(e => e.kind === "store").speed, 8);
  assert.equal(s.players[1].hp, 3);
  assert.equal(s.players[1].temporarySkill, "haixiao");
  assert.equal(events.some(e => e.kind === "hit" && e.skill === "haixiao"), false);
});

test("枪直接打吸取者，先存入反弹或海啸，随后中枪死亡", () => {
  for (const skill of ["reflect", "haixiao"]) {
    const s = makeGame([{}, { zan: 3 }, { zan: 1 }]);
    const { events } = Engine.resolveRound(s, [act("absorb", "p2"), act(skill), act("qiang", "p1")]);
    assert.deepEqual(events.filter(e => ["store", "hit", "death"].includes(e.kind)).map(e => [e.kind, e.speed]),
      [["store", 8], ["hit", 10], ["death", 10]]);
    assert.equal(s.players[0].temporarySkill, skill);
    assert.equal(s.players[0].alive, false);
    assert.equal(s.players[2].hp, 6);
  }
});

test("反弹在核弹轮耗尽，重锤可打回核弹使用者，吸不能取得反弹", () => {
  const s = makeGame(Array.from({ length: 4 }, () => ({ hp: 100, zan: 6, silenceThreshold: 100 })));
  const { events } = Engine.resolveRound(s, [act("nuke"), act("chui"), act("reflect"), act("absorb", "p3")]);
  assert.deepEqual(s.players.map(p => p.hp), [76, 73, 67, 58]);
  assert.deepEqual(events.filter(e => e.kind === "reflect").map(e => e.speed), [6]);
  assert.ok(events.some(e => e.kind === "noStore" && e.reason === "reflectSpent"));
  assert.equal(s.players[3].temporarySkill, null);
});

test("同速两发火球各返 9 点，后续枪不再反弹", () => {
  const s = makeGame(Array.from({ length: 4 }, () => ({ hp: 30, zan: 2, silenceThreshold: 100 })));
  const { events } = Engine.resolveRound(s, [act("fireball", "p3"), act("fireball", "p3"), act("reflect"), act("qiang", "p3")]);
  assert.deepEqual(s.players.map(p => p.hp), [21, 21, 18, 30]);
  assert.equal(events.filter(e => e.kind === "reflectSpent").length, 1);
  assert.equal(events.filter(e => e.kind === "reflect").length, 2);
});

test("相同 100 血，默认阈值下核弹轮反弹照常结算，重锤和吸均沉默", () => {
  const s = makeGame(Array.from({ length: 4 }, () => ({ hp: 100, zan: 6 })));
  const { events } = Engine.resolveRound(s, [act("nuke"), act("chui"), act("reflect"), act("absorb", "p3")]);
  assert.deepEqual(s.players.map(p => p.hp), [91, 73, 82, 73]);
  assert.equal(events.filter(e => e.kind === "silence" && e.threshold === 6).length, 4);
  assert.equal(events.some(e => e.kind === "hit" && e.skill === "chui"), false);
  assert.equal(s.phase, "resolved");
});

test("刀 2 加相邻自爆 3 加 3，整回合累计 8，阈值 8 沉默，9 时仍能开枪", () => {
  for (const threshold of [8, 9]) {
    const s = makeGame([{ hp: 20, zan: 1, silenceThreshold: threshold }, {}, { zan: 1, hp: 20, silenceThreshold: 20 }, {}]);
    const { events } = Engine.resolveRound(s, [act("qiang", "p3"), act("selfdestruct"), act("dao", "p1"), act("selfdestruct")]);
    const silence = events.find(e => e.kind === "silence");
    assert.equal(s.players[0].hp, 12);
    assert.equal(silence?.total, threshold === 8 ? 8 : undefined);
    assert.equal(s.players[0].zan, 0);
    assert.equal(events.some(e => e.skill === "qiang" && e.kind === "hit"), threshold === 9);
  }
});

test("达到阈值仍可被后续攻击命中，未发动的攒取消，下回合恢复", () => {
  const s = makeGame([{hp: 20}, {zan: 1}, {}]);
  const { events } = Engine.resolveRound(s, [act("zan10"), act("qiang", "p1"), act("dian", "p1")]);
  assert.equal(events.filter(e => e.kind === "silence").length, 1);
  assert.equal(s.players[0].hp, 13);
  assert.equal(s.players[0].zan, 0);
  assert.equal(s.players[0].pendingFlaw, 0);
  Engine.beginRound(s);
  Engine.resolveRound(s, [act("zan"), act("noop"), act("noop")]);
  assert.equal(s.players[0].zan, 1);
});

test("同速伤害合计达到阈值时，本轮已发出的攻击照常命中", () => {
  const s = makeGame([{hp: 20, zan: 1}, {zan: 1}, {}]);
  Engine.resolveRound(s, [act("qiang", "p3"), act("qiang", "p1"), act("noop")]);
  assert.equal(s.players[0].hp, 14);
  assert.equal(s.players[2].alive, false);
});

test("重锤导致沉默，后续防御、攒类抵挡与封闭失效", () => {
  for (const [skill, shot] of [["defense", "qiang"], ["zan10", "taunt"], ["closure", "taunt"], ["zan", "haixiao"], ["zanInf", "haixiao"]]) {
    const s = makeGame([{ hp: 30, zan: skill === "closure" ? 1 : 0 }, { zan: 4 }, { zan: 3, hp: 40, silenceThreshold: 40 }]);
    const { events } = Engine.resolveRound(s, [act(skill), act("chui"), act(shot, "p1")]);
    assert.equal(s.players[0].hp, 9);
    assert.equal(s.players[0].zan, 0);
    assert.ok(events.some(e => e.kind === "release" && e.reason === "silence" && e.skill === skill && e.speed === 7));
    assert.ok(events.some(e => e.kind === "hit" && e.targetId === "p1" && e.skill === shot));
    assert.ok(!events.some(e => e.kind === "gain" && e.playerId === "p1"));
  }
});

test("沉默者仍能成为改道原目标，自己的资源或技能不能被吸", () => {
  for (const skill of ["zan10", "buyFist", "haixiao"]) {
    const s = makeGame(Array.from({ length: 4 }, (_, i) => ({ hp: 60, zan: 5, silenceThreshold: i === 1 ? 6 : 50 })));
    const { events } = Engine.resolveRound(s, [act("absorb", "p2"), act(skill), act("qiang", "p2"), act("chui")]);
    assert.equal(s.players[0].hp, 39);
    assert.equal(s.players[1].hp, 45);
    assert.ok(events.some(e => e.kind === "redirect" && e.targetId === "p1"));
    assert.ok(!events.some(e => ["store", "gain", "fist"].includes(e.kind)));
  }
});

test("被沉默的枪手不再保护海啸，吸取者之后挨打也不会丢失已存入的技能", () => {
  const s = makeGame(Array.from({ length: 5 }, (_, i) => ({ hp: 60, zan: 5, silenceThreshold: [20, 50, 6, 50, 50][i] })));
  const { events } = Engine.resolveRound(s, [act("absorb", "p2"), act("haixiao"), act("qiang", "p2"), act("chui"), act("qiang", "p1")]);
  assert.ok(events.some(e => e.kind === "store" && e.speed === 8));
  assert.ok(events.some(e => e.kind === "silence" && e.playerId === "p1" && e.speed === 10));
  assert.equal(s.players[0].temporarySkill, "haixiao");
});

test("吸到拳风达阈值，蓄力仍被打断，吸取者之后不能改道", () => {
  const s = makeGame([{hp: 20}, {hp: 20}, {zan: 1}]);
  s.players[1].hasFist = true;
  const { events } = Engine.resolveRound(s, [act("absorb", "p2"), act("chargeFist"), act("qiang", "p2")]);
  assert.equal(s.players[1].chargedRound, null);
  assert.equal(s.players[1].hp, 14);
  assert.equal(events.some(e => e.kind === "redirect"), false);
  assert.equal(events.find(e => e.kind === "silence").speed, 4);
});

test("海啸达阈值时仍挡同速火球，下一轮的枪穿过防御", () => {
  for (const threshold of [6, 7]) {
    const s = makeGame([{ hp: 30, silenceThreshold: threshold }, { zan: 3 }, { zan: 2 }, { zan: 1, hp: 20, silenceThreshold: 20 }]);
    const { events } = Engine.resolveRound(s, [act("defense"), act("haixiao"), act("fireball", "p1"), act("qiang", "p1")]);
    assert.ok(events.some(e => e.kind === "block" && e.skill === "fireball" && e.by === "defense"));
    assert.equal(s.players[0].hp, threshold === 6 ? 18 : 24);
    assert.equal(events.filter(e => e.kind === "release" && e.playerId === "p1").length, 1);
  }
});

test("先被出拳打破反弹，后续不能吸走或反弹，日志区分破防与耗尽", () => {
  const s = makeGame([{ hp: 40, zan: 1 }, {}, { hp: 15, silenceThreshold: 20 }, { zan: 1 }]);
  Object.assign(s.players[1], {hasFist: true, chargedRound: 0});
  const { events } = Engine.resolveRound(s, [act("reflect"), act("punch", "p1"), act("absorb", "p1"), act("qiang", "p1")]);
  assert.ok(events.some(e => e.kind === "noStore" && e.reason === "targetSilenced"));
  assert.ok(!events.some(e => e.kind === "reflectSpent" || e.kind === "store"));
  assert.equal(s.players[2].alive, false);
});

test("先被出拳沉默的希望人没事无法阻止摄神", () => {
  const s = makeGame([{ hp: 40, zan: 1 }, {}, { zan: 5 }]);
  Object.assign(s.players[1], {hasFist: true, chargedRound: 0});
  Engine.resolveRound(s, [act("xiwang"), act("punch", "p1"), act("sheshen")]);
  assert.equal(s.players[0].hp, 4);
  assert.equal(s.players[2].pendingFlaw, 0);
});

for(const ruleset of ["standard","melee"]) {
  test(ruleset+"：自爆先于拳风，出拳目标已死仍有拳风，随后出拳落空",()=>{
    const s=Engine.createGame({ruleset,players:[{},{},{hp:20}]});
    Object.assign(s.players[0],{hasFist:true,chargedRound:0,fistsReceived:1});
    const {events}=Engine.resolveRound(s,[act("punch","p2"),act("selfdestruct"),act("absorb","p1")]);
    assert.deepEqual(s.players.map(p=>p.hp),[3,0,8]);
    assert.equal(s.players[0].hasFist,false);
    assert.deepEqual(events.filter(e=>["link","death","miss"].includes(e.kind)||e.tier==="fistWind"&&e.kind==="hit")
      .map(e=>[e.speed,e.kind]),[[2,"link"],[3,"death"],[4,"hit"],[5,"miss"]]);
  });
  test(ruleset+"：自爆致死或沉默出拳者，拳风和出拳均不发动，已用拳不退",()=>{
    for(const hp of [3,30]) {
      const s=Engine.createGame({ruleset,players:[{hp,silenceThreshold:3},{},{},{}]});
      Object.assign(s.players[0],{hasFist:true,chargedRound:0,fistsReceived:1});
      const {events}=Engine.resolveRound(s,[act("punch","p3"),act("selfdestruct"),act("zan"),act("absorb","p1")]);
      assert.equal(s.players[0].hasFist,false);
      assert.equal(s.players[3].hp,6);
      assert.equal(s.players[2].hp,3);
      assert.ok(events.some(e=>e.speed===3 && e.kind==="cancel" && e.skill==="punch" && e.reason===(hp===3?"death":"silence")));
      assert.ok(!events.some(e=>e.tier==="fistWind" || e.tier==="punch"));
    }
  });
}
