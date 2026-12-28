"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const E=require("../js/engine"),AI=require("../js/ai"),R=AI.router;
const Random=require("../js/ai/seat-random");
const {reference}=require("./fixtures/ai-a0.json");
const game=(n=3,ruleset="standard")=>E.createGame({ruleset,players:Array.from({length:n},()=>({}))});
function leave(g, ...indices) {
  for(const i of indices) Object.assign(g.players[i],{alive:false,hp:0,deathRound:1,deathTier:3});
  g.round=2;
  return g;
}
function tinyTable(g,weight) {
  const table=AI.strategies.table.createTable();
  const pair={...g,players:g.players.filter(p=>p.alive)};
  const avg=E.getLegalActions(pair,pair.players[0].id).map(o=>o.type==="dian"?weight:o.type==="zan"?1-weight:0);
  table.importEntries({...table.metadata(g.ruleset),entries:[{key:table.stateKey(pair,0),avg}]},g.ruleset,"tiny");
  return table;
}

test("旧配置保留 Hard 加双人表，显式新 Hard 默认跟随，菜单无 default",()=>{
  for(const raw of [undefined,{}, {multi:"default",duel:"same"},{temperature:2}]) {
    assert.deepEqual(R.normalize(raw),{version:1,multi:"hard",duel:"table",temperature:raw?.temperature??1});
  }
  assert.equal(R.normalize({multi:"hard"}).duel,"same");
  assert.equal(R.normalize({multi:"default",duel:"hard"}).duel,"hard");
  assert.deepEqual(R.options(game(),"multi"),["hard","joint","ppo96","d3","d5","d8"]);
  assert.deepEqual(R.options(game(2),"multi"),[]);
  assert.ok(!R.options(game(2),"duel").includes("same"));
  assert.equal(R.resolve(game(2),{multi:"joint",duel:"same"}).policy,"joint");
  assert.deepEqual(R.options(game(),"duel"),["same","hard","joint","ppo96","table","dp-lp","cfr","dp-table"]);
  for(const bad of [{multi:"table"},{duel:"default"},{duel:"dt2"},{multi:"../ppo"},
      {version:2},{temperature:NaN},{temperature:0},{temperature:3.1},{path:"test"},[]])
    assert.throws(()=>R.normalize(bad));
});

test("人数资格固定于开局，残局显式指定优先，旧 dt2 配置迁移到 D3",async()=>{
  for(const mode of ["standard","melee"]) for(let n=2;n<=8;n++) {
    const g=game(n,mode);
    if(n>2) leave(g,...Array.from({length:n-2},(_,i)=>i+1));
    for(const config of [{multi:"ppo96"},{multi:"hard",duel:"ppo96"}]) {
      if(n===3&&mode==="standard") assert.equal(R.resolve(g,config).policy,"ppo96");
      else assert.throws(()=>R.resolve(g,config),/PPO/);
    }
    if(n>=3) {
      assert.equal(R.resolve(g,{multi:"dt2"}).policy,"dp-lp");
      assert.equal(R.resolve(g,{multi:"dt2",duel:"table"}).policy,"table");
    } else assert.throws(()=>R.resolve(g,{multi:"dt2"}),/3～8/);
    assert.equal(R.resolve(g,{multi:"joint"}).policy,"joint");
  }
  for(const field of ["maxZan","maxRounds"]) assert.throws(()=>R.resolve({...game(),[field]:24},{multi:"ppo96"}),/PPO/);
  const s=game(),cfg={multi:"ppo96",duel:"table"};
  assert.equal(R.resolve(s,cfg).policy,"ppo96");
  assert.equal(R.resolve(leave(s,1),cfg).policy,"table");
  assert.equal(R.resolve(leave(game(4),1),{multi:"dt2"}).policy,"d3");
});

test("B5.2 混合 D 席位及旧配置，减员后按各自双人覆盖选招",async()=>{
  const g=game(8,"melee"),ctx=await R.match(892);
  const seats=[null,{multi:"dt2",duel:"joint",temperature:2},{multi:"d5"},{multi:"d8"},null,null,null,null];
  const rows=await R.decideRound(g,seats,ctx);
  assert.deepEqual(rows.map(r=>r?.strategy??null),[null,"d3","d5","d8",null,null,null,null]);
  assert.equal(rows[1].config.temperature,2);
  leave(g,0,2,4,5,6,7);
  const end=await R.decideRound(g,seats,ctx);
  assert.equal(end[1].strategy,"joint");
  assert.equal(end[3].strategy,"dp-lp");
  assert(!end[2]);
  for(const id of ["d3","d5","d8"]){
    assert.throws(()=>R.normalize({multi:"hard",duel:id}));
    assert.throws(()=>R.resolve(game(2),{multi:id}));
  }
});
test("原席顺序展开目标，双枪只列无序对，保留临时技能",()=>{
  const g=leave(game(5),1);
  Object.assign(g.players[3],{zan:9,temporarySkill:"reflect"});
  const items=R.legal(g,g.players[3]);
  assert.deepEqual(items.filter(x=>x.action.targets).map(x=>x.key),["qiang:p1:p3","qiang:p1:p5","qiang:p3:p5"]);
  assert.ok(items.some(x=>x.key==="useTemporary"));
  assert.ok(items.every(x=>!x.key.includes("p2")&&!x.key.includes("p4")));
  assert.deepEqual(R.legal(g,g.players[1]),[]);
});

test("A0 种子重现 Hard，公开历史保留，真人输入和调度顺序无影响",async()=>{
  const m=await R.match(reference.seed),s=game(),hard={multi:"hard"};
  assert.equal(m.protocol,"match-v1");
  for(const row of reference.native.trace) {
    const expected=row[0];
    const before=structuredClone(s);
    const actual=await R.decide(s,"p1",hard,m);
    assert.equal(actual.key,expected[0]);
    assert.equal(actual.strategy,expected[1]);
    assert.deepEqual(s,before);
    const moves=row.map((x,i)=>x&&R.legal(s,s.players[i]).find(item=>item.key===x[0]).action);
    assert.ok(E.resolveRound(s,moves).ok);
    if(s.phase==="resolved") E.beginRound(s);
  }
  assert.equal(s.winner,"p1");
  assert.equal(await R.decide(s,"p1",hard,m),null);
  const g=game(),seats=[hard,null,hard];
  const pending=R.decideRound(g,seats,m,{detail:true});
  g.players[2].zan=12;
  const first=await pending;
  const fresh=game();
  fresh.moves=[{type:"zan"}];
  assert.equal(first[1],null);
  for(const i of [2,0]) {
    const item=await R.decide(fresh,"p"+(i+1),hard,m,{detail:true});
    assert.deepEqual(first[i],item);
    assert.ok(Math.abs(item.rows.reduce((a,x)=>a+x.prob,0)-1)<1e-9);
  }
});

test("独立随机序列支持重放，局号、原席、轮次及 ID 均参与派生",async()=>{
  const match=await R.match(0);
  const sample=async(...args)=>{
    const roll=await Random.drawFor(...args);
    return [roll(),roll(),roll()];
  };
  const orig=await sample(match,1,0,"p1");
  for(const args of [[match,2,0,"p1"],[match,1,1,"p1"],[match,1,0,"p9"],[await R.match(0,1),1,0,"p1"]])
    assert.notDeepEqual(await sample(...args),orig);
  assert.deepEqual(await sample(structuredClone(match),1,0,"p1"),orig);
  await assert.rejects(R.match(-1));
});

test("同回合分席查表温度与不同房间互不影响，未命中有明确原因",async t=>{
  const level=AI.getLevel();
  t.after(()=>AI.setLevel(level));
  AI.setLevel("easy");
  const g=leave(game(4),0,2),table=tinyTable(g,.9),other=tinyTable(g,1),m=await R.match(17);
  const seats=[null,{temperature:1},null,{temperature:2}];
  const [first,second]=await Promise.all([table,other].map(table=>R.decideRound(g,seats,m,{table})));
  const prob=d=>d.rows.find(x=>x.opt.type==="dian").prob;
  assert.equal(prob(first[1]),.9);
  assert.ok(Math.abs(prob(first[3])-.75)<1e-9);
  assert.equal(first[3].source,"tiny");
  assert.deepEqual(second[1].action,{type:"dian",target:"p4"});
  assert.deepEqual(second[3].action,{type:"dian",target:"p2"});
  assert.equal(await R.decide(g,"p3",{},m,{table}),null);
  g.round=21;
  const mixed=await R.decideRound(g,[null,{multi:"hard"},null,{}],m,{table});
  assert.equal(mixed[1].strategy,"heuristic");
  assert.equal(mixed[3].strategy,"table");
  g.players[1].hp=5;
  const miss=await R.decide(g,"p4",{},m,{table});
  assert.equal(miss.policy,"table");
  assert.equal(miss.strategy,"heuristic");
  assert.match(miss.reason,/没有当前局面/);
  assert.equal(AI.getLevel(),"easy");
});

test("浏览器脚本依首页顺序加载，非安全上下文使用可重放的独立协议",async()=>{
  const root=path.join(__dirname,"..");
  const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
  const ctx=vm.createContext({structuredClone,console});
  for(const [,f] of html.matchAll(/src="(js\/(?:engine|ai|ai\/[\w-]+)\.js)/g))
    vm.runInContext(fs.readFileSync(path.join(root,f),"utf8"),ctx,{filename:f});
  const browser=ctx.BoBoZanAI.router;
  const m=await browser.match("本地对局");
  assert.equal(m.protocol,"local-v1");
  const s=game(),cfg={multi:"hard"};
  assert.deepEqual(structuredClone(await browser.decide(s,"p2",cfg,m)),await R.decide(s,"p2",cfg,m));
  await assert.rejects(browser.match(1,0,"match-v1"),/无法精确复现/);
});
