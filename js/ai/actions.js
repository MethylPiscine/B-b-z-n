/* 完整动作按引擎顺序展开，双枪只列无序目标对。 */
(function(root,factory) {
  if(typeof module==="object" && module.exports) module.exports=factory(require("../engine.js"));
  else (root.BoBoZanAI ||= {}).actions=factory(root.BoBoZan);
})(globalThis,function(E) {
  "use strict";
  function key(a) {
    const targets=a.targets?[...a.targets].sort():a.target!=null?[a.target]:[];
    return [a.type,...targets].join(":");
  }
  function legal(state,player) {
    if(!player.alive||state.phase!=="choosing") return [];
    const enemies=state.players.filter(p=>p.alive&&p.id!==player.id);
    const items=[];
    for(const opt of E.getLegalActions(state,player.id)) {
      function add(...targets) {
        const action={type:opt.type};
        if(targets.length===2) action.targets=targets.map(t=>t.id);
        if(targets.length===1) action.target=targets[0].id;
        const label=opt.name+(targets.length?" → "+targets.map(t=>t.name).join("、"):"");
        items.push({key:key(action),label,action});
      }
      if(opt.needsTwoTargets) {
        for(let i=0;i<enemies.length;i++) for(let j=i+1;j<enemies.length;j++) add(enemies[i],enemies[j]);
      } else if(opt.needsTarget) enemies.forEach(t=>add(t));
      else add();
    }
    if(!items.length||new Set(items.map(x=>x.key)).size!==items.length) throw new Error("合法动作缺失或重复");
    return items;
  }
  return {key,legal};
});
