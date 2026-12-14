"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../js/engine.js");
const action = (type, target) => ({type, target});

for (const ruleset of ["standard", "melee"]) {
  test(ruleset + "：刀致命取消出拳及拳风，已消耗资源不退", () => {
    const s = E.createGame({ruleset, players:[{zan:2},{hp:2},{}]});
    s.round = 2;
    Object.assign(s.players[1], {hasFist:true,fistsReceived:1,chargedRound:1});
    E.resolveRound(s,[action("dao","p2"),action("punch","p1"),action("absorb","p2")]);
    assert.deepEqual(s.players.map(p=>p.hp),[6,0,6]);
    assert.equal(s.players[1].deathTier,1);
    assert.equal(s.players[1].hasFist,false);
    assert.equal(s.players[0].zan,1);
    assert.ok(!Object.hasOwn(s.players[1],"pendingDeath"));
  });
  test(ruleset + "：致命刀伤者自爆取消，同档互刀仍同时生效", () => {
    const s = E.createGame({ruleset,players:[{hp:3,zan:1},{hp:2}]});
    assert.ok(E.getLegalActions(s,"p2").some(a=>a.type==="selfdestruct"));
    E.resolveRound(s,[action("dao","p2"),action("selfdestruct")]);
    assert.equal(s.players[0].hp,3);
    assert.equal(s.winner,"p1");
    const mutual = E.createGame({ruleset,players:[{hp:2,zan:1},{hp:2,zan:1}]});
    E.resolveRound(mutual,[action("dao","p2"),action("dao","p1")]);
    assert.equal(mutual.winner,null);
    assert.deepEqual(mutual.players.map(p=>p.deathTier),[1,1]);
  });
  test(ruleset + "：已得拳不能购拳，全死吸取者归还资源，混合吸取者不归还", () => {
    for (const mixed of [false,true]) {
      const s = E.createGame({ruleset,players:[{zan:1},{},{}]});
      s.players[1].fistsReceived=1;
      assert.ok(!E.getLegalActions(s,"p2").some(a=>a.type==="buyFist"));
      E.resolveRound(s,[action("buyFist"),action("absorb","p1"),action(mixed?"absorb":"zan","p1")]);
      assert.equal(s.players[1].alive,false);
      assert.equal(s.players[0].hasFist,!mixed);
      assert.equal(s.players[2].hasFist,mixed);
      assert.equal(s.players[0].zan,0);
    }
  });
}

for (const ruleset of ["standard","melee"]) {
  for (const attack of ["dao","selfdestruct"]) {
    test(ruleset+"："+attack+"先击杀出拳目标，吸目标无拳风，吸出拳者仍有拳风",()=>{
      const s=E.createGame({ruleset,players:[{},{hp:2},{zan:1},{hp:30},{hp:30}]});
      Object.assign(s.players[0],{hasFist:true,fistsReceived:1,chargedRound:0});
      const {events}=E.resolveRound(s,[action("punch","p2"),action("zan"),action(attack,"p2"),
        action("absorb","p2"),action("absorb","p1")]);
      assert.equal(s.players[1].alive,false);
      assert.equal(s.players[3].hp,attack==="dao"?30:27);
      assert.equal(s.players[4].hp,21);
      assert.deepEqual(events.filter(e=>e.tier==="fistWind" && e.kind==="hit")
        .map(e=>[e.viaId,e.targetId,e.damage]),[["p1","p5",9]]);
      assert.ok(events.some(e=>e.tier==="punch" && e.kind==="miss"));
      assert.ok(!events.some(e=>e.kind==="silence" && e.playerId==="p4"));
    });
  }
  test(ruleset+"：被吸者已沉默仍存活，其他人的出拳路径仍有拳风",()=>{
    const s=E.createGame({ruleset,players:[{},{hp:30,silenceThreshold:2},{zan:1},{hp:30}]});
    Object.assign(s.players[0],{hasFist:true,fistsReceived:1,chargedRound:0});
    E.resolveRound(s,[action("punch","p2"),action("zan"),action("dao","p2"),action("absorb","p2")]);
    assert.equal(s.players[1].hp,10);
    assert.equal(s.players[3].hp,21);
  });
}

for (const ruleset of ["standard","melee"]) {
  test(ruleset+"：拳风前沉默令续蓄中断，其他人的出拳不会额外触发蓄力拳风",()=>{
    for(const attack of ["dao","selfdestruct"]) for(const incoming of [false,true]) {
      const s=E.createGame({ruleset,players:[{},{hp:30,silenceThreshold:2},{zan:1},{hp:30}]});
      for(const p of s.players.slice(0,2)) Object.assign(p,{hasFist:true,fistsReceived:1,chargedRound:0});
      const {events}=E.resolveRound(s,[incoming?action("punch","p2"):action("zan"),action("chargeFist"),
        action(attack,"p2"),action("absorb","p2")]);
      assert.deepEqual(events.filter(e=>e.kind==="interrupt").map(e=>[e.tier,e.reason]),[[attack,"silence"]]);
      assert.deepEqual(events.filter(e=>e.tier==="fistWind" && e.kind==="hit").map(e=>e.damage),incoming?[9]:[]);
      assert.equal(s.players[1].chargedRound,null);
      E.beginRound(s);
      const legal=E.getLegalActions(s,"p2").map(a=>a.type);
      assert.ok(legal.includes("chargeFist") && !legal.includes("punch"));
    }
  });
  test(ruleset+"：拳风轮之后受到沉默不追溯取消已经完成的蓄力",()=>{
    const s=E.createGame({ruleset,players:[{},{hp:30}]});
    for(const p of s.players) Object.assign(p,{hasFist:true,fistsReceived:1,chargedRound:0});
    E.resolveRound(s,[action("punch","p2"),action("chargeFist")]);
    E.beginRound(s);
    assert.ok(E.getLegalActions(s,"p2").some(a=>a.type==="punch"));
  });
}


test("枪在速度 8 已改道，原目标死于速度 9 海啸，速度 10 仍命中吸取者",()=>{
  const s=E.createGame({players:[{zan:1,hp:30,silenceThreshold:60},{hp:2},{hp:30,silenceThreshold:60},{zan:5}]});
  const {events}=E.resolveRound(s,[action("qiang","p2"),action("noop"),action("absorb","p2"),action("haixiao")]);
  assert.deepEqual(events.filter(e=>e.kind==="redirect" || e.kind==="death" ||
    (e.kind==="hit" && e.skill==="qiang")).map(e=>[e.speed,e.kind,e.playerId||e.targetId]),
    [[8,"redirect","p3"],[9,"death","p2"],[10,"hit","p3"]]);
  assert.equal(s.players[2].hp,18);
});
