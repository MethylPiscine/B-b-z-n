/* 自动推荐只读启动清单，不改写旧版座位配置。 */
(function(root,factory){
  if(typeof module==="object"&&module.exports)
    module.exports=factory(require("../engine"),require("./model-registry"),require("./router"));
  else {
    const A=root.BoBoZanAI;
    A.auto=factory(root.BoBoZan,A.models,A.router);
  }
})(globalThis,function(E,M,R){
  "use strict";
  // 同号时按固定次序选择，独立于文件系统、语言和目录扫描顺序。
  const order=["dp-lp","dp-table","cfr","ppo96","d3","d8","d5","joint","hard"];
  function phaseOf(g){
    const alive=g.players.filter(p=>p.alive).length;
    if(!M.modes.includes(g.ruleset)||g.players.length<2||g.players.length>8||alive<2)
      throw Error("没有可决策的对局");
    return alive===2?"duel":"multi";
  }
  function configFor(id,phase,temperature=1){
    const policy=M.algorithms[id].type==="table"?"table":id;
    return R.normalize(phase==="multi"?{multi:policy,duel:"same",temperature}:
      {multi:"hard",duel:policy,temperature});
  }
  function eligibility(g,id,phase,players){
    const n=g.players.length;
    if(players&&(n<players[0]||n>players[1]))return "超出原始人数限定";
    const type=M.algorithms[id].type;
    if(phase==="multi"&&(type==="values"||type==="table"))return "仅双人阶段";
    if(phase==="duel"&&R.isD(id))return "仅多人阶段";
    try{R.resolve(g,configFor(id,phase));}catch(e){return e.message;}
    if(type==="table"){
      if(g.maxRounds!==E.MAX_ROUNDS||E.zanLimit(g)!==E.maxZan(g.ruleset))return "双人表需要默认回合及攒上限";
      if(g.players.some(p=>p.alive&&(p.hp>E.MAX_HP||
        (p.silenceThreshold??E.DEFAULT_SILENCE_THRESHOLD)!==E.DEFAULT_SILENCE_THRESHOLD)))
        return "双人表不支持当前生命或沉默阈值";
    }
    return null;
  }
  function dependency(c,mode,id){
    const spec=M.algorithms[id],resource=spec.requires||id;
    if(spec.type==="builtin")return null;
    const asset=c.registry[mode][resource];
    if(!asset)throw Error("缺少 "+M.algorithms[resource].label+" 资源目录或校验失败");
    if(resource==="dp-lp"){
      M.valuePath(c,mode);
      if(asset.file!=="dp-lp-v020-"+mode+".bzv")throw Error("缺少 DP-LP 价值表");
    }else{
      const [,kind,name]=M.defaultPath(c,mode,id);
      if(spec.type==="table"){
        const row=c.tables?.[asset.table];
        if(!row||row.kind!==kind||row.mode!==mode||row.name!==name||!/^[a-f0-9]{64}$/.test(row.sha256))
          throw Error("缺少匹配的双人策略表或摘要");
      }else if(asset.file!=="policy-96.json")throw Error("缺少 PPO 96 快照");
    }
    return resource;
  }
  function rank(g,c,phase=phaseOf(g)){
    const current=phaseOf(g);
    if(phase!=="duel"&&phase!==current)throw Error("当前不能选择多人策略");
    const mode=g.ruleset,registry=c?.version===1?c.registry?.[mode]:null;
    const candidates=[],excluded=[];
    for(const id of order){
      const entry=registry?.[id],row=M.parse(entry?.folder);
      let reason,resource;
      if(!row||row.id!==id)reason="未注册或扫描失败";
      else if(row.priority===null)reason="仅手动选择";
      else reason=eligibility(g,id,phase,row.players);
      if(!reason)try{
        M.folderFor(c,mode,id);
        resource=dependency(c,mode,id);
      }catch(e){reason=e.message;}
      if(reason)excluded.push({id,reason});
      else candidates.push({id,priority:row.priority,resource});
    }
    candidates.sort((a,b)=>b.priority-a.priority);
    if(!candidates.some(x=>x.id==="hard"))
      candidates.push({id:"hard",priority:null,resource:null,emergency:true});
    return {mode,phase,candidates,excluded,warnings:Array.isArray(c?.warnings)?c.warnings.slice():[]};
  }
  // 只对实际需要的候选做完整加载。同一轮失败的共享资源不重复尝试。
  async function select(g,c,{phase,prepare,cancelled=()=>false}={}){
    const plan=rank(g,c,phase),failed=new Map(),attempts=[];
    for(const item of plan.candidates){
      if(cancelled())throw Error("已取消自动选择");
      const {id,resource}=item,config=configFor(id,plan.phase);
      if(resource){
        try{
          if(failed.has(resource))throw failed.get(resource);
          if(!prepare)throw Error("未提供模型加载器");
          if(await prepare(resource,config)===false)throw Error("模型未就绪");
        }catch(e){
          failed.set(resource,e);
          attempts.push({id,resource,reason:String(e?.message||e)});
          continue;
        }
      }
      if(cancelled())throw Error("已取消自动选择");
      return {...plan,...item,config,attempts};
    }
    throw Error("缺少内置保底算法");
  }
  return {rank,select,configFor,phaseOf};
});
