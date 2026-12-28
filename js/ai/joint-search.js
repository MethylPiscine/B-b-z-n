/* 04-B 联合搜索的正式推理子集。固定 8 组采样，覆盖所有目标，不延伸、不混合。
 * 对照 training/next/search.js。终局评价保持第一份额，外部验收另算名次收益。 */
(function(root,factory) {
  if(typeof module==="object" && module.exports) module.exports=factory(require("../engine.js"),require("./actions.js"));
  else root.BoBoZanAI.joint=factory(root.BoBoZan,root.BoBoZanAI.actions);
})(globalThis,function(E,Actions) {
  "use strict";
  function stream(seed){
    let x=seed>>>0;
    return ()=>{x=(Math.imul(1664525,x)+1013904223)>>>0;return x/4294967296;};
  }
  const total=xs=>xs.reduce((a,b)=>a+b,0);
  const normalize=xs=>{const s=total(xs);return xs.map(x=>s?x/s:1/xs.length);};
  const ready=(p,r)=>p.hasFist&&p.chargedRound===r-1;
  function strength(p,r){
    const z=p.infinity?10:p.zan;
    return .55*p.hp+1.8*Math.min(1,z)+.82*Math.min(5,Math.max(0,z-1))+
      (ready(p,r)?4:p.hasFist?1:0)+(p.temporarySkill?1.2:0)-4*Math.min(2,p.flaw+p.pendingFlaw);
  }
  function menu(g,p,legal){
    const targets=g.players.filter(t=>t.alive&&t.id!==p.id);
    const danger=targets.some(t=>!t.flaw&&(t.zan||t.infinity||ready(t,g.round)));
    const charged=targets.some(t=>ready(t,g.round));
    const canExploit=targets.some(t=>t.flaw);
    const weights={zan:danger?4:8,zan10:danger?1:14,zanInf:.1,absorb:danger?1:22,
      dian:danger?1:5,dao:5,qiang:canExploit?28:10,fireball:4,taunt:3,haixiao:6,
      chui:14,nuke:24,sheshen:4,defense:danger?11:1,wave:danger?3:.4,
      reflect:danger?12:1,dodge:4,closure:2,xiwang:1,barrier:4,gaofang:charged?15:1,
      buyFist:2,chargeFist:6,punch:24,useTemporary:6,selfdestruct:p.hp<3?.7:.03,noop:p.flaw?16:.02};
    const items=legal(g,p);
    const groups=new Map();
    for(const item of items){
      const a=item.action, type=a.targets?'dual':a.type;
      const ids=a.targets||[a.target];
      item.aim=1;
      for(const id of ids){
        const t=targets.find(x=>x.id===id);
        if(!t)continue;
        const lethal=(E.ACTIONS[a.type].damage||0)>=t.hp;
        item.aim+=Math.min(6,t.zan)*.6+(t.infinity?3:0)+(ready(t,g.round)?4:0)
          +(lethal?2:0)+(t.flaw&&lethal?6:0);
      }
      item.group=type;groups.set(type,(groups.get(type)||0)+item.aim);
    }
    const prior=normalize(items.map(t=>(weights[t.group]??10)*t.aim/groups.get(t.group)));
    return items.map((t,i)=>({action:t.action,p:prior[i]}));
  }
  function sample(rows,u){
    for(const x of rows)if((u-=x.p)<0)return x.action;
    return rows.at(-1).action;
  }
  function scenarios(menus,n,rng){
    const count=menus.reduce((v,m)=>v*(m?.length||1),1);
    if(count<=Math.max(16,n)){
      let all=[{moves:[],p:1}];
      for(const menu of menus)all=all.flatMap(x=>(menu||[{p:1,action:null}]).map(y=>({moves:[...x.moves,y.action],p:x.p*y.p})));
      return {all,exact:true};
    }
    const all=Array.from({length:n},()=>({moves:menus.map(()=>null),p:1/n}));
    menus.forEach((m,i)=>{
      if(!m)return;
      const order=all.slice();
      for(let j=n-1;j>0;j--){const k=Math.floor(rng()*(j+1));[order[j],order[k]]=[order[k],order[j]];}
      order.forEach((col,k)=>{col.moves[i]=sample(m,(k+rng())/n);});
    });
    return {all,exact:false};
  }
  function step(g,moves){
    const next={...g,players:g.players.map(p=>({...p})),history:[],lastRound:null};
    if(!E.resolveRound(next,moves).ok)throw Error('搜索分支结算失败');
    if(next.phase==='resolved')E.beginRound(next);
    return next;
  }
  function value(g,i){
    const me=g.players[i];
    if(g.phase==='gameover'){
      const top=g.ranking.filter(r=>r.rank===1);
      return top.some(r=>r.playerId===me.id)?1/top.length:0;
    }
    if(!me.alive)return 0;
    const s=strength(me,g.round);
    let rival=0;
    for(const t of g.players)if(t.alive&&t!==me)rival+=Math.exp((strength(t,g.round)-s)*.5);
    return 1/(1+rival);
  }

  function plan(g,id,items,seed) {
    const i=g.players.findIndex(p=>p.id===id);
    const rng=stream(seed^Math.imul(g.round,0x85ebca6b)^Math.imul(i+1,0xc2b2ae35));
    const menus=g.players.map((p,j)=>p.alive&&j!==i?menu(g,p,Actions.legal):null);
    const {all,exact}=scenarios(menus,8,rng);
    const forced=[];
    const means=items.map(({action},k)=>{
      let wins=exact;
      const mean=total(all.map(({moves,p})=>{
        const acts=moves.slice();
        acts[i]=action;
        const next=step(g,acts);
        if(next.phase!=="gameover"||next.winner!==id) wins=false;
        return value(next,i)*p;
      }));
      if(wins) forced.push(k);
      return mean;
    });
    const best=Math.max(...means);
    const probs=forced.length?means.map((_,k)=>forced.includes(k)?1/forced.length:0):
      normalize(means.map(x=>Number(x===best)));
    return {probs,info:{columns:all.length,exact,guaranteed:forced.length>0,candidates:items.length,
      legal:items.length,extensions:0,nodes:items.length*all.length}};
  }
  return {plan};
});
