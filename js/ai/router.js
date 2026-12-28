/* 逐席路由。仅传入选招前引擎状态，不接收房间、提交队列或其他席的待选动作。 */
(function(root,factory) {
  if(typeof module==="object" && module.exports) {
    module.exports=factory(require("../engine.js"),require("./actions.js"),require("./seat-random.js"),{
      table:require("./table.js"),multiplayer:require("./multiplayer.js"),
      search:require("./search.js"),heuristic:require("./heuristic.js"),
      joint:require("./joint-search.js"),ppo96:require("./ppo.js"),"dp-lp":require("./dp-lp.js"),dSeries:require("./d-series.js")
    });
  } else {
    const ns=root.BoBoZanAI;
    ns.router=factory(root.BoBoZan,ns.actions,ns.seatRandom,{...ns.strategies,joint:ns.joint,ppo96:ns.ppo96,"dp-lp":ns.dpLP,dSeries:ns.dSeries});
  }
})(globalThis,function(E,Actions,Random,strategies) {
  "use strict";
  const dIds=["d3","d5","d8"];
  const isD=id=>dIds.includes(id);
  const phases={
    multi:["hard","joint","ppo96",...dIds],
    duel:["same","hard","joint","ppo96","table","dp-lp","cfr","dp-table"]
  };
  const fields=["version","multi","duel","temperature"];

  const supportsPpo=g=>g.ruleset==="standard"&&g.players.length===3&&g.maxRounds===25&&g.maxZan===25;

  function normalize(input,defaultTemperature=1) {
    const raw=input??{};
    if(typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).some(k=>!fields.includes(k)))
      throw new TypeError("电脑策略配置无效");
    if(Object.hasOwn(raw,"version")&&raw.version!==1) throw new Error("未知电脑策略配置版本");
    // 旧存档可能只有查表温度。旧草案 default + same 一并还原为明确的两项。
    const legacy=!Object.hasOwn(raw,"multi")||raw.multi==="default";
    // Retired dt2 settings keep the explicit duel override and temperature.
    const multi=legacy?"hard":raw.multi==="dt2"?"d3":raw.multi;
    let duel=Object.hasOwn(raw,"duel")?raw.duel:"same";
    if(legacy&&duel==="same") duel="table";
    if(!phases.multi.includes(multi)||!phases.duel.includes(duel)) throw new Error("未知或不适用于该阶段的策略");
    const temperature=raw.temperature??defaultTemperature;
    if(!Number.isFinite(temperature)||temperature<1||temperature>3) throw new RangeError("查表温度须为 1～3");
    return {version:1,multi,duel,temperature};
  }

  // 资格取决于原始人数。这里可检查尚未发布的配置，不代表对应推理器已安装。
  function resolve(state,input,defaultTemperature) {
    const config=normalize(input,defaultTemperature);
    const n=state.players.length,alive=state.players.filter(p=>p.alive).length;
    if(n<2||n>8||!["standard","melee"].includes(state.ruleset)) throw new Error("对局人数或模式无效");
    const ids=[config.multi,config.duel];
    if(ids.includes("ppo96")&&!supportsPpo(state))
      throw new Error("PPO 96 仅支持标准原始三人局，25 回合、25 攒");
    if(isD(config.multi)&&n<3) throw new Error("D 系列限原始 3～8 人局");
    if((isD(config.multi)||config.duel==="dp-lp")&&
        (E.zanLimit(state)!==E.maxZan(state.ruleset)||!Number.isInteger(state.maxRounds)||state.maxRounds<1||state.maxRounds>25))
      throw new Error("D 或 DP-LP 需要默认攒上限且最多 25 回合");
    const phase=alive===2?"duel":"multi";
    const follow=isD(config.multi)?"dp-lp":config.multi;
    const selected=alive<2?null:phase==="multi"?config.multi:config.duel==="same"?follow:config.duel;
    const policy=isTable(selected)?"table":selected;
    return {config,phase:policy?phase:null,policy};
  }

  const isTable=id=>["table","cfr","dp-table"].includes(id);
  function options(state,phase) {
    if(!Object.hasOwn(phases,phase)) throw new Error("未知决策阶段");
    if(phase==="multi"&&state.players.length===2) return [];
    return phases[phase].filter(id=>(id!=="same"||state.players.length>2)&&(id!=="ppo96"||supportsPpo(state)));
  }

  function hard(state,id,rng,gameSeed,detail) {
    const multi=state.players.filter(p=>p.alive).length>=3;
    const agent=multi?strategies.multiplayer:state.round>20?strategies.heuristic:strategies.search;
    const action=agent.choose(state,id,rng,gameSeed);
    let rows=[];
    if(detail) {
      if(agent===strategies.heuristic) {
        const scores=agent.scoreOptions(state,id);
        const total=scores.reduce((sum,x)=>sum+x.w,0);
        rows=scores.map(({opt,w})=>({opt,prob:w/total}));
      } else rows=agent.distribution(state,id,gameSeed);
    }
    return {action,strategy:agent.name,rows};
  }

  function fromTable(state,id,temperature,rng,table,report) {
    const d=table.distribution(state,id,temperature,report);
    if(!d) return null;
    const rows=d.options.map((opt,i)=>({opt,prob:d.probs[i]/d.total,base:d.raw[i]}));
    let roll=rng()*d.total;
    let index=d.probs.findIndex(p=>(roll-=p)<0);
    if(index<0) index=d.probs.findLastIndex(p=>p>0);
    const opt=d.options[index],action={type:opt.type};
    if(opt.needsTarget) action.target=state.players.find(p=>p.alive&&p.id!==id).id;
    return {action,strategy:"table",rows};
  }

  function snapshot(state) {
    const {version,ruleset,mode,round,phase,players,history,lastRound,winner,ranking,maxRounds,maxZan,activatedFlaws}=state;
    return E.cloneState({version,ruleset,mode,round,phase,players,history,lastRound,winner,ranking,maxRounds,maxZan,activatedFlaws});
  }

  function routesFor(g,seats,temperature) {
    if(!Array.isArray(seats)||seats.length!==g.players.length) throw new Error("请提供完整座位配置");
    return Array.from(seats,(config,i)=>{
      if(!Object.hasOwn(seats,i)) throw new Error("缺少座位配置");
      if(config===null) return null;
      return resolve(g,config,temperature);
    });
  }

  function checkBackend(policy) {
    if(isD(policy)&&!strategies.dSeries) throw new Error("D 系列需要通过本地服务启动 AI 工作线程");
    if((isD(policy)||policy==="dp-lp")&&!strategies["dp-lp"]) throw new Error("DP-LP 需要通过本地服务启动 AI 工作线程");
  }

  // 开局检查整个配置，包含尚未进入的双人阶段。
  async function prepare(state,seats) {
    const routes=routesFor(state,seats);
    for(const r of routes) if(r){
      checkBackend(r.config.multi);
      checkBackend(r.config.duel);
    }
    const needed=routes.some(r=>r&&(r.config.multi==="ppo96"||r.config.duel==="ppo96"));
    const result=needed?[await strategies.ppo96.prepare()]:[];
    if(routes.some(r=>r?.config.duel==="dp-lp"||isD(r?.config.multi)))result.push(await strategies["dp-lp"].prepare(state));
    return result;
  }

  async function samplePlan(policy,g,id,items,gameSeed,rng,detail) {
    return sample(policy,items,await strategies[policy].plan(g,id,items,gameSeed),rng,detail);
  }

  function sample(policy,items,{probs,info,source},rng,detail) {
    if(probs.length!==items.length||!probs.every(p=>Number.isFinite(p)&&p>=0)||
      Math.abs(probs.reduce((sum,p)=>sum+p,0)-1)>1e-6) throw new Error(policy+" 返回非法动作概率");
    let roll=rng();
    let k=probs.findIndex(p=>(roll-=p)<0);
    if(k<0) k=probs.findLastIndex(p=>p>0);
    const rows=detail?items.map((item,j)=>({...item,prob:probs[j]})):[];
    return {action:items[k].action,strategy:policy,rows,info,source};
  }

  // undefined 表示旧电脑配置；批量调用中 null 表示该席由真人控制。
  async function decideRound(state,seats,match,{table=strategies.table,tableFor,temperature=1,detail=false}={}) {
    if(!match) throw new Error("请提供本局随机上下文");
    const g=snapshot(state),{protocol,gameSeed}=match;
    const routes=routesFor(g,seats,temperature);
    // 命中双人表的座位由页面直接决策，此时不依赖工作线程中的多人策略。
    routes.forEach((r,i)=>{
      if(r?.policy&&g.players[i].alive&&g.phase==="choosing") checkBackend(r.policy);
    });
    // Submit all active D seats together. The budget applies to this whole batch.
    const ids=routes.map((r,i)=>isD(r?.policy)&&g.players[i].alive&&g.phase==="choosing"?Number(r.policy[1]):null);
    const plans=ids.some(Boolean)?await strategies.dSeries.planRound(g,ids,gameSeed):null;
    return Promise.all(routes.map(async (route,i)=>{
      const p=g.players[i];
      if(!route?.policy||!p.alive||g.phase!=="choosing") return null;
      const rng=await Random.drawFor({protocol,gameSeed},g.round,i,p.id);
      const view=E.cloneState(g),report={};
      const items=plans?.[i]?.items??Actions.legal(g,p);
      let result;
      if(isD(route.policy)){
        const row=plans[i];
        result=sample(row.info.route==="joint"?"joint":route.policy,items,row,rng,detail);
        if(row.reason)report.reason=row.reason;
      } else if(route.policy==="joint"||route.policy==="ppo96"||route.policy==="dp-lp") {
        result=await samplePlan(route.policy,view,p.id,items,gameSeed,rng,detail);
      } else {
        if(route.policy==="table") result=fromTable(view,p.id,route.config.temperature,rng,tableFor?tableFor(route.config):table,report);
        if(!result) result=hard(view,p.id,rng,gameSeed,detail);
      }
      const key=Actions.key(result.action);
      if(!items.some(x=>x.key===key)) throw new Error("策略输出非法动作或目标");
      return {...route,...report,...result,key,seat:i,id:p.id,round:g.round};
    }));
  }

  function decide(state,id,config,match,opts) {
    const i=state.players.findIndex(p=>p.id===id);
    if(i<0) throw new Error("找不到决策座位");
    return decideRound(state,state.players.map((_,j)=>j===i?config:null),match,opts).then(rows=>rows[i]);
  }
  return {isD,isTable,normalize,resolve,options,prepare,match:Random.match,legal:Actions.legal,decide,decideRound};
});
