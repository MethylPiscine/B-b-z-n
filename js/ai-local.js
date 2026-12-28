/* 正式对局的手动和自动查表都在同一 Worker 内，按模式和算法共用缓存。 */
(function(){
  "use strict";
  const AI=window.BoBoZanAI,R=AI.router;
  const names={auto:"自动选择",cfr:"CFR","dp-table":"DP-LP 查表",hard:"Hard",joint:"联合搜索",ppo96:"PPO 96",same:"与多人一致",table:"双人查表","dp-lp":"DP-LP",d3:"D3",d5:"D5",d8:"D8"};
  let worker,serial=0;
  const jobs=new Map();
  function stop(message="已取消决策") {
    worker?.terminate();
    worker=null;
    for(const job of jobs.values()) job.reject(Error(message));
    jobs.clear();
  }
  function request(state,seats,match,detail,auto) {
    async function inline(){
      if(!auto)return match?R.decideRound(state,seats,match,{detail}):R.prepare(state,seats);
      const selection=await AI.auto.select(state,null,{phase:auto.phase});
      if(!match)return selection;
      const configs=seats.map(t=>t===null?null:AI.auto.configFor(selection.id,selection.phase,t));
      return {selection,rows:await R.decideRound(state,configs,match)};
    }
    if(window.location.protocol==="file:"){
      if(auto)return inline();
      if(seats.some(c=>c&&(R.isD(R.normalize(c).multi)||c.duel==="dp-lp")))
        throw Error("D 系列和 DP-LP 需要读取价值表，请通过服务器网址打开游戏。");
      if(seats.some(c=>c&&(c.multi==="ppo96"||c.duel==="ppo96")))
        throw Error("PPO 96 需要读取模型，请通过服务器网址打开游戏。");
      return inline();
    }
    if(!window.Worker) return inline();
    if(!worker) {
      try {worker=new Worker("ai-worker.js?v=b64");}
      catch(error) {
        if(error.name==="SecurityError") return inline();
        throw error;
      }
      worker.onerror=()=>stop("无法启动 AI 线程，请通过本地游戏服务打开");
      worker.onmessage=({data:{id,rows,error}})=>{
        const job=jobs.get(id);
        if(!job) return;
        jobs.delete(id);
        if(error) job.reject(Error(error));
        else job.resolve(rows);
      };
    }
    return new Promise((resolve,reject)=>{
      const id=++serial;
      const timer=setTimeout(()=>stop("AI 响应超时，请重试"),60000);
      jobs.set(id,{resolve:r=>{clearTimeout(timer);resolve(r);},reject:e=>{clearTimeout(timer);reject(e);}});
      try {worker.postMessage({id,state,seats,match,detail,auto});}
      catch(e){stop(e.message);}
    });
  }
  function validate(g,config) {
    const c=R.resolve(g,config).config;
    if((c.duel!=="same"&&c.duel!=="dp-lp"&&!R.options(g,"duel").includes(c.duel))||
       !R.isD(c.multi)&&!["hard","joint","ppo96"].includes(c.multi))
      throw Error("策略未接入，请重新选择");
    return c;
  }
  async function decide(g,seats,seed,detail=false,protocol) {
    const match=await R.match(seed,0,protocol);
    if(window.Worker&&window.location.protocol!=="file:")return request(g,seats,match,detail);
    const local=seats.map(()=>null),reports=[];
    const remote=seats.map((c,i)=>{
      if(!c||!g.players[i].alive) return null;
      if(R.resolve(g,c).policy==="table") {
        const report={};
        if(AI.strategies.table.distribution(g,g.players[i].id,c.temperature,report)){
          local[i]=c;
          return null;
        }
        reports[i]=report;
      }
      return c;
    });
    const [a,b]=await Promise.all([
      local.some(Boolean)?R.decideRound(g,local,match,{detail}):local,
      remote.some(Boolean)?request(g,remote,match,detail):remote
    ]);
    return a.map((row,i)=>row|| (b[i]?{...b[i],...reports[i]}:null));
  }
  const trace=rows=>rows.map(r=>r&&({
    seat:r.seat,config:r.config,phase:r.phase,policy:r.policy,strategy:r.strategy,
    source:r.source,reason:r.reason,key:r.key
  }));
  window.BoBoZanLocal={names,validate,decide,trace,stop,
    selectAuto:(g,phase)=>request(g,[],null,false,{phase}),
    decideAuto:async(g,temperatures,seed,protocol)=>request(g,temperatures,await R.match(seed,0,protocol),false,{}),
    prepare:(g,seats)=>request(g,seats)};
})();
