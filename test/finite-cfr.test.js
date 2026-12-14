const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../js/engine.js");
const T = require("../js/ai/table.js");
const {actions,step} = require("../training/tabular_cfr_full.js");
function play(mode,round,hp,zan,a="defense",b="defense") {
  const s=E.createGame({ruleset:mode});
  s.round=round;
  s.players.forEach((p,i)=>Object.assign(p,{hp:hp[i],zan:zan[i]}));
  return step(s,[a,b].map((x,i)=>actions(s,i).find(o=>o.type===x)));
}

test("一般模式双人查表区分双方临时槽，临时出招拥有独立概率", () => {
  const table = T.createTable();
  const state = E.createGame({ players: [{ zan: 1 }, {}] });
  state.players[0].temporarySkill = "reflect";
  state.players[1].temporarySkill = "haixiao";
  const key = T.stateKey(state, 0);
  assert.deepEqual(key.slice(16), [2, 1]);
  assert.deepEqual(T.stateKey(state, 1).slice(16), [1, 2]);
  assert.deepEqual(T.restore(key, "standard").players.map(p => p.temporarySkill), ["reflect", "haixiao"]);
  table.importEntries({
    ...T.metadata("standard"),
    entries: [{ key, avg: actions(state, 0).map(o => Number(o.type === "useTemporary")) }]
  });
  assert.deepEqual(table.choose(state, "p1", () => 0), { type: "useTemporary" });
  state.players[1].temporarySkill = null;
  assert.equal(table.lookup(state, "p1"), null);
});
for(const mode of ["standard","melee"]) {
  test(mode+" 训练模拟终局与上限",()=>{
    assert.equal(play(mode,24,[6,6],[1,0]).phase,"choosing");
    assert.equal(play(mode,25,[6,6],[1,0]).winner,"p1");
    assert.equal(play(mode,25,[5,6],[6,0]).winner,"p2");
    assert.equal(play(mode,25,[6,6],[1,1]).winner,null);
    assert.equal(play(mode,25,[6,1],[0,0],"dian","zan").winner,"p1");
    const standard=mode==="standard";
    const s=play(mode,1,[6,6],[standard?24:6,0],standard?"zan10":"zan","defense");
    assert.equal(T.stateKey(s,0)[1],standard?25:6);
  });
  test(mode+" 同一局面分回合查表及格式拒绝",async()=>{
    const tab=T.createTable(),s=E.createGame({ruleset:mode}),meta=T.metadata(mode);
    const entries=[25,1].map((t,i)=>({key:[...T.stateKey(s,0),t],avg:actions(s,0).map((_,j)=>+(j===i))}));
    const data={...meta,version:3,fields:meta.fields+",remaining",entries};
    await tab.importFile(new Blob([JSON.stringify(data).replace("},{","},"+" ".repeat(1048576)+"{")]),mode);
    assert.equal(tab.lookup(s,"p1").probs[0],1);
    s.round=25;
    assert.equal(tab.lookup(s,"p1").probs[1],1);
    const remaining = T.stateKey(s,0).length;
    for(const [index,bad] of [[remaining,0],[remaining,26],[1,E.maxZan(mode)+1]]) {
      const copy=structuredClone(data);
      copy.entries[0].key[index]=bad;
      assert.throws(()=>tab.importEntries(copy));
    }
    assert.equal(tab.lookup(s,"p1").probs[1],1);
  });
}
