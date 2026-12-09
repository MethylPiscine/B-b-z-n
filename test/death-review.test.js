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
