/* 大厅与偏好保存意向，开局后只有已确定的策略进入游戏与存档。 */
(function(root,factory){
  if(typeof module==="object"&&module.exports)module.exports=factory(require("./router"));
  else root.BoBoZanAI.seatPlan=factory(root.BoBoZanAI.router);
})(globalThis,function(R){
  "use strict";
  const automatic=c=>c?.multi==="auto"||c?.duel==="auto";
  function preference(raw,temperature=1){
    if(!automatic(raw))return R.normalize(raw,temperature);
    const c=R.normalize({...raw,multi:raw.multi==="auto"?"hard":raw.multi,
      duel:raw.duel==="auto"?"hard":raw.duel},temperature);
    if(raw.multi==="auto")c.multi="auto";
    if(raw.duel==="auto")c.duel="auto";
    return c;
  }
  const fresh=(temperature=1)=>preference({multi:"auto",duel:"auto"},temperature);
  function validate(g,raw){
    const c=preference(raw);
    R.resolve(g,{...c,multi:c.multi==="auto"?"hard":c.multi,duel:c.duel==="auto"?"hard":c.duel});
    return c;
  }
  async function lock(g,seats,select,cancelled=()=>false){
    if(!Array.isArray(seats)||seats.length!==g.players.length)throw Error("座位数量不符");
    const configs=Array.from(seats,c=>c===null?null:validate(g,c));
    for(const phase of ["multi","duel"]){
      if(!configs.some(c=>c?.[phase]==="auto"))continue;
      if(cancelled())throw Error("已取消开局");
      // 原生双人没有多人阶段。只有明确选择跟随时才使用该占位策略。
      const id=phase==="multi"&&configs.length===2?"hard":(await select(g,phase,cancelled)).id;
      for(const c of configs)if(c?.[phase]==="auto")c[phase]=id;
    }
    if(cancelled())throw Error("已取消开局");
    return configs.map(c=>c&&R.resolve(g,c).config);
  }
  return {fresh,preference,validate,automatic,lock};
});
