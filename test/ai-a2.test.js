"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const {webcrypto}=require("node:crypto");
const {build}=require("../tools/for_ai/model-catalog");
const R=require("../js/ai").router,E=require("../js/engine");
const {reference}=require("./fixtures/ai-a0.json");
const root=path.resolve(__dirname,"..");
const s3=()=>E.createGame({players:[{},{},{}]});
const ppo={multi:"ppo96"},joint={multi:"joint"};

test("发布目录与清单一致，PPO 文件身份与冻结记录一致",async()=>{
  assert.deepEqual(build(),require("../models/catalog.json"));
  const [m]=await R.prepare(s3(),[null,joint,ppo]);
  assert.equal(m.sha256,reference.names.P.split(":").at(-1));
  assert.equal(m.step,96);
  assert.deepEqual(await R.prepare(s3(),[joint,null,joint]),[]);
});

test("PPO 资格按原始席位及标准上限过滤，4 人剩 3 人仍拒绝",async()=>{
  const g=E.createGame({players:[{},{},{},{}]});
  g.players[1].alive=false;
  for(const s of [g,E.createGame({}),{...s3(),maxRounds:20},{...s3(),maxZan:10},{...s3(),ruleset:"melee"}]) {
    for(const phase of ["multi","duel"]) assert.ok(!R.options(s,phase).includes("ppo96"));
    await assert.rejects(R.prepare(s,s.players.map(()=>ppo)),/标准原始三人/);
  }
});

test("原生 HJP 逐回合动作与目标符合 04-B 首局，死亡席保留，PPO 继续推理",async()=>{
  const s=s3(),m=await R.match(reference.seed);
  for(const trace of reference.native.trace) {
    const rows=await R.decideRound(s,[{multi:"hard"},joint,ppo],m);
    assert.deepEqual(rows.map(d=>d?.key??null),trace.map(x=>x?.[0]??null));
    assert.equal(rows[2].strategy,"ppo96");
    if(s.round>=3) assert.equal(rows[1],null);
    assert.ok(E.resolveRound(s,rows.map(d=>d?.action??null)).ok);
    if(s.phase==="resolved") E.beginRound(s);
  }
  assert.equal(s.winner,"p1");
});

test("镜像交换相对目标，双枪、临时技能、掩码与查表温度隔离",async()=>{
  const g=s3(),m=await R.match(301);
  const dist=async(s,t=1)=>{
    const d=await R.decide(s,"p1",{...ppo,temperature:t},m,{detail:true});
    assert.ok(Math.abs(d.rows.reduce((sum,row)=>sum+row.prob,0)-1)<1e-10);
    return Object.fromEntries(d.rows.map(x=>[x.key,x.prob]));
  };
  const initial=await dist(g);
  assert.ok(Math.abs(initial.zan-.9668013940606459)<1e-12);
  assert.deepEqual(await dist(g,3),initial);
  g.players[0].zan=4;
  g.players[0].temporarySkill="reflect";
  g.players[1].hp=2;
  g.players[2].zan=5;
  const a=await dist(g);
  [g.players[1],g.players[2]]=[g.players[2],g.players[1]];
  const b=await dist(g);
  assert.ok(a["qiang:p2:p3"]>0&&a.useTemporary>0);
  for(const [k,v] of Object.entries(a)) assert.ok(Math.abs(v-b[k])<1e-12,k);
  g.players[0].flaw=1;
  assert.deepEqual(Object.keys(await dist(g)).sort(),["noop","selfdestruct"]);
});

test("双人显式覆盖优先，联合搜索和 PPO 均可跟随或切换",async()=>{
  const g=s3(),m=await R.match(98);
  Object.assign(g.players[1],{alive:false,hp:0,deathRound:1,deathTier:3});
  g.round=2;
  const table=require("../js/ai/table").createTable();
  const pair=E.createGame({});
  const avg=E.getLegalActions(pair,"p1").map(o=>Number(o.type==="dian"));
  table.importEntries({...table.metadata("standard"),entries:[{key:table.stateKey(pair,0),avg}]});
  for(const cfg of [ppo,joint]) {
    const rows=await R.decideRound(g,[cfg,null,{...cfg,duel:"table"}],m,{table});
    assert.equal(rows[0].strategy,cfg.multi);
    assert.equal(rows[2].strategy,"table");
    assert.deepEqual(rows[2].action,{type:"dian",target:"p1"});
  }
  const swapped=await R.decideRound(g,[{...ppo,duel:"joint"},null,{...joint,duel:"ppo96"}],m);
  assert.deepEqual(swapped.map(x=>x?.strategy),["joint",undefined,"ppo96"]);
});

test("浏览器按需加载与并发复用，拒绝重复默认和同长度错误快照，修复后可重试",async()=>{
  let fault="two",reads=0;
  const fetch=async url=>{
    const name=decodeURIComponent(url);
    const bytes=fs.readFileSync(path.join(root,name));
    if(name==="models/catalog.json") {
      const c=JSON.parse(bytes);
      if(fault==="two") c.standard[c.registry.standard.ppo96.folder].push("_second");
      return new Response(JSON.stringify(c));
    }
    reads++;
    if(fault==="missing") return new Response(null,{status:404});
    if(fault==="corrupt") bytes[40]^=1;
    return new Response(bytes);
  };
  const ctx=vm.createContext({crypto:webcrypto,TextEncoder,TextDecoder,fetch,console});
  const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
  for(const [,f] of html.matchAll(/src="(js\/(?:engine|ai|ai\/[\w-]+)\.js)/g))
    vm.runInContext(fs.readFileSync(path.join(root,f),"utf8"),ctx,{filename:f});
  const browser=ctx.BoBoZanAI.router,g=s3(),m=await R.match(321);
  await browser.decide(g,"p1",joint,m);
  assert.equal(reads,0);
  const run=()=>browser.decide(g,"p1",ppo,m,{detail:true});
  await assert.rejects(run(),/唯一/);
  fault="missing";
  await assert.rejects(run(),/404/);
  fault="corrupt";
  await assert.rejects(run(),/SHA-256/);
  fault=null;
  const rows=await Promise.all([run(),run(),run()]);
  assert.equal(reads,3);
  assert.deepEqual(structuredClone(rows[0]),await R.decide(g,"p1",ppo,m,{detail:true}));
});
