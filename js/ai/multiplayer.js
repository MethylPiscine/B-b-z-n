/* 同一批联合出招用于比较各候选。仅依赖当前公开局面。 */
(function(root,factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../engine.js"));
  else (root.BoBoZanAI ||= {}).multiplayer = factory(root.BoBoZan);
})(globalThis, function(E) {
  "use strict";

  function ready(p,round) {
    return p.hasFist && p.chargedRound === round-1;
  }

  function threat(p,round) {
    return Math.min(6,p.zan) + (p.infinity ? 6 : 0) + (ready(p,round) ? 5 : 0)
      + (p.temporarySkill ? 2 : 0) - (p.flaw ? 4 : 0);
  }

  function targets(state,me,damage) {
    const priority = p => (damage >= p.hp ? 12 : 0) + threat(p,state.round) - .2*p.hp;
    return state.players.filter(p=>p.alive && p!==me).sort((a,b)=>priority(b)-priority(a));
  }

  function pickTarget(state,id) {
    const me = E.getPlayer(state,id);
    const damage = Math.max(0,...E.getLegalActions(state,id).map(o=>E.ACTIONS[o.type].damage || 0));
    return targets(state,me,damage)[0];
  }

  // 权重只用于生成对手候选，最终得分由引擎判定。
  function options(state,me) {
    const enemies = targets(state,me,0);
    const danger = enemies.some(p=>p.zan || p.infinity || ready(p,state.round));
    const weights = {
      zan10: danger ? 2 : 18, zan: me.zan ? 3 : 9, dian:4, dao:5, qiang:8, fireball:5, haixiao:8,
      chui:4, sheshen:3, nuke:10, defense:danger ? 6 : 2, wave:danger ? 4 : 1,
      gaofang:enemies.some(p=>ready(p,state.round)) ? 9 : 1, absorb:danger ? 1 : 5,
      buyFist:2, chargeFist:5, punch:14, useTemporary:6, reflect:4, barrier:3,
      noop:me.flaw ? 8 : .05, selfdestruct:me.hp<=2 ? 1 : .02
    };
    return E.getLegalActions(state,me.id).map(opt=>{
      const ranked = opt.needsTarget || opt.needsTwoTargets ?
        targets(state,me,E.ACTIONS[opt.type].damage || 0) : [];
      return {opt,ranked,weight:weights[opt.type] ?? 1};
    });
  }

  function action(item,index=0) {
    const {opt,ranked} = item;
    const move = {type:opt.type};
    if (opt.needsTwoTargets) move.targets = [ranked[index].id,ranked[(index+1)%ranked.length].id];
    else if (opt.needsTarget) move.target = ranked[index].id;
    return move;
  }

  function sample(items,roll,aim) {
    let remaining = roll*items.reduce((sum,x)=>sum+x.weight,0);
    const item = items.find(x=>(remaining-=x.weight)<0) || items.at(-1);
    return action(item,aim<.55 ? 0 : Math.floor((aim-.55)/.45*item.ranked.length));
  }

  function power(p,round,melee) {
    const energy = Math.min(3,p.zan) + (melee ? .25 : .56)*Math.min(7,Math.max(0,p.zan-3));
    return p.hp + energy*(melee ? 1.25 : 1.65) + (p.infinity ? 5 : 0)
      + (ready(p,round) ? 3.8 : p.hasFist ? 1.65 : 0) + (p.temporarySkill ? 2.5 : 0)
      - 6*Math.min(2,p.flaw+p.pendingFlaw);
  }

  function score(state,seat) {
    const me = state.players[seat];
    if (state.phase==="gameover") {
      const rank = state.ranking.find(x=>x.playerId===me.id).rank;
      const tied = state.ranking.filter(x=>x.rank===rank).length;
      return rank===1 ? 30/tied : -20 - rank;
    }
    if (!me.alive) return -22;
    const melee = state.ruleset==="melee";
    const enemies = state.players.filter(p=>p.alive && p!==me);
    const values = enemies.map(p=>power(p,state.round+1,melee));
    const pressure = .55*Math.max(...values) + .45*values.reduce((s,v)=>s+v,0)/values.length;
    // 资源能带来进攻机会，也使持有者成为集中攻击目标。
    const focus = enemies.length>2 && me.zan>0 && enemies.every(p=>p.zan<me.zan);
    const exposure = focus ? (melee ? .55 : 1.5) : 0;
    return Math.max(-14,Math.min(14,power(me,state.round+1,melee)-pressure-exposure))
      - 1.7*(enemies.length-1);
  }

  function plan(state,id,gameSeed=0) {
    const seat = state.players.findIndex(p=>p.id===id && p.alive);
    if (seat<0 || state.phase!=="choosing") return [];
    const menus = state.players.map(p=>p.alive ? options(state,p) : null);
    const count = menus.filter(Boolean).length;
    const samples = count>4 ? 8 : 12;
    // 分层采样。检查策略和实际选择共用这批情景，不消耗对局的抽样序列。
    let seed = (state.round*2654435761 + seat*1013904223 + gameSeed)>>>0;
    function random() {
      seed = (Math.imul(seed,1664525)+1013904223)>>>0;
      return seed/4294967296;
    }
    const scenarios = Array.from({length:samples},()=>Array(menus.length).fill(null));
    menus.forEach((items,i)=>{
      if (!items || i===seat) return;
      const order = Array.from({length:samples},(_,j)=>j);
      for (let j=samples-1;j>0;j--) {
        const k = Math.floor(random()*(j+1));
        [order[j],order[k]] = [order[k],order[j]];
      }
      scenarios.forEach((moves,j)=>{ moves[i]=sample(items,(order[j]+random())/samples,random()); });
    });
    const candidates = [];
    for (const item of menus[seat]) {
      const aims = item.ranked.length ? Math.min(2,item.ranked.length) : 1;
      for (let i=0;i<aims;i++) {
        if (i && item.opt.needsTwoTargets && item.ranked.length===2) continue;
        const move = action(item,i);
        let sum = 0;
        for (const moves of scenarios) {
          moves[seat] = move;
          const sim = {...state,players:state.players.map(p=>({...p})),history:[],lastRound:null};
          E.resolveRound(sim,moves);
          sum += score(sim,seat);
        }
        candidates.push({opt:item.opt,move,value:sum/samples});
      }
    }
    candidates.sort((a,b)=>b.value-a.value);
    const top = candidates[0].value;
    let total = 0;
    for (const c of candidates) {
      c.prob = Math.exp((c.value-top)/.38);
      total += c.prob;
    }
    for (const c of candidates) c.prob /= total;
    return candidates;
  }

  function distribution(state,id,gameSeed) {
    const mass = new Map();
    for (const {opt,prob} of plan(state,id,gameSeed)) mass.set(opt,(mass.get(opt)||0)+prob);
    return Array.from(mass,([opt,prob])=>({opt,prob}));
  }
  function choose(state,id,rng=Math.random,gameSeed) {
    const rows = plan(state,id,gameSeed);
    let roll = rng();
    return (rows.find(x=>(roll-=x.prob)<0) || rows[0])?.move || {type:"noop"};
  }
  function best(state,id) { return plan(state,id)[0]?.move || {type:"noop"}; }
  function scoreOptions(state,id) {
    return options(state,E.getPlayer(state,id)).map(({opt,weight})=>({opt,w:weight}));
  }
  return {name:"multiplayer",choose,best,distribution,pickTarget,scoreOptions};
});
