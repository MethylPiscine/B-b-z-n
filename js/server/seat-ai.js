"use strict";
const {Worker,isMainThread,parentPort}=require("node:worker_threads");
const AI=require("../ai");
const {policy}=require("./ai-workers");
const R=AI.router;
const Plan=require("../ai/seat-plan"),Runtime=require("../ai/auto-runtime");

if(!isMainThread && require.main===module) {
  // Only verified data crosses the worker boundary. Never accept packs from a room message.
  const receive=require("../ai/dp-lp").enableSharing(pack=>parentPort.postMessage({published:pack}));
  const table={distribution:()=>null};
  parentPort.on("message",async({state,seats,match,shared})=>{
    try {
      if(shared)receive(shared);
      const rows=match?await R.decideRound(state,seats,match,{table}):await R.prepare(state,seats);
      parentPort.postMessage({rows});
    } catch(e) {parentPort.postMessage({error:e.message});}
  });
}

// Two shared-value workers, one light worker, optional dedicated duel search.
const pool=[],queue=[],packs=new Map();
const busy=lane=>pool.filter(slot=>slot.lane===lane&&slot.busy).length;
function laneFor(job){
  if(job.dp)return busy("dp")<2?"dp":null;
  if(job.search&&policy().limit===4)return busy("search")?null:"search";
  if(!busy("light"))return "light";
  // Borrow only when both DP slots are idle, leaving one free for the next DP job.
  return !busy("dp")?"dp":null;
}
function prune(){
  for(let i=queue.length-1;i>=0;i--){
    const job=queue[i];
    if(!job.cancelled()&&job.deadline>Date.now())continue;
    queue.splice(i,1);
    clearTimeout(job.timer);
    job.reject(Error("回合已结束或排队超时"));
  }
}
function nextJob(){
  // One cold loader per mode. Later tasks can run on either worker.
  const ready=j=>laneFor(j)&&(!j.dp||packs.has(j.dp)||!pool.some(s=>s.busy?.dp===j.dp));
  const head=queue.findIndex(ready);
  if(head<0||!queue[head].heavy||queue[head].passes>=4)return head;
  const short=queue.findIndex(j=>j.dp&&!j.heavy&&ready(j));
  if(short<0)return head;
  queue[head].passes++;
  return short;
}
function dispatch(){
  prune();
  while(queue.length) {
    const index=nextJob();
    if(index<0)return;
    const mode=queue[index].dp;
    const lane=laneFor(queue[index]);
    const eligible=s=>!s.busy&&s.lane===lane;
    let slot=pool.find(s=>eligible(s)&&s.loaded.has(mode))||pool.find(eligible);
    if(!slot) {
      let w;
      try {w=new Worker(__filename);}
      catch(error) {
        const [job]=queue.splice(index,1);
        clearTimeout(job.timer);job.reject(error);
        continue;
      }
      slot={w,lane,loaded:new Set()};
      pool.push(slot);
      const current=slot;
      function failed(){
        const i=pool.indexOf(current);
        if(i<0) return;
        pool.splice(i,1);
        if(current.busy) {
          clearTimeout(current.timer);
          current.busy.reject(Error("计算线程退出"));
        }
        dispatch();
      }
      w.on("exit",failed);
      w.on("error",failed);
      w.on("message",({rows,error,published})=>{
        if(!pool.includes(current)) return;
        if(published){
          packs.set(published.mode,published);
          current.loaded.add(published.mode);
          dispatch();
          return;
        }
        clearTimeout(current.timer);
        const task=current.busy;
        current.busy=null;
        w.unref();
        if(error) task.reject(Error(error));
        else task.resolve(rows);
        dispatch();
      });
    }
    const [job]=queue.splice(index,1);
    clearTimeout(job.timer);
    if(job.cancelled()) {job.reject(Error("回合已结束"));continue;}
    slot.busy=job;
    slot.w.ref();
    slot.timer=setTimeout(()=>slot.w.terminate(),Math.max(1,job.deadline-Date.now()));
    try {
      const shared=mode&&!slot.loaded.has(mode)?packs.get(mode):undefined;
      slot.w.postMessage({...job.input,shared});
      if(shared)slot.loaded.add(mode);
    }
    catch {slot.w.terminate();}
  }
}
function run(input,cancelled){
  return new Promise((resolve,reject)=>{
    prune();
    const live=input.state.players.filter(p=>p.alive).length;
    let search=false;
    const needed=input.seats.some(c=>{
      if(!c)return false;
      const r=R.resolve(input.state,c);
      // Mirrors router.hard. Unresolved table seats reaching the worker fall back
      // to Hard. Mixed DP/search requests must stay on a value-table worker.
      if(input.match&&live===2&&input.state.round<=20&&(r.policy==="hard"||r.policy==="table"))search=true;
      return input.match?R.isD(r.policy)||r.policy==="dp-lp":R.isD(r.config.multi)||r.config.duel==="dp-lp";
    });
    const dp=needed?input.state.ruleset:null;
    if(queue.filter(j=>!!j.dp===!!dp).length>=32) return reject(Error("计算队列繁忙"));
    const heavy=!!(dp&&input.match&&live>=4);
    const job={input,cancelled,resolve,reject,dp,search,heavy,passes:0,deadline:Date.now()+60000};
    job.timer=setTimeout(()=>{
      const i=queue.indexOf(job);
      if(i<0) return;
      queue.splice(i,1);
      reject(Error("计算排队超时"));
    },60000);
    queue.push(job);
    dispatch();
  });
}
function validate(state,input) {
  if(!input||input.version!==1||typeof input.multi!=="string"||typeof input.duel!=="string"||
    input.multi==="default"||
    !Number.isFinite(input.temperature)) throw Error("无效的电脑策略或温度");
  return Plan.validate(state,input);
}
async function decide(state,seats,seed,cancelled){
  const match=await R.match(seed);
  const tableFor=await Runtime.prepareTables(state,seats,{active:true,legacy:AI.strategies.table});
  const local=seats.map(()=>null),reports=[];
  const remote=seats.map((c,i)=>{
    if(!c||!state.players[i].alive) return null;
    if(R.resolve(state,c).policy==="table"){
      const report={};
      const table=tableFor(c);
      if(table.isReady(state.ruleset)&&table.distribution(state,state.players[i].id,c.temperature,report)) {
        local[i]=c;
        return null;
      }
      reports[i]=report.reason?report:{reason:"服务器策略表未就绪"};
    }
    return c;
  });
  const [a,b]=await Promise.all([
    local.some(Boolean)?R.decideRound(state,local,match,{tableFor}):local,
    remote.some(Boolean)?run({state,seats:remote,match},cancelled):remote
  ]);
  return a.map((r,i)=>r||(b[i]?{...b[i],...reports[i]}:null));
}
function fallback(state,seats) {
  return seats.map((c,i)=>{
    const p=state.players[i];
    if(!c||!p.alive) return null;
    const action=AI.strategies.heuristic.best(state,p.id);
    return {...R.resolve(state,c),seat:i,action,strategy:"heuristic",reason:"计算失败，改用启发式"};
  });
}
function prepare(state,seats,cancelled){
  return run({state,seats},cancelled);
}
const automatic=Runtime.create(prepare,
  (state,seats,match,cancelled)=>run({state,seats,match},cancelled));
async function lock(g,preferences,cancelled){
  const seats=await Plan.lock(g,preferences,automatic.selectAuto,cancelled);
  await Runtime.prepareTables(g,seats,{legacy:AI.strategies.table});
  if(seats.some(c=>c&&(R.isD(c.multi)||c.duel==="dp-lp"||[c.multi,c.duel].includes("ppo96"))))
    await prepare(g,seats,cancelled);
  return seats;
}
module.exports={validate,prepare,decide,fallback,lock,selectAuto:automatic.selectAuto,
  decideAuto:async(g,temperatures,seed,cancelled)=>automatic.decideAuto(g,temperatures,await R.match(seed),cancelled)};
