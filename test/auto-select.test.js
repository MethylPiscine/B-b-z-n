"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const E=require("../js/engine"),A=require("../js/ai/auto-select"),R=require("../js/ai/router");
const {build}=require("../js/server/model-catalog");
const {algorithms,parse}=require("../js/ai/model-registry");
const game=(n,ruleset="standard",opts={})=>E.createGame({ruleset,players:Array.from({length:n},()=>({})),...opts});
function fixture(){
  const c={version:1,registry:{},tables:{}};
  for(const mode of ["standard","melee"]){
    c[mode]={};c.registry[mode]={};
    for(const [id,p] of Object.entries({ppo96:9,"dp-lp":8,d3:7,d8:6,d5:5,"dp-table":4,cfr:3,joint:1,hard:0})){
      const name="0"+p+" "+algorithms[id].label;
      const row=c.registry[mode][id]=parse(name);
      c[mode][name]=["_v1"];
      if(id==="ppo96")row.file="policy-96.json";
      if(id==="dp-lp")row.file="dp-lp-v020-"+mode+".bzv";
      if(algorithms[id].type==="table"){
        row.table=mode+id+".json";
        c.tables[row.table]={mode,kind:name,name:"_v1",sha256:"1".repeat(64)};
      }
    }
  }
  return c;
}
function rename(c,id,folder){
  const r=c.registry.standard[id];
  c.standard[folder]=c.standard[r.folder];delete c.standard[r.folder];
  Object.assign(r,parse(folder));
}
const ids=(g,c,phase)=>A.rank(g,c,phase).candidates.map(x=>x.id);
test("原始人数限定、模式与双人残局分开，8 减至 3 仍不启用 PPO",()=>{
  const c=fixture();
  rename(c,"d3","07 D3 [4-6]");rename(c,"d8","06 D8 [7-8]");
  for(const [n,first] of [[2,"dp-lp"],[3,"ppo96"],[4,"d3"],[5,"d3"],[6,"d3"],[7,"d8"],[8,"d8"]])
    assert.equal(ids(game(n),c)[0],first);
  assert.equal(ids(game(3,"melee"),c)[0],"d3");
  const g=game(8);
  g.players.forEach((p,i)=>p.alive=i<3);
  assert.equal(ids(g,c)[0],"d8");
  g.players[2].alive=false;
  assert.deepEqual(ids(g,c),["dp-lp","dp-table","cfr","joint","hard"]);
  assert.equal(ids(game(3),c,"duel")[0],"ppo96");
  assert.throws(()=>A.rank(g,c,"multi"));
});
test("自定义上限过滤，区分短局现场求解与 25 回合查表",()=>{
  const c=fixture();
  assert.deepEqual(ids(game(2,"standard",{maxRounds:15}),c),["dp-lp","joint","hard"]);
  assert.deepEqual(ids(game(3,"standard",{maxRounds:15}),c),["d3","d8","d5","joint","hard"]);
  for(const n of [2,3,8])for(const opts of [{maxRounds:26},{maxZan:9}])
    assert.deepEqual(ids(game(n,"standard",opts),c),["joint","hard"]);
  const g=game(2);g.players[1].silenceThreshold=999;
  assert.ok(!ids(g,c).includes("cfr"));
});
test("同号次序固定，无编号退出排序，DP-LP 自身人数限制和优先级不影响共享表",()=>{
  const c=fixture();
  rename(c,"dp-lp","DP-LP [2]");rename(c,"d8","07 D8");rename(c,"d5","D5");
  assert.deepEqual(ids(game(4),c),["d3","d8","joint","hard"]);
  assert.equal(ids(game(2),c)[0],"dp-table");
  delete c.registry.standard["dp-lp"].file;
  assert.deepEqual(ids(game(4),c),["joint","hard"]);
});
test("一个共享文件损坏只加载一次，PPO 失败后按序回退，取消不转成保底",async()=>{
  const calls=[],c=fixture(),g=game(3);
  const r=await A.select(g,c,{prepare:async id=>{calls.push(id);throw Error("损坏");}});
  assert.deepEqual(calls,["ppo96","dp-lp"]);
  assert.equal(r.id,"joint");
  assert.deepEqual(r.attempts.map(a=>a.id),["ppo96","d3","d8","d5"]);
  await assert.rejects(A.select(g,c,{cancelled:()=>true}),/取消/);
});
test("双人 DP-LP → 独立 JSON → CFR，缺清单、空目录、无编号 Hard 仍可出招",async()=>{
  const g=game(2),c=fixture();
  const r=await A.select(g,c,{prepare:async id=>{if(id!=="cfr")throw Error("读取失败");}});
  assert.equal(r.id,"cfr");assert.equal(r.config.duel,"table");
  rename(c,"hard","Hard");rename(c,"joint","Joint");
  for(const absent of [null,{},build("missing-b542-models",{strict:false}),c]){
    const x=await A.select(g,absent);
    assert.equal(x.id,"hard");assert.equal(x.emergency,true);
    const rows=await R.decideRound(g,[x.config,null],await R.match(541));
    assert.ok(rows[0].action);
  }
});
test("旧配置和显式同策略残局不经过排序",()=>{
  const g=game(4);g.players[0].alive=g.players[1].alive=false;
  for(const [input,expected] of [[{},"table"],[{multi:"default",duel:"same"},"table"],
    [{multi:"dt2",duel:"same"},"dp-lp"],[{multi:"dt2",duel:"joint"},"joint"],[{multi:"hard"},"hard"]])
    assert.equal(R.resolve(g,input).policy,expected);
});
