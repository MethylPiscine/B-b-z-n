/* 选招前局面与整局记录。平台无关，不调用 AI，不用当前规则重算历史。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"));
  else root.BoBoZanFiles = factory(root.BoBoZan);
})(globalThis, function (Engine) {
  "use strict";
  const FORMAT = 1;
  const RULES = Engine.RULES_VERSION;
  const copy = value => JSON.parse(JSON.stringify(value));
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const whole = (n,min=0) => Number.isSafeInteger(n) && n>=min;
  const modes = ["standard","melee"];
  const check = (ok,reason) => { if (!ok) throw new Error(reason); };
  const header = kind => ({app:"波波攒",kind,formatVersion:FORMAT,engineVersion:Engine.VERSION,rulesVersion:RULES});

  function decode(input) {
    const data = typeof input==="string" ? JSON.parse(input.replace(/^\uFEFF/,"")) : copy(input);
    check(object(data),"请选择波波攒局面或对局 JSON");
    if (data.kind!=null || data.formatVersion!=null) {
      check(data.app==="波波攒" && ["position","match"].includes(data.kind),"无法识别的文件类型");
      check(data.formatVersion===FORMAT,"暂不支持文件格式版本 "+data.formatVersion);
    }
    return data;
  }

  // 历史快照只检查展示所需结构，旧规则中的数值与招式不按现行白名单过滤。
  function checkPlayers(players,ids) {
    check(Array.isArray(players) && players.length>=2 && players.length<=8,"需要 2～8 个座位");
    const seen=new Set();
    for (const [i,p] of players.entries()) {
      check(object(p) && typeof p.id==="string" && p.id && !seen.has(p.id),"成员标识缺失或重复");
      check(!ids || ids[i]===p.id,"快照与初始座位不一致");
      check(typeof p.name==="string" && Number.isFinite(p.hp) && Number.isFinite(p.zan) &&
        typeof p.alive==="boolean","座位 "+(i+1)+" 的基本信息无效");
      for (const key of ["maxHp","flaw","pendingFlaw","fistsReceived","chargedRound","deathRound","deathTier","silenceThreshold"]) {
        check(p[key]==null || Number.isFinite(p[key]),"座位 "+(i+1)+" 的 "+key+" 无效");
      }
      delete p.personality;
      delete p.personalityName;
      seen.add(p.id);
    }
    check(!ids || ids.length===players.length,"快照人数不一致");
    return [...seen];
  }

  function checkPreset(state,p,preset) {
    if (preset==null) return;
    check(p.alive && object(preset) && typeof preset.locked==="boolean","预设行动或锁定状态无效");
    if (preset.source==="ai") {
      check(preset.action==null,"AI 托管不得同时指定技能");
      return;
    }
    const a=preset.action;
    check(preset.source==="manual" && object(a),"缺少手动预设行动");
    const opt=Engine.getLegalActions(state,p.id).find(o=>o.type===a.type && o.dual===(a.targets!=null));
    check(opt,p.name+" 的预设技能在该局面不可用");
    const enemy=id=>state.players.some(t=>t.id===id && t.alive && id!==p.id);
    if (opt.dual) {
      check(a.target==null && Array.isArray(a.targets) && a.targets.length===2 &&
        new Set(a.targets).size===2 && a.targets.every(enemy),"双枪必须指定两名不同的存活对手");
    } else check(a.targets==null && (opt.needsTarget ? enemy(a.target) : a.target==null),"预设技能目标无效");
  }

  function validatePosition(data) {
    check(data.kind==="position" && typeof data.engineVersion==="string","需要带引擎版本的局面文件");
    check(modes.includes(data.ruleset) && data.phase==="choosing","局面必须位于选招阶段并指定模式");
    check(whole(data.maxRounds,1) && whole(data.round,1) && data.round<=data.maxRounds &&
      whole(data.maxZan),"当前回合或上限无效");
    checkPlayers(data.players);
    check(data.players.filter(p=>p.alive).length>=2,"局面至少需要两名存活成员");
    check(["play","admin"].includes(data.view) && typeof data.developer==="boolean","视角或编辑模式无效");
    check(whole(data.seat) && data.seat<data.players.length &&
      (data.view==="admin" || data.players[data.seat].alive),"请选择有效操控座位");
    check(data.seed===null || whole(data.seed) || typeof data.seed==="string","随机种子无效");
    check(data.challenge===null || object(data.challenge),"挑战信息无效");
    const goal=data.challenge?.goal;
    if(goal!=null) {
      check(object(goal) && whole(goal.seat) && goal.seat<data.players.length,"请选择有效的挑战席");
      check(["","win","first"].includes(goal.rank),"挑战名次条件无效");
      const deadline=r=>whole(r,1) && r<=data.maxRounds;
      if(goal.survive!=null) check(deadline(goal.survive),"存活回合超出对局范围");
      if(goal.opponent!=null) {
        check(whole(goal.opponent) && goal.opponent<data.players.length && goal.opponent!==goal.seat,
          "淘汰目标须为另一席");
        check(deadline(goal.deadline),"请填写有效的淘汰期限");
      }
      if(goal.hp!=null) check(whole(goal.hp,1),"生命目标须为正整数");
      if(goal.zan!=null) check(whole(goal.zan,1),"攒目标须为正整数");
      check(goal.rank || goal.survive || goal.opponent!=null || goal.hp || goal.zan,"请至少设置一个挑战目标");
    }
    check(Array.isArray(data.controls) && data.controls.length===data.players.length,"控制方式与人数不匹配");
    check(Array.isArray(data.activatedFlaws),"缺少回合开始时的破绽记录");
    for (const change of data.activatedFlaws) {
      check(object(change) && data.players.some(p=>p.id===change.playerId) && whole(change.before) &&
        whole(change.amount,1) && change.after===change.before+change.amount,"破绽激活记录无效");
    }
    for (const [i,p] of data.players.entries()) {
      const label="座位 "+(i+1);
      check(whole(p.hp) && whole(p.maxHp,1) && p.hp<=p.maxHp && (p.hp>0)===p.alive &&
        Number.isFinite(p.silenceThreshold) && p.silenceThreshold>0,label+" 的血量或沉默阈值无效");
      check(whole(p.zan) && p.zan<=data.maxZan && whole(p.flaw) && whole(p.pendingFlaw) &&
        typeof p.infinity==="boolean",label+" 的资源或破绽无效");
      check(p.defense==null && !Object.hasOwn(p,"pendingDeath"),label+" 含有非选招阶段的状态");
      check(p.alive ? p.deathRound==null && p.deathTier==null :
        whole(p.deathRound,1) && p.deathRound<=data.round && Number.isFinite(p.deathTier) && p.deathTier>=0,
        label+" 的阵亡记录不一致");
      check(typeof p.isAI==="boolean",label+" 的 AI 配置无效");
      check(typeof p.hasFist==="boolean" && whole(p.fistsReceived) &&
        (!p.hasFist || p.fistsReceived>=1) && (p.chargedRound==null ||
          (whole(p.chargedRound) && p.chargedRound<data.round && p.fistsReceived>0)),label+" 的一拳状态不一致");
      check([null,"reflect","haixiao"].includes(p.temporarySkill),label+" 的背包技能无效");
      if (!data.developer) {
        check(p.maxHp<=Engine.MAX_HP && p.silenceThreshold===Engine.DEFAULT_SILENCE_THRESHOLD &&
          (!p.alive || p.fistsReceived<=1),label+" 的特殊状态需要开发者编辑");
        check(data.ruleset!=="melee" || !(p.infinity || p.temporarySkill || p.flaw || p.pendingFlaw),
          label+" 的特殊资源需要开发者编辑");
      }
      const control=data.controls[i];
      check(object(control) && ["manual","ai"].includes(control.default) &&
        (control.ai==null || object(control.ai)),label+" 的控制方式无效");
      if (control.ai?.temperature!=null) check(Number.isFinite(control.ai.temperature) &&
        control.ai.temperature>=1 && control.ai.temperature<=3,label+" 的出招温度无效");
      checkPreset(data,p,control.preset);
    }
    return data;
  }

  function position(state,options={}) {
    check(state.phase==="choosing","只可保存选招前局面");
    return validatePosition(copy({
      ...header("position"), ruleset:state.ruleset, phase:"choosing", round:state.round,
      maxRounds:state.maxRounds, maxZan:state.maxZan ?? Engine.maxZan(state.ruleset),
      players:state.players, activatedFlaws:state.activatedFlaws || [],
      seat:options.seat ?? state.players.findIndex(p=>p.alive), view:options.view ?? "play",
      developer:options.developer ?? false, seed:options.seed ?? null, challenge:options.challenge ?? null,
      controls:options.controls ?? state.players.map(p=>({default:p.isAI?"ai":"manual",preset:null}))
    }));
  }

  function readPosition(input) {
    const data=decode(input);
    check(data.kind==="position","这是对局或其他文件，请选择局面");
    check(data.rulesVersion===RULES,"局面规则版本不同，请先核对转换");
    return validatePosition(data);
  }


  function toState(input) {
    const data=readPosition(input);
    // 直接恢复选招阶段，不再 beginRound，否则会多走一回合并重复激活破绽。
    const state=Engine.createGame({mode:"test",ruleset:data.ruleset,
      maxRounds:data.maxRounds,maxZan:data.maxZan});
    return Object.assign(state,{round:data.round,players:data.players,activatedFlaws:data.activatedFlaws});
  }

  // 只对比同一回合开始后、扣费前的两次状态。自然回合推进不属于管理改动。
  function changes(baseline,players) {
    const result=[];
    players.forEach((p,i)=>{
      const prior=baseline[i];
      check(prior?.id===p.id,"成员座位发生变化");
      for (const field of Object.keys(p)) {
        if (p[field]!==prior[field]) result.push({playerId:p.id,field,before:prior[field],after:p[field]});
      }
    });
    return result;
  }

  function snapshot(state,before,baseline=before,sources=null) {
    const entry=state.lastRound;
    check(entry && entry.round===state.round,"缺少当回合结算结果");
    const bag=new Set(entry.events.filter(e=>e.kind==="action" && e.fromTemporary).map(e=>e.playerId));
    const decisions=entry.actions.map((a,i)=>{
      if (!a.aliveAtStart) return null;
      const action={type:bag.has(a.playerId) ? "useTemporary" : a.type};
      if (a.targets) action.targets=a.targets;
      else if (a.target) action.target=a.target;
      return {source:sources?.[i] ?? (before[i].isAI?"ai":"manual"),action};
    });
    return copy({round:state.round,before,activatedFlaws:state.activatedFlaws || [],
      changes:changes(baseline,before),decisions,players:state.players});
  }

  function match(state,initialPlayers,snapshots,options={}) {
    const current=state.phase==="choosing" || state.round!==snapshots.at(-1)?.round;
    const baseline=options.baseline ?? state.players;
    return copy({
      ...header("match"),savedAt:new Date().toISOString(),mode:state.mode,ruleset:state.ruleset,
      maxRounds:state.maxRounds,maxZan:Engine.zanLimit(state),round:state.round,phase:state.phase,
      initialRound:snapshots[0]?.round ?? state.round, initialPlayers,snapshots,history:state.history,
      players:state.players, winner:state.winner,ranking:state.ranking,
      usedAdmin:!!options.usedAdmin,setup:options.setup ?? null,
      ...(current ? {currentChanges:changes(baseline,state.players),activatedFlaws:state.activatedFlaws || []} : {})
    });
  }

  function checkEntry(entry,round) {
    check(object(entry) && entry.round===round,"历史记录与快照回合不一致");
    check(Array.isArray(entry.actions) && entry.actions.every(a=>object(a) &&
      (a.targets==null || Array.isArray(a.targets))),"回合行动格式无效");
    check(Array.isArray(entry.log) && entry.log.every(l=>object(l) && typeof l.text==="string"),"回合日志格式无效");
    if (entry.events!=null) check(Array.isArray(entry.events) &&
      entry.events.every(e=>object(e) && typeof e.kind==="string"),"判定事件格式无效");
  }

  function checkChanges(items,ids) {
    check(Array.isArray(items) && items.every(c=>object(c) && ids.includes(c.playerId) &&
      typeof c.field==="string" && Object.hasOwn(c,"before") && Object.hasOwn(c,"after")),"回合修改记录无效");
  }

  function readMatch(input) {
    const data=decode(input);
    check(data.kind!=="position","这是局面文件，请使用局面导入");
    const current=data.kind==="match";
    if (current) {
      check(modes.includes(data.ruleset) && typeof data.rulesVersion==="string" &&
        typeof data.engineVersion==="string" && typeof data.usedAdmin==="boolean","对局模式、版本或管理标记缺失");
      check(whole(data.maxRounds,1) && whole(data.maxZan) && whole(data.initialRound,1) &&
        whole(data.round,data.initialRound) && data.round<=data.maxRounds,"对局回合或上限无效");
      check(["choosing","resolved","gameover"].includes(data.phase),"对局阶段无效");
    }
    const ids=checkPlayers(data.initialPlayers);
    check(Array.isArray(data.snapshots) && Array.isArray(data.history) &&
      data.snapshots.length===data.history.length,"快照与历史条数不一致");
    if (current) {
      checkPlayers(data.players,ids);
      const last=data.initialRound+data.snapshots.length-1;
      check(data.round===last+(data.phase==="choosing"?1:0) ||
        (data.phase==="gameover" && data.round===last+1),"当前回合与已结算回合不一致");
      if (data.round>last) {
        checkChanges(data.currentChanges,ids);
        check(Array.isArray(data.activatedFlaws),"缺少当前回合的破绽激活记录");
      }
      check(Array.isArray(data.ranking) && data.ranking.length===(data.phase==="gameover"?ids.length:0) &&
        data.ranking.every(row=>object(row) && ids.includes(row.playerId) && whole(row.rank,1) && row.rank<=ids.length) &&
        new Set(data.ranking.map(row=>row.playerId)).size===data.ranking.length &&
        (data.winner===null || ids.includes(data.winner)),"战绩无效");
    }
    data.snapshots.forEach((snap,index)=>{
      check(object(snap) && whole(snap.round,1) &&
        snap.round===(data.initialRound ?? data.snapshots[0].round)+index,"快照回合不连续");
      checkPlayers(snap.players,ids);
      const entry=data.history[index];
      checkEntry(entry,snap.round);
      if (current) {
        checkPlayers(snap.before,ids);
        check(Array.isArray(snap.changes) && Array.isArray(snap.activatedFlaws) &&
          Array.isArray(snap.decisions) && snap.decisions.length===ids.length,"缺少回合起点或决策记录");
        check(snap.decisions.every((d,i)=>snap.before[i].alive ?
          object(d) && ["manual","ai"].includes(d.source) && object(d.action) && typeof d.action.type==="string" :
          d===null),"回合行动与存活状态不符");
        checkChanges(snap.changes,ids);
        check(Array.isArray(entry.events) && entry.actions.length===ids.length &&
          entry.actions.every((a,i)=>a.playerId===ids[i]),"缺少判定事件或成员行动");
      }
    });
    return data;
  }

  // 从新档提取的是选招起点，绝不把已经揭示的决策填为预设。
  function positionAt(input,round,options={}) {
    return replayPositions(input).at(round,options);
  }

  // 整局只校验、复制一次，批量生成回退点时按回合直接索引。
  function replayPositions(input,official=[]) {
    const data=readMatch(input);
    check(data.kind==="match" && data.rulesVersion===RULES,"此对局仅能查看历史，无法直接接管");
    const setup=data.setup ? readPosition(data.setup) : null;
    if(setup) {
      check(setup.round===data.initialRound && setup.ruleset===data.ruleset &&
        setup.maxZan===data.maxZan && setup.maxRounds===data.maxRounds,"原始局面与对局规则不一致");
      checkPlayers(setup.players,data.initialPlayers.map(p=>p.id));
      // 题目身份按本地官方目录核对，允许更换操作者、视角和种子。自定义局面同名也不继承锁定。
      function equal(a,b) {
        if(a===b) return true;
        if(!a || !b || typeof a!=="object" || typeof b!=="object" || Array.isArray(a)!==Array.isArray(b)) return false;
        return Object.keys(a).length===Object.keys(b).length &&
          Object.keys(a).every(k=>Object.hasOwn(b,k) && equal(a[k],b[k]));
      }
      const fields=["rulesVersion","ruleset","maxRounds","maxZan","round","players","activatedFlaws","challenge","controls"];
      const original=official.find(pos=>fields.every(k=>equal(pos[k],setup[k])));
      if(!original) for(const c of setup.controls) c.preset=null;
    }
    function at(round,options={}) {
      check(whole(round,data.initialRound),"选招回合无效");
      const index=round-data.initialRound;
      const snap=data.snapshots[index];
      check(snap || (data.phase==="choosing" && data.round===round),"缺少指定回合的选招前状态");
      const players=snap ? snap.before : data.players;
      const developer=players.some(p=>p.maxHp>Engine.MAX_HP || p.silenceThreshold!==Engine.DEFAULT_SILENCE_THRESHOLD ||
        (p.alive && p.fistsReceived>1) || (data.ruleset==="melee" && (p.infinity || p.temporarySkill || p.flaw || p.pendingFlaw)));
      return position({...data,phase:"choosing",round,players,
        activatedFlaws:snap ? snap.activatedFlaws : data.activatedFlaws},{developer,...options});
    }
    function extract(round,{seat,view="play"}={}) {
      const index=round-data.initialRound;
      const seed=data.roundSeeds?.[index] ?? data.seed ?? setup?.seed ?? null;
      const pos=at(round,{view,seat,seed,challenge:setup?.challenge});
      if(pos.challenge?.goal) pos.challenge.practice=true;
      if(setup) {
        pos.developer ||= setup.developer;
        pos.controls.forEach((c,i)=>{
          const original=setup.controls[i];
          if(original.ai) c.ai=copy(original.ai);
          if(index!==0 || !original.preset) return;
          // 实战提交、管理员临时指令和历史抽样均不作为题目答案。
          try {
            checkPreset(pos,pos.players[i],original.preset);
            c.preset=copy(original.preset);
          } catch(error) {
            if(original.preset.locked) throw new Error((i+1)+" 号原题锁定行动已失效，无法接管");
          }
        });
      }
      return pos;
    }
    return {data,setup,at,extract};
  }

  // 挑战只读取已落地的快照与原始排名，不改变引擎结束时机。
  function challengeReport(challenge,state,snapshots,practice=false) {
    const goal=challenge?.goal;
    if(!goal || !whole(goal.seat) || !state.players[goal.seat]) return null;
    const finished=state.phase==="gameover";
    const player=state.players[goal.seat];
    const items=[];
    const add=(label,met)=>items.push({label,met});
    if(goal.rank==="win") add("独胜",finished?state.winner===player.id:null);
    if(goal.rank==="first") add("第一名（含并列）",finished?
      state.ranking.some(row=>row.playerId===player.id && row.rank===1):null);
    if(goal.survive!=null) {
      const snap=snapshots.find(s=>s.round===goal.survive);
      const outcome=snap?snap.players[goal.seat].alive:
        finished || state.round>goal.survive ? player.alive || player.deathRound>goal.survive : null;
      add("存活至第 "+goal.survive+" 回合",outcome);
    }
    if(goal.opponent!=null) {
      const eliminated=snapshots.some(s=>s.round<=goal.deadline &&
        s.before[goal.opponent]?.alive && s.players[goal.opponent]?.deathRound===s.round &&
        !s.players[goal.opponent].alive);
      const expired=finished || snapshots.at(-1)?.round>=goal.deadline;
      add("第 "+goal.deadline+" 回合结束前淘汰 "+(goal.opponent+1)+" 号",eliminated || (expired?false:null));
    }
    if(goal.hp!=null) add("终局生命 ≥ "+goal.hp,finished?player.hp>=goal.hp:null);
    if(goal.zan!=null) add("终局攒 ≥ "+goal.zan,finished?player.infinity || player.zan>=goal.zan:null);
    if(!items.length) return null;
    const passed=finished?items.every(item=>item.met===true):null;
    const title=(practice || challenge.practice?"练习":"挑战")+" · "+(goal.seat+1)+" 号"+
      (finished?(passed?" · 达成":" · 未达成"):"");
    const summary=items.map(item=>(item.met==null?"○ ":item.met?"✓ ":"✗ ")+item.label).join("　");
    return {title,items,passed,summary};
  }

  function stringify(data) {
    const checked=data.kind==="position" ? readPosition(data) : readMatch(data);
    return JSON.stringify(checked,null,2);
  }

  return {FORMAT,RULES,checkPreset,position,readPosition,toState,snapshot,match,readMatch,positionAt,replayPositions,challengeReport,stringify};
});
