"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const E=require("../js/engine.js");
const F=require("../js/game-files.js");
const defense={type:"defense"};
const gain=[{type:"zan"},defense];

for(const [ruleset,cap] of [["standard",25],["melee",6]]) {
  test(ruleset+" 自定义上限贯穿开局、资源轮、下一回合与排名",()=>{
    const players=[{zan:99},{}];
    const ordinary=E.createGame({ruleset,players});
    assert.equal(ordinary.maxRounds,25);
    assert.equal(ordinary.players[0].zan,cap);
    const s=E.createGame({ruleset,players,maxRounds:27,maxZan:100});
    s.round=26;
    E.resolveRound(s,gain);
    assert.equal(s.phase,"resolved");
    assert.ok(s.lastRound.events.some(e=>e.cap===100 && e.after===100));
    E.beginRound(s);
    assert.equal(s.players[0].zan,100);
    E.resolveRound(s,gain);
    assert.equal(s.players[0].zan,100);
    assert.equal(s.winner,"p1");
    assert.equal(s.lastRound.events.at(-1).reason,"limit");
    const short=E.createGame({ruleset,maxZan:0,maxRounds:1,players});
    E.resolveRound(short,gain);
    assert.equal(short.players[0].zan,0);
    assert.equal(short.phase,"gameover");
  });
}

test("自定义上限不误用训练表，无效上限被拒绝",()=>{
  const t=require("../js/ai/table.js").createTable();
  const s=E.createGame();
  const avg=E.getLegalActions(s,"p1").map(a=>Number(a.type==="zan"));
  t.importEntries({...t.metadata("standard"),entries:[{key:t.stateKey(s,0),avg}]});
  assert.ok(t.lookup(s,"p1"));
  for(const config of [{maxZan:26},{maxRounds:26}]) assert.equal(t.lookup(E.createGame(config),"p1"),null);
  for(const config of [{maxZan:-1},{maxRounds:0},{maxRounds:1.2}]) assert.throws(()=>E.createGame(config));
});

test("局面与实战记录区分双枪、背包、AI 托管和锁定，接管不带历史选择",()=>{
  const s=E.createGame({players:[{zan:2},{},{}]});
  s.round=9;
  Object.assign(s.players[0],{hasFist:true,fistsReceived:1,chargedRound:8});
  s.players[1].temporarySkill="reflect";
  const actions=[{type:"qiang",targets:["p2","p3"]},{type:"useTemporary"},null];
  const controls=actions.map((action,i)=>({default:"manual",preset:action ?
    {source:"manual",locked:i===0,action}:{source:"ai",locked:false}}));
  const pos=F.position(s,{controls,seed:123,view:"admin"});
  assert.deepEqual(F.readPosition(F.stringify(pos)),pos);
  const game=F.toState(pos);
  E.resolveRound(game,[actions[0],actions[1],defense]);
  const snap=F.snapshot(game,pos.players,pos.players,["manual","manual","ai"]);
  assert.deepEqual(snap.decisions[0].action,actions[0]);
  assert.deepEqual(snap.decisions[1].action,actions[1]);
  assert.equal(snap.decisions[2].source,"ai");
  const file=F.stringify(F.match(game,pos.players,[snap],{setup:pos}));
  const branch=F.positionAt(file,9);
  assert.deepEqual(branch.players,s.players);
  assert.ok(branch.controls.every(c=>!c.preset));
  controls[0].preset.action.targets=["p2","p2"];
  assert.throws(()=>F.position(s,{controls}),/双枪/);
  assert.throws(()=>F.readPosition(file));
  assert.throws(()=>F.readMatch(pos));
});

test("未完对局、自然破绽激活、管理员净修改及历史只读",()=>{
  const s=E.createGame({maxRounds:2});
  const initial=structuredClone(s.players);
  assert.deepEqual(F.positionAt(F.stringify(F.match(s,initial,[])),1).players,initial);
  E.resolveRound(s,[{type:"zan10"},defense]);
  const first=F.snapshot(s,initial);
  E.beginRound(s);
  const baseline=structuredClone(s.players);
  assert.ok(s.activatedFlaws.length);
  const pos=F.positionAt(F.match(s,initial,[first]),2);
  assert.deepEqual(F.toState(pos).players,baseline);
  assert.deepEqual(F.toState(pos).activatedFlaws,s.activatedFlaws);
  Object.assign(s.players[1],{hp:30,maxHp:30});
  const before=structuredClone(s.players);
  E.resolveRound(s,[{type:"bogus"},defense]);
  const second=F.snapshot(s,before,baseline);
  assert.equal(second.decisions[0].action.type,"noop");
  assert.deepEqual(second.changes.map(c=>c.field),["hp","maxHp"]);
  const file=F.readMatch(F.stringify(F.match(s,initial,[first,second],{usedAdmin:true})));
  assert.deepEqual(F.positionAt(file,2).players,before);
  file.rulesVersion="历史版本";
  assert.deepEqual(F.readMatch(file).history,s.history);
  assert.throws(()=>F.positionAt(file,2));
  file.snapshots[1].players.reverse();
  assert.throws(()=>F.readMatch(file),/座位/);
});

test("2～8 席与开发者状态校验",()=>{
  const s=E.createGame({players:Array.from({length:8},()=>({hp:60}))});
  assert.throws(()=>F.position(s),/开发者/);
  const pos=F.position(s,{developer:true});
  assert.equal(F.toState(pos).players.length,8);
  for(const patch of [{id:"p2"},{hp:-1},{zan:26},{temporarySkill:"nuke"},{pendingDeath:true}]) {
    const bad=structuredClone(pos);
    Object.assign(bad.players[0],patch);
    assert.throws(()=>F.readPosition(bad));
  }
  assert.throws(()=>F.readPosition({...pos,formatVersion:2}));
});


const Session=require("../js/test-session.js");
const official=require("../js/data/positions.json");

test("T3 游玩视角遵循未锁定对手预设，下一回合恢复 AI，非首席能接管",()=>{
  const pos=structuredClone(official[0]);
  pos.controls[1].preset.locked=false;
  const t=new Session(pos);
  assert.throws(()=>t.setView("play",1));
  t.submit(defense);
  const first=t.settle(()=>assert.fail("不应抽样"));
  assert.deepEqual(first.decisions[1].action,pos.controls[1].preset.action);
  assert.equal(t.match().usedAdmin,false);
  assert.throws(()=>t.settle(()=>defense));
  t.next();
  assert.equal(t.decision(1).source,"ai");
  t.setView("admin");
  t.setView("play",1);
  assert.equal(t.decision(1),null);
  t.submit(defense);
  assert.equal(t.settle(()=>defense).decisions[0].source,"ai");
  const saved=F.readMatch(F.stringify(t.match()));
  assert.equal(saved.usedAdmin,true);
  assert.deepEqual(saved.setup,pos);
});

test("T3 管理员锁定行动不可覆盖，非法修改不写入对局，全员托管保留锁定",()=>{
  const t=new Session(official[3]);
  assert.throws(()=>t.submit(null),/锁定/);
  assert.throws(()=>t.submit(defense),/锁定/);
  const bad=t.position();
  bad.players[0].zan=1;
  assert.throws(()=>t.apply(bad),/预设/);
  bad.controls[0].preset=null;
  assert.throws(()=>t.apply(bad),/锁定/);
  assert.equal(t.current.zan,10);
  t.delegateAll();
  t.settle(()=>assert.fail("全部锁定"));
  assert.deepEqual(t.state.players.map(p=>p.hp),[21,21,0]);
  assert.equal(t.state.phase,"gameover");
  assert.throws(()=>t.next());
});

test("T3 AI 仅在全部就绪后从独立公开副本选择，非法结果不扣费",()=>{
  const pos=F.position(E.createGame({players:[{zan:1},{},{}]}),{view:"admin"});
  pos.controls[2].ai={temperature:2};
  const t=new Session(pos);
  t.submit(null);
  assert.throws(()=>t.settle(()=>assert.fail("尚未就绪")),/未决定/);
  t.setView("admin",1);
  t.submit(defense);
  t.submit({type:"zan"});
  t.setView("admin",2);
  t.submit(null);
  assert.throws(()=>t.settle(()=>({type:"nuke"})));
  assert.equal(t.state.history.length,0);
  const seen=[];
  const snap=t.settle((state,id,temp)=>{
    seen.push([id,temp]);
    assert.equal(state.controls,undefined);
    assert.equal(state.players[0].zan,1);
    state.players[0].zan=10;
    return defense;
  });
  assert.deepEqual(seen,[["p1",undefined],["p3",2]]);
  assert.equal(t.state.players[0].zan,1);
  assert.deepEqual(snap.decisions.map(d=>d.source),["ai","manual","ai"]);
  t.next();
  assert.equal(t.ready,false);
  assert.ok(t.controls.every(c=>c.preset===null && c.default==="manual"));
});

test("T3 复活及多次编辑只保存净差，临时背包和双目标记录可提取",()=>{
  const t=new Session(F.position(E.createGame({players:[{zan:2},{},{},{}]}),{view:"admin"}));
  let d=t.position();
  Object.assign(d.players[3],{alive:false,hp:0,deathRound:1,deathTier:0});
  t.apply(d);
  t.delegateAll();
  assert.equal(t.settle(()=>defense).decisions[3],null);
  t.next();
  d=t.position();
  Object.assign(d.players[3],{alive:true,hp:2,deathRound:null,deathTier:null,temporarySkill:"reflect"});
  t.apply(d);
  d.players[3].hp=4;t.apply(d);
  t.delegateAll();
  t.submit({type:"qiang",targets:["p2","p3"]});
  t.setView("admin",3);
  t.submit({type:"useTemporary"});
  const snap=t.settle(()=>defense);
  assert.deepEqual(snap.changes.find(c=>c.field==="hp"),{playerId:"p4",field:"hp",before:0,after:4});
  assert.deepEqual(snap.decisions[0].action.targets,["p2","p3"]);
  assert.equal(snap.decisions[3].action.type,"useTemporary");
  assert.equal(F.positionAt(F.stringify(t.match()),2).players[3].hp,4);
});


test("T4 固定种子按回合、座位隔离，自动种子可导出和重试",()=>{
  const run=(seed,manual=false)=>{
    const t=new Session(F.position(E.createGame({players:[{},{},{}]}),{view:"admin",seed}));
    const rolls=[];
    for(let i=0;i<2;i++){
      t.delegateAll();
      if(manual) t.submit(defense);
      t.settle((state,id,temp,rng)=>{
        if(id==="p2") rolls.push([rng(),rng()]);
        else for(let j=0;j<9;j++) rng();
        return defense;
      });
      t.next();
    }
    return {rolls,t};
  };
  const {rolls,t}=run(0);
  assert.deepEqual(rolls,run("0",true).rolls);
  assert.notDeepEqual(rolls[0],rolls[1]);
  assert.notDeepEqual(rolls,run("其他种子").rolls);
  assert.equal(t.position().seed,0);
  const generated=run(null);
  const seed=generated.t.position().seed;
  assert.ok(seed);
  assert.deepEqual(generated.rolls,run(seed).rolls);
  assert.equal(generated.t.fork(null).seed,seed);
});

test("T4 非首回合开局可回退，保留修改和已激活破绽，不泄露实际行动",()=>{
  const state=E.createGame({players:[{},{},{}]});
  state.round=8;
  const t=new Session(F.position(state,{view:"admin",seed:"原始"}));
  t.delegateAll();t.submit({type:"zan10"});t.settle(()=>defense);t.next();
  const d=t.position();
  d.players[1].hp=4;
  d.controls[1].preset={source:"manual",locked:true,action:defense};
  d.controls[2].ai={temperature:2.5};
  t.apply(d);
  t.delegateAll();
  t.settle(()=>({type:"noop"}));
  const fork=t.fork(9,"新种子");
  assert.equal(fork.state.phase,"choosing");
  assert.deepEqual(fork.state.players,t.snapshots[1].before);
  assert.deepEqual(fork.state.activatedFlaws,t.snapshots[1].activatedFlaws);
  assert.ok(fork.state.activatedFlaws.length);
  assert.equal(fork.state.history.length,1);
  assert.equal(fork.decision(2),null);
  assert.equal(fork.controls[2].ai.temperature,2.5);
  assert.equal(fork.decision(1).locked,true);
  assert.deepEqual(fork.match().currentChanges,t.snapshots[1].changes);
  fork.delegateAll();fork.settle(()=>({type:"noop"}));
  const data=F.readMatch(F.stringify(fork.match()));
  assert.deepEqual(data.roundSeeds,["原始","新种子"]);
  assert.equal(fork.fork(8).seed,"原始");
  assert.equal(fork.fork(9).seed,"新种子");
  assert.equal(fork.fork(null).state.round,8);
  assert.equal(fork.fork(null).state.players[1].hp,6);
  fork.state.history[0].log.length=0;
  assert.ok(t.state.history[0].log.length);
  assert.throws(()=>t.fork(7));
});

test("T4 从终局重试保留题目预设，实际确认的覆盖只留在旧分支",()=>{
  const d=structuredClone(official[3]);
  d.controls[0].preset.locked=false;
  const t=new Session(d);
  t.submit(defense);
  t.settle(()=>defense);
  assert.equal(t.state.phase,"gameover");
  const retry=t.fork(1);
  assert.equal(retry.decision(0).action.type,"nuke");
  assert.notEqual(retry.state.phase,"gameover");
  assert.equal(retry.state.winner,null);
  assert.deepEqual(retry.state.ranking,[]);
  assert.equal(t.snapshots[0].decisions[0].action.type,"defense");
});


test("T4 被覆盖的未锁预设若因修改失效，回退也不恢复非法行动",()=>{
  const d=structuredClone(official[3]);
  d.controls[0].preset.locked=false;
  const t=new Session(d);
  t.submit(defense);
  const changed=t.position();
  changed.players[0].zan=0;
  t.apply(changed);
  t.settle(()=>defense);
  const retry=t.fork(1);
  assert.equal(retry.current.zan,0);
  assert.equal(retry.position().controls[0].preset,null);
  assert.ok(retry.controls[1].preset.locked);
});

test("T6 导入后只继承历史前缀和对应种子，恢复回合起点与管理员净修改",()=>{
  const s=E.createGame({players:[{},{},{}]});
  s.round=7;
  const t=new Session(F.position(s,{seed:"a",view:"admin"}));
  t.delegateAll();
  t.settle(()=>defense);
  t.next();
  const d=t.position();
  d.players[0].hp=4;
  d.players[1].temporarySkill="reflect";
  d.players[2].flaw=1;
  d.activatedFlaws=[{playerId:"p3",before:0,amount:1,after:1}];
  t.apply(d);
  t.seed="b";
  t.delegateAll();
  t.settle(()=>({type:"noop"}));
  t.next();
  const archive=t.match(),original=structuredClone(archive);
  const b=Session.takeover(archive,8,{seat:1,view:"admin"});
  assert.equal(b.seed,"b");
  assert.equal(b.seat,1);
  assert.deepEqual(b.state.history,archive.history.slice(0,1));
  assert.deepEqual(b.state.players,d.players);
  assert.deepEqual(b.state.activatedFlaws,d.activatedFlaws);
  assert.equal(b.ready,false);
  assert.equal(b.fork(7).seed,"a");
  assert.deepEqual(b.match().currentChanges,archive.snapshots[1].changes);
  b.delegateAll();
  b.submit({type:"useTemporary"});
  b.settle(state=>{assert.equal(state.history.length,1);return {type:"noop"};});
  assert.deepEqual(F.readMatch(b.match()).snapshots[1].changes,archive.snapshots[1].changes);
  assert.deepEqual(archive,original);
  assert.equal(Session.takeover(archive,9).state.history.length,2);
  assert.throws(()=>Session.takeover({...archive,rulesVersion:"old"},8),/无法直接接管/);
  assert.throws(()=>Session.takeover(archive,10));
});

test("T6 官方题仅在首回合恢复原始锁定，自定义同名和实战选择均不继承",()=>{
  const list=require("../js/data/positions.json");
  const t=new Session(list[0]);
  t.submit(defense);
  t.settle();
  t.next();
  const d=t.match();
  const branch=Session.takeover(d,1,{seat:1,view:"admin"},list);
  assert.equal(branch.controls[0].preset,null);
  assert.deepEqual(branch.controls[1].preset,list[0].controls[1].preset);
  assert.throws(()=>branch.submit(defense),/锁定/);
  const later=Session.takeover(d,2,{},list);
  assert.ok(later.controls.every(c=>!c.preset));
  assert.equal(later.fork(1).controls[1].preset.locked,true);
  d.setup.players[0].name="自定义";
  const custom=Session.takeover(d,1,{},list);
  assert.equal(custom.controls[1].preset,null);
  assert.equal(custom.fork(null).controls[1].preset,null);
  assert.equal(d.setup.controls[1].preset.locked,true);
});

test("T7 挑战席无需亲自淘汰对手，终局资源与提前存活按实际结算验证",()=>{
  const state=E.createGame({players:[{zan:1},{},{zan:1}],maxRounds:1});
  const goal={seat:0,rank:"first",opponent:1,deadline:1,hp:6,zan:2,survive:1};
  const start=F.position(state,{challenge:{goal}});
  const t=new Session(start);
  t.submit({type:"zan"});
  t.settle((s,id)=>id==="p3"?{type:"qiang",target:"p2"}:{type:"zan"});
  assert.ok(t.report().passed);
  assert.match(t.report().title,/^挑战/);
  assert.equal(t.state.winner,"p1");
  assert.ok(F.readMatch(t.match()).setup.challenge.goal);
  const branch=Session.takeover(t.match(),1);
  assert.match(branch.report().title,/练习/);
  assert.match(branch.fork(null).report().title,/练习/);
  assert.throws(()=>F.readPosition({...start,challenge:{goal:{...goal,opponent:0}}}),/另一席/);
  const early=new Session(F.position(E.createGame({players:[{zan:1},{}]}),{
    challenge:{goal:{seat:0,rank:"win",survive:10,hp:6}}}));
  early.submit({type:"qiang",target:"p2"});
  early.settle(()=>({type:"zan"}));
  assert.equal(early.report().passed,true);
});

test("T7 平局与独胜分开，管理员、非指定席标为练习，名次不变",()=>{
  for(const rank of ["win","first"]) {
    const d=F.position(E.createGame({maxRounds:1}),{challenge:{goal:{seat:0,rank}}});
    const t=new Session(d);
    t.setView("admin");t.setView("play");
    t.submit(defense);
    t.settle(()=>defense);
    assert.equal(t.report().passed,rank==="first");
    assert.equal(t.state.winner,null);
    assert.equal(t.match().setup.challenge.practice,true);
    assert.equal(new Session({...d,seat:1}).practice,true);
    assert.equal(new Session({...d,challenge:null}).report(),null);
  }
});

test("T7 试算温度不消耗抽样，命中和回退均按真实策略解释",()=>{
  const ai=require("../js/ai.js"),table=ai.strategies.table;
  const s=E.createGame(),key=table.keyOf(s,"p1").split(",").map(Number);
  const avg=E.getLegalActions(s,"p1").map((o,i)=>i===0?0.8:i===1?0.2:0);
  ai.setLevel("table");
  table.loadEntries([{key,avg}]);
  const result=ai.inspect(s,"p1",2);
  assert.equal(result.strategy,"table");
  assert.equal(result.rows[0].base,0.8);
  assert.ok(Math.abs(result.rows[0].prob-2/3)<1e-8);
  assert.equal(ai.choose(s,"p1",()=>0.72).type,result.rows[0].opt.type);
  table.setTemperature(2);
  assert.equal(ai.choose(s,"p1",()=>0.72).type,result.rows[1].opt.type);
  table.setTemperature(1);
  s.players[0].silenceThreshold=10;
  const fallback=ai.inspect(s,"p1",1);
  assert.match(fallback.reason,/沉默阈值/);
  assert.equal(fallback.strategy,"search");
  assert.ok(Math.abs(fallback.rows.reduce((a,r)=>a+r.prob,0)-1)<1e-8);
  for(const [n,strategy] of [[3,"multiplayer"],[5,"multiplayer"]]) {
    const multi=E.createGame({players:Array.from({length:n},()=>({}))});
    const info=ai.inspect(multi,"p1",1);
    assert.equal(info.strategy,strategy);
    assert.ok(info.rows.length>0);
    assert.ok(Math.abs(info.rows.reduce((sum,row)=>sum+row.prob,0)-1)<1e-8);
    if(n===3) {
      multi.round=21;
      assert.equal(ai.inspect(multi,"p1",1).strategy,"multiplayer");
    }
  }
  ai.setLevel("hard");
});

test("旧局面导入时丢弃人格字段，保留原文件",()=>{
  const positions=require("../js/data/positions.json");
  for (const input of positions) {
    const data=structuredClone(input);
    for(const p of data.players) Object.assign(p,{personality:"default",personalityName:"旧"});
    const state=F.toState(JSON.stringify(data));
    assert.deepEqual(state.players,input.players);
    assert.equal(data.players[0].personality,"default");
  }
});

test("A3 测试模式导出与接管按回合保留逐席策略，不复用当时的行动",()=>{
  const g=E.createGame({players:[{},{isAI:true},{isAI:true}]});
  const ppo={version:1,multi:"ppo96",duel:"same",temperature:1};
  const joint={version:1,multi:"joint",duel:"table",temperature:2.4};
  const pos=F.position(g,{view:"admin",seed:"a3"});
  pos.controls[1].ai=ppo;
  const s=new Session(pos);
  s.delegateAll();
  s.settle(()=>defense);
  s.next();
  s.controls[1].ai=joint;
  const data=JSON.parse(F.stringify(s.match()));
  const take=round=>Session.takeover(data,round,{view:"admin",seat:0});
  assert.deepEqual(take(1).controls[1].ai,ppo);
  assert.deepEqual(take(2).controls[1].ai,joint);
  assert.equal(take(2).controls[1].preset,null);
  assert.deepEqual(take(2).fork(1).controls[1].ai,ppo);
  data.roundAI[1]=[];
  assert.throws(()=>take(2),/策略数量/);
});
