"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const M=require("../js/ai/model-registry"),{build}=require("../js/server/model-catalog");
const locate=require("../js/strategy-files");
function fixture(t){
  const dir=fs.mkdtempSync(path.join(__dirname,"bobozan-registry-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const add=name=>fs.mkdirSync(path.join(dir,name),{recursive:true});
  return {dir,add,scan:()=>build(dir,{strict:false})};
}
test("登记算法、可选优先级及原始人数范围，拒绝异常名称",()=>{
  assert.equal(M.parse("00 Joint").priority,0);
  assert.equal(M.parse("D3").priority,null);
  assert.deepEqual(M.parse("09 D8 [4-6]").players,[4,6]);
  assert.deepEqual(M.parse("PPO [3]").players,[3,3]);
  for(const bad of ["10 Hard","01 D5 [7-3]","D3 [9]","../PPO","00 Fake","0 Hard"])assert.equal(M.parse(bad),null);
});
test("缺目录可启动，重复算法或默认目录只隔离该项",t=>{
  const {dir,add,scan}=fixture(t);
  assert.deepEqual(scan().registry.standard,{});
  for(const name of ["09 D3","08 D3 [3]","00 Hard","00 Joint","05 D8","07 PPO/_a","07 PPO/_b","07 未注册"])add("standard/"+name);
  assert.throws(()=>build(dir),/未注册/);
  const c=scan();
  assert.equal(c.registry.standard.d3,undefined);
  assert.equal(c.registry.standard.ppo96,undefined);
  assert.equal(c.registry.standard.d8.requires,"dp-lp");
  assert.equal(c.registry.standard.hard.priority,0);
  for(const reason of ["重复算法","多个默认","优先级重复","未注册","melee 未发现"])
    assert.ok(c.warnings.some(w=>w.includes(reason)));
});
test("旧版平铺价值表和双人 JSON 清单仍可定位",()=>{
  const old={version:1,melee:{"01 DP-LP":["_v020"]},tables:{"old.json":{mode:"melee",kind:"01 DP-LP",name:"_v020"}}};
  assert.deepEqual(M.valuePath(old,"melee"),["melee","01 DP-LP"]);
  assert.deepEqual(locate(old,"melee"),["models","melee","01 DP-LP","_v020","old.json"]);
  old.melee["01 DP-LP"]=["_a/../b"];
  assert.throws(()=>locate(old,"melee"));
});
test("改名、切换下划线及损坏摘要不依赖旧路径",t=>{
  const {dir,add,scan}=fixture(t);
  const base=path.join(dir,"standard/CFR");
  for(const n of ["_a","b"]){
    add("standard/CFR/"+n);
    fs.writeFileSync(path.join(base,n,n+".json"),JSON.stringify({ruleset:"standard",rulesVersion:"2026-12-14",maxRounds:25,maxZan:25,entries:[]}));
  }
  assert.equal(locate(scan(),"standard").at(-1),"_a.json");
  fs.renameSync(base+"/_a",base+"/a");fs.renameSync(base+"/b",base+"/_b");
  fs.renameSync(base,base.replace(/CFR$/,"09 CFR [2]"));
  assert.deepEqual(locate(scan(),"standard"),["models","standard","09 CFR [2]","_b","b.json"]);
  const bad=build(dir,{strict:false,pins:{"b.json":{sha256:"bad"}}});
  assert.throws(()=>locate(bad,"standard"));
  assert.match(bad.warnings[0],/摘要/);
});
