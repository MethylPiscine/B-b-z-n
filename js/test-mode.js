/* T2 只编辑选招前局面。编辑草稿与实际对局分离，所有文件走统一校验。 */
(function (root) {
  "use strict";
  const E=root.BoBoZan, F=root.BoBoZanFiles, B=root.BoBoZanBoard;
  const $=id=>document.getElementById("lab"+id);
  const screen=document.getElementById("testScreen");
  const clone=value=>JSON.parse(JSON.stringify(value));
  const storageKey="bobozan_positions_v1";
  let history=[], future=[], live=null;
  let draft, active=0, recent=[], saved=null, loaded=false, storageOK=true;
  const button=(title,fn)=>{
    const b=document.createElement("button");
    b.type="button"; b.textContent=title; b.onclick=fn;
    return b;
  };
  function note(message="") {
    $("Notice").textContent=message;
    $("Notice").hidden=!message;
  }
  function remember(pos) {
    const text=JSON.stringify(pos);
    recent=[clone(pos),...recent.filter(p=>JSON.stringify(p)!==text)].slice(0,6);
  }
  function persist() {
    try {
      const text=JSON.stringify({saved,recent});
      if(text.length>250000) throw new Error();
      localStorage.setItem(storageKey,text);
      storageOK=true;
    } catch {storageOK=false;}
  }
  function syncChecks() {
    const all=$("SelectAll"), picks=$("Recent").querySelectorAll(".recent-pick:checked").length;
    all.checked=picks>0 && picks===recent.length;
    all.indeterminate=picks>0 && picks<recent.length;
    $("Delete").disabled=!picks;
    $("Delete").textContent=picks?"删除所选（"+picks+"）":"删除所选";
  }
  function showRecent() {
    $("Resume").hidden=!saved && !draft;
    $("Recent").hidden=!recent.length;
    cards($("Recent").querySelector(".lab-cases"),recent);
    syncChecks();
  }
  $("SelectAll").onchange=()=>{
    $("Recent").querySelectorAll(".recent-pick").forEach(cb=>cb.checked=$("SelectAll").checked);
    syncChecks();
  };
  $("Delete").onclick=()=>{
    const picks=[...$("Recent").querySelectorAll(".recent-pick:checked")].map(cb=>recent[Number(cb.value)]);
    if(!picks.length) return;
    const matches=value=>value && picks.some(p=>JSON.stringify(p)===JSON.stringify(value));
    const removeSaved=matches(saved),removeDraft=matches(draft);
    const warning=removeSaved || removeDraft?"同时清除对应的编辑草稿。":"";
    if(!confirm("删除选中的 "+picks.length+" 条最近使用记录？"+warning+"磁盘文件和官方局面不受影响。")) return;
    const old={recent,saved};
    recent=recent.filter(p=>!picks.includes(p));
    if(removeSaved) saved=null;
    persist();
    if(!storageOK) {
      ({recent,saved}=old);
      note("本机写入失败，未删除记录。");
      return;
    }
    if(removeDraft) {
      draft=null;
      history.length=future.length=0;
    }
    showRecent();
    note("已删除 "+picks.length+" 条记录。"+(warning?"对应草稿已清除。":""));
  };
  function cards(box,items) {
    box.replaceChildren();
    for(const pos of items) {
      const card=button("",()=>edit(pos));
      const title=document.createElement("strong"),desc=document.createElement("span"),tag=document.createElement("small");
      title.textContent=pos.challenge?.title || "自定义局面";
      desc.textContent=pos.challenge?.description || pos.players.map(p=>p.name).join("、");
      tag.textContent=(pos.ruleset==="melee"?"肉搏":"一般")+" · "+pos.players.length+" 人 · 第 "+pos.round+" 回合"+(pos.developer?" · 开发者":"");
      if(items===recent) {
        tag.textContent+=" · "+(pos.seed==null?"随机种子":"种子 "+pos.seed);
        tag.textContent+=" · "+(pos.view==="admin"?"管理员":"游玩")+" "+(pos.seat+1)+" 号";
      }
      card.append(tag,title,desc);
      if(items===recent) {
        const wrap=document.createElement("div"),pick=document.createElement("input");
        wrap.className="recent-case";
        pick.type="checkbox";pick.className="recent-pick";pick.value=box.childElementCount;
        pick.setAttribute("aria-label","选择第 "+(box.childElementCount+1)+" 条 · "+title.textContent);
        pick.onchange=syncChecks;
        wrap.append(pick,card);
        box.append(wrap);
      } else box.append(card);
    }
  }
  async function open() {
    screen.hidden=false;
    document.getElementById("startScreen").hidden=true;
    $("Editor").hidden=true;
    $("Lobby").hidden=false;
    $("Heading").textContent="测试大厅";
    $("Back").textContent="返回首页";
    $("Start").hidden=$("Export").hidden=true;
    note();
    if(!loaded) {
      loaded=true;
      try {
        const cache=JSON.parse(localStorage.getItem(storageKey)||"{}");
        if(cache.saved) saved=F.readPosition(cache.saved);
        recent=(cache.recent||[]).slice(0,6).map(F.readPosition);
      } catch {note("无法恢复上次的本地记录，仍可从文件导入。");}
    }
    showRecent();
    if(!$("Official").childElementCount) {
      try {
        const r=await fetch("js/data/positions.json",{cache:"no-cache"});
        if(!r.ok) throw new Error("HTTP "+r.status);
        cards($("Official"),(await r.json()).map(F.readPosition));
      } catch(error) {$("Official").textContent="官方局面读取失败，请通过本地服务打开游戏。"+error.message;}
    }
  }
  function fresh() {
    const ruleset=B.getSettings().ruleset;
    return F.position(E.createGame({ruleset,mode:"test",players:[{},{isAI:true}]}));
  }
  function edit(position) {
    if(position!==draft) {
      if(draft && issues().length && !confirm("当前局面还有未修复的问题。放弃本次草稿并载入新局面？")) return;
      draft=F.readPosition(position);
      active=draft.seat;
      history.length=future.length=0;
      remember(draft);
    }
    $("Lobby").hidden=true;
    $("Editor").hidden=false;
    $("Heading").textContent="局面编辑";
    $("Back").textContent="返回大厅";
    $("Start").hidden=$("Export").hidden=false;
    note(); render();
  }
  function issues() {
    const messages=[];
    const goal=draft.challenge?.goal;
    if(!live && goal && !draft.challenge.practice) {
      if(goal.survive!=null && goal.survive<draft.round) messages.push("存活目标早于开局回合");
      if(goal.opponent!=null && goal.deadline<draft.round) messages.push("淘汰期限早于开局回合");
    }
    draft.players.forEach((p,i)=>{
      try {
        const c=draft.controls[i];
        if(c.ai&&root.BoBoZanLocal) root.BoBoZanLocal.validate(draft,c.ai);
        F.checkPreset(draft,p,c.preset);
      }
      catch(e) {messages.push((i+1)+" 号预设失效 · "+e.message);}
    });
    try {F.readPosition({...draft,controls:draft.controls.map(c=>({...c,preset:null}))});}
    catch(e) {messages.push(e.message);}
    return messages;
  }
  function updateStatus() {
    const errors=issues();
    $("Undo").disabled=!history.length;
    $("Redo").disabled=!future.length;
    $("Start").disabled=$("Export").disabled=!!errors.length;
    if(!errors.length && !live) {saved=clone(draft);persist();}
    $("Status").classList.toggle("bad",!!errors.length || !storageOK);
    $("Status").textContent=errors.length ? "暂未保存 · "+errors.join(" ｜ ") :
      live?"仅在应用后更新对局。已锁定的行动不能更改。":
      (storageOK?"已自动保存到本机":"本机保存失败，请导出局面");
    $("Problems").hidden=!errors.length;
    $("Problems").textContent=errors.join(" ｜ ")+(errors.length?
      (live?"。请先修正局面，确保锁定行动仍然有效。":"。请修复或清除失效预设，再导出局面。"):"");
  }
  // 输入框失焦可能早于下一次 click。先提交数据，等点击送达再重建表单。
  let pointerDown=false, pendingPaint=false;
  screen.addEventListener("pointerdown",()=>pointerDown=true,true);
  function release() {
    pointerDown=false;
    if(pendingPaint) setTimeout(()=>{if(pendingPaint) render();},0);
  }
  document.addEventListener("pointerup",release,true);
  document.addEventListener("pointercancel",release,true);
  function change(fn,typing=false) {
    const old=clone(draft);
    fn();
    if(JSON.stringify(old)!==JSON.stringify(draft)) {
      history.push(old);
      if(history.length>60) history.shift();
      future.length=0;
    }
    note();
    if(typing) {
      pendingPaint=true;
      updateStatus();
      if(!pointerDown) release();
    } else render();
  }
  function step(from,to) {
    if(!from.length) return;
    to.push(draft);draft=from.pop();note();render();
  }
  function resize(size) {
    const d=draft;
    while(d.players.length<size) {
      const i=d.players.length;
      let id="p"+(i+1);
      while(d.players.some(p=>p.id===id)) id+="_";
      d.players.push(E.createGame({players:[{id,name:"玩家 "+(i+1),isAI:true},{}]}).players[0]);
      d.controls.push({default:"ai",preset:null});
    }
    d.players.length=d.controls.length=size;
    d.activatedFlaws=d.activatedFlaws.filter(a=>d.players.some(p=>p.id===a.playerId));
    if(d.seat>=size) d.seat=Math.max(0,d.players.findIndex(p=>p.alive));
  }
  function setHealth(p,hp) {
    p.hp=hp;p.alive=hp>0;
    if(p.alive) p.deathRound=p.deathTier=null;
    else {p.deathRound??=draft.round;p.deathTier??=0;}
  }
  function copyStats(targets) {
    const src=draft.players[active];
    for(const i of targets) {
      if(i===active) continue;
      const dest=draft.players[i];
      const {id,name,isAI}=dest;
      Object.assign(dest,src,{id,name,isAI});
      draft.activatedFlaws=draft.activatedFlaws.filter(a=>a.playerId!==id);
    }
  }
  function group(box,title) {
    const part=document.createElement("div");
    part.className="lab-fields";
    if(title) {
      const head=document.createElement("h3");head.textContent=title;
      box.append(head);
    }
    box.append(part);
    return part;
  }
  function field(box,key,label,value,apply,opts={}) {
    const wrap=document.createElement("label");
    wrap.textContent=label;
    const input=document.createElement(opts.items?"select":key==="description"?"textarea":"input");
    input.id="lab-"+key;
    if(opts.items) {
      for(const [id,text] of opts.items) input.add(new Option(text,id));
      if(!opts.items.some(([id])=>String(id)===String(value))) input.add(new Option("失效 · "+value,value));
      input.value=String(value);
    } else if(typeof value==="boolean") {
      input.type="checkbox"; input.checked=value;wrap.className="lab-toggle";
    } else {
      if(typeof value==="number") {
        input.type="number";input.min=opts.min??0;input.max=opts.max??Number.MAX_SAFE_INTEGER;
        input.step=opts.step??1;input.required=!opts.nullable;
      }
      input.value=opts.nullable && value<0?"":value??"";
      if(opts.hint) input.placeholder=opts.hint;
    }
    if(opts.wide) wrap.classList.add("wide");
    input.disabled=!!opts.off;
    input.onchange=()=>{
      if(!input.checkValidity()) {
        note(label+"超出允许范围，已保留原值。");
        input.value=value;
        return;
      }
      const next=typeof value==="boolean"?input.checked:typeof value==="number"
        ?(opts.nullable && !input.value?-1:Number(input.value)):input.value;
      change(()=>apply(next),!opts.items && typeof value!=="boolean");
    };
    wrap.append(input);box.append(wrap);
    return input;
  }
  function globalFields() {
    const d=draft,box=$("Global");
    box.replaceChildren();
    const g=group(box);
    const challenge=(key,v)=>{d.challenge={...d.challenge,[key]:v};};
    field(g,"title","局面名称",String(d.challenge?.title||""),v=>challenge("title",v),{hint:"自定义局面",wide:true});
    field(g,"description","题目说明",String(d.challenge?.description||""),v=>challenge("description",v),{hint:"可选",wide:true});
    field(g,"ruleset","模式",d.ruleset,v=>{
      if(d.maxZan===E.maxZan(d.ruleset)) d.maxZan=E.maxZan(v);
      d.ruleset=v;
    },{items:[["standard","一般"],["melee","肉搏"]]});
    field(g,"count","人数",d.players.length,resize,{items:Array.from({length:7},(_,i)=>[i+2,i+2+" 人"])});
    field(g,"view","视角",d.view,v=>d.view=v,{items:[["play","游玩"],["admin","管理员"]]});
    field(g,"seat","操控座位",d.seat,v=>d.seat=v,{items:d.players.map((p,i)=>[i,(i+1)+" · "+p.name])});
    field(g,"round","当前回合",d.round,v=>{
      for(const p of d.players) {
        if(p.chargedRound===d.round-1) p.chargedRound=v-1;
        if(p.deathRound>v) p.deathRound=v;
      }
      d.round=v;
    },{min:1});
    field(g,"maxRounds","回合上限",d.maxRounds,v=>d.maxRounds=v,{min:1});
    field(g,"maxZan","攒上限",d.maxZan,v=>d.maxZan=v);
    field(g,"seed","随机种子",String(d.seed??""),v=>d.seed=v||null,{hint:"随机"});
    field(g,"developer","开发者编辑",d.developer,v=>d.developer=v,{wide:true});
    const hint=document.createElement("small");
    hint.textContent=d.developer?"允许超高生命、自定义沉默阈值及特殊资源":"常规范围 · 点击圆桌头像编辑成员";
    g.append(hint);
    if(live) return;
    const goal=d.challenge?.goal;
    field(g,"goals","设置挑战目标",!!goal,enabled=>challenge("goal",enabled?{seat:d.seat,rank:"win"}:null),{wide:true});
    if(!goal) return;
    const area=group(box,"挑战条件 · 全部达成才算通过");
    const seats=d.players.map((p,i)=>[i,(i+1)+" · "+p.name]);
    field(area,"goalSeat","挑战席",goal.seat,v=>goal.seat=v,{items:seats});
    field(area,"goalRank","终局名次",goal.rank,v=>goal.rank=v,
      {items:[["","不限"],["win","独胜"],["first","第一名（含并列）"]]});
    const optional=(id,label,k)=>field(area,id,label,goal[k]??-1,v=>goal[k]=v<0?null:v,
      {min:1,nullable:true,hint:"不限"});
    optional("goalSurvive","存活至回合","survive");
    field(area,"goalOpponent","淘汰目标",goal.opponent??-1,v=>{
      goal.opponent=v<0?null:v;
      goal.deadline=v<0?null:d.maxRounds;
    },{items:[[-1,"不限"],...seats.filter(([i])=>i!==goal.seat)]});
    if(goal.opponent!=null) field(area,"goalDeadline","最迟淘汰回合",goal.deadline,v=>goal.deadline=v,{min:1});
    optional("goalHp","终局生命至少","hp");
    optional("goalZan","终局攒至少","zan");
    const help=document.createElement("small");
    help.className="wide";
    help.textContent="回合数按结算后计算。提前结束时仍存活也算达成。进入管理员视角、换席或接管复盘均为练习。";
    area.append(help);
  }

  function presetFields(box,p,c) {
    const area=group(box,"本回合预设");
    const preset=c.preset, action=preset?.action;
    const legal=E.getLegalActions(draft,p.id);
    const items=[["","未指定"]];
    if(p.alive) items.push(["ai","AI 代选"],...legal.filter(o=>!o.dual).map(o=>[o.type,o.name+" · "+o.cost+" 攒"]));
    const type=action?.type || preset?.source || "";
    field(area,"action","行动",type,v=>{
      c.preset=v==="ai"?{source:"ai",locked:false}:v?{source:"manual",locked:false,action:{type:v}}:null;
      if(c.preset?.action && legal.find(o=>o.type===v)?.needsTarget) {
        const others=draft.players.filter(t=>t.alive && t!==p);
        if(others.length===1) c.preset.action.target=others[0].id;
      }
    },{items,wide:true});
    if(!preset) return;
    field(area,"locked","锁定预设",preset.locked,v=>preset.locked=v);
    const clear=button("清除预设",()=>change(()=>c.preset=null));
    area.append(clear);
    if(!action || !E.ACTIONS[type]?.target || E.ACTIONS[type].target!=="enemy") return;
    const ids=action.targets || (action.target?[action.target]:[]);
    const chosen=ids.map(id=>draft.players.find(t=>t.id===id)?.name || "已移除").join("、");
    const list=document.createElement("div");
    list.className="lab-targets";
    const text=document.createElement("span");
    text.textContent=type==="qiang" && legal.some(o=>o.dual)?"目标 · 可选一至两人":"目标 · 选择一人";
    if(chosen) text.textContent+=" · 已选 "+chosen;
    list.append(text);
    draft.players.forEach((t,i)=>{
      if(!t.alive || t===p) return;
      const btn=button((i+1)+" "+t.name,()=>change(()=>{
        const targets=type==="qiang"?root.BoBoZanPicker.gunTargets(legal,ids,t.id).targets:[t.id];
        preset.action=targets.length===2?{type,targets}:targets.length?{type,target:targets[0]}:{type};
      }));
      btn.setAttribute("aria-pressed",ids.includes(t.id));
      list.append(btn);
    });
    area.append(list);
  }
  function memberFields() {
    const d=draft, p=d.players[active], c=d.controls[active], box=$("Member");
    box.replaceChildren();
    const title=document.createElement("h2");
    title.textContent="编辑 "+(active+1)+" 号成员";
    const switchLife=button(p.alive?"设为阵亡":"复活",()=>change(()=>setHealth(p,p.alive?0:p.maxHp)));
    title.append(switchLife); box.append(title);
    const g=group(box);
    field(g,"name","名字",p.name,v=>p.name=v.trim()||"玩家 "+(active+1));
    field(g,"default","默认出招",c.default,v=>{c.default=v;p.isAI=v==="ai";},{items:[["manual","手动"],["ai","AI"]]});
    if(root.BoBoZanLocal) {
      const hadStrategy=c.ai?.duel!=null||c.ai?.multi!=null;
      const R=root.BoBoZanAI.router;
      let config;
      try {config=R.normalize(c.ai,B.getSettings().cfrTemperature??1);}
      catch {
        g.append(button("重置无效策略",()=>change(()=>{delete c.ai;})));
        config=null;
      }
      for(const phase of config?["multi","duel"]:[]) {
        if(d.players.length===2){
          if(phase==="multi")continue;
          if(config.duel==="same")config.duel=config.multi==="joint"?"joint":"hard";
        }
        const items=R.options(d,phase).map(id=>[id,root.BoBoZanLocal.names[id]]);
        if(!items.length&&config.multi==="hard") continue;
        if(!items.length) items.push(["hard","不适用"]);
        field(g,phase,phase==="multi"?"多人策略":"双人策略",config[phase],v=>{
          c.ai={...config,[phase]:v};
          if(phase==="multi"&&config.duel==="table"&&!hadStrategy)
            c.ai.duel="same";
        },{items});
      }
    }
    field(g,"temperature","AI 温度",c.ai?.temperature??B.getSettings().cfrTemperature??1,v=>c.ai={...c.ai,temperature:v},{min:1,max:3,step:"any"});
    field(g,"silence","沉默阈值",p.silenceThreshold,v=>p.silenceThreshold=v,{min:1,off:!d.developer && p.silenceThreshold===E.DEFAULT_SILENCE_THRESHOLD});
    field(g,"hp","生命",p.hp,v=>{p.maxHp=Math.max(v,p.maxHp);setHealth(p,v);},{max:d.developer?undefined:E.MAX_HP});
    field(g,"maxHp","生命上限",p.maxHp,v=>{p.maxHp=v;setHealth(p,Math.min(p.hp,v));},{min:1,max:d.developer?undefined:E.MAX_HP});
    field(g,"zan","攒",p.zan,v=>p.zan=v,{max:d.maxZan});
    const limited=d.ruleset==="melee" && !d.developer;
    field(g,"infinity","无限攒",p.infinity,v=>p.infinity=v,{off:limited && !p.infinity});
    for(const [key,label] of [["flaw","破绽"],["pendingFlaw","后置破绽"]]) {
      field(g,key,label,p[key],v=>{
        p[key]=v;
        if(key==="flaw") d.activatedFlaws=d.activatedFlaws.filter(a=>a.playerId!==p.id);
      },{off:limited && !p[key],max:limited?0:undefined});
    }
    field(g,"bag","背包",p.temporarySkill||"",v=>p.temporarySkill=v||null,
      {items:[["","空"],["reflect","反弹"],["haixiao","海啸"]],off:limited && !p.temporarySkill});
    const fist=p.hasFist?(p.chargedRound===d.round-1?"ready":"held"):p.fistsReceived?"used":"none";
    field(g,"fist","一拳",fist,v=>{
      p.hasFist=v==="held" || v==="ready";
      p.fistsReceived=v==="none"?0:1;
      p.chargedRound=v==="ready"?d.round-1:null;
    },{items:[["none","未获得"],["held","持拳"],["ready","已蓄力"],["used","已用过"]]});
    if(d.developer) {
      field(g,"received","累计获拳",p.fistsReceived,v=>p.fistsReceived=v,{min:p.hasFist?1:0});
      field(g,"charged","蓄力回合",p.chargedRound??-1,v=>p.chargedRound=v<0?null:v,
        {nullable:true,hint:"无",max:d.round-1,off:!p.hasFist});
    }
    if(!p.alive) {
      field(g,"deathRound","阵亡回合",p.deathRound,v=>p.deathRound=v,{min:1,max:d.round});
      field(g,"deathTier","判定轮",p.deathTier,v=>p.deathTier=v,{items:E.SPEED_TIERS.map(t=>[t.speed,t.name])});
    }
    presetFields(box,p,c);
    const problems=document.createElement("p");
    problems.className="bad"; problems.id="labProblems"; box.append(problems);
    const copy=group(box,"复制成员状态");
    const to=document.createElement("select");
    to.id="lab-copy";to.setAttribute("aria-label","复制到");
    d.players.forEach((t,i)=>{if(i!==active) to.add(new Option((i+1)+" · "+t.name,i));});
    to.add(new Option("其余全部成员","all"));
    copy.append(to,button("应用到所选",()=>change(()=>copyStats(to.value==="all"?d.players.map((_,i)=>i):[Number(to.value)]))));
    const info=document.createElement("small");
    info.textContent="保留各自的名字、控制方式、AI 参数与行动预设。";
    copy.append(info);
  }
  function render() {
    const focus=pendingPaint && screen.contains(document.activeElement) ? document.activeElement.id : "";
    pendingPaint=false;
    active=Math.min(active,draft.players.length-1);
    globalFields();memberFields();
    if(live) {
      for(const id of ["title","description","ruleset","count","view","round","maxRounds","maxZan","seed"])
        $("-"+id).disabled=true;
      if(live.locked[active]) {
        const area=$("-action").closest(".lab-fields");
        area.querySelectorAll("button,input,select").forEach(node=>node.disabled=true);
      }
    }
    const select=i=>{
      active=i;render();
      if(root.innerWidth<=920) $("Member").scrollIntoView({block:"nearest"});
    };
    B.render($("Board"),draft.players,{ruleset:draft.ruleset,round:draft.round,
      mySeat:draft.seat,activeSeat:active,onSeatClick:select,
      centerTitle:"第 "+draft.round+" 回合",centerMode:draft.view==="admin"?"管理员":"游玩视角"});
    $("Seats").replaceChildren();
    draft.players.forEach((p,i)=>{
      const c=draft.controls[i], a=c.preset?.action;
      const name=a?E.ACTIONS[a.type]?.name:c.preset?"AI 代选":c.default==="ai"?"AI":"手动";
      const btn=button((i+1)+" · "+(p.alive?name:"阵亡")+(c.preset?.locked?" 🔒":""),()=>select(i));
      btn.setAttribute("aria-pressed",i===active);
      try {F.checkPreset(draft,p,c.preset);} catch {
        btn.className="bad";
        btn.textContent+=" · 失效";
      }
      $("Seats").append(btn);
    });
    updateStatus();
    if(focus) document.getElementById(focus)?.focus({preventScroll:true});
  }
  // 临场编辑使用独立草稿。取消或离开时恢复开局编辑器及其撤销历史。
  function modify(pos,apply) {
    live={draft,active,history,future,apply,locked:pos.controls.map(c=>!!c.preset?.locked)};
    history=[];future=[];draft=F.readPosition(pos);active=draft.seat;
    screen.hidden=false;
    $("Lobby").hidden=true;
    $("Editor").hidden=false;
    $("Heading").textContent="第 "+pos.round+" 回合 · 修改局面";
    $("Start").textContent="应用并返回";
    $("Back").textContent="取消修改";
    $("Replay").hidden=$("Import").hidden=true;
    note();render();
  }
  function closeLive() {
    if(!live) return;
    ({draft,active,history,future}=live);
    live=null;
    $("Start").textContent="开始对局";
    $("Replay").hidden=$("Import").hidden=false;
    screen.hidden=true;
  }
  $("Start").onclick=()=>{
    try {
      const pos=F.readPosition(draft);
      if(root.BoBoZanLocal) pos.controls.forEach((c,i)=>{
        if(!c.ai) return;
        try {root.BoBoZanLocal.validate(pos,c.ai);}
        catch(e) {throw Error((i+1)+" 号 · "+e.message);}
      });
      if(live) {
        const apply=live.apply;
        apply(pos);
        closeLive();
      } else {
        remember(pos);persist();
        root.dispatchEvent(new CustomEvent("bobozan:teststart",{detail:pos}));
      }
    } catch(e) {note(e.message);}
  };
  $("New").onclick=()=>edit(fresh());
  $("Resume").onclick=()=>edit(draft||saved);
  $("Back").onclick=()=>{
    if(live) {
      const apply=live.apply;
      closeLive();
      apply(null);
    } else if($("Editor").hidden) document.getElementById("homeBtn").click();
    else {
      if(!issues().length) {remember(draft);persist();}
      open();
    }
  };
  $("Undo").onclick=()=>step(history,future);
  $("Redo").onclick=()=>step(future,history);
  $("Import").onclick=()=>$("File").click();
  $("Replay").onclick=()=>root.BoBoZanReplay.openUpload();
  $("File").onchange=async event=>{
    const file=event.target.files[0];
    if(!file) return;
    event.target.value="";
    try {edit(F.readPosition(await file.text()));}
    catch(error) {note("局面未载入 · "+error.message);}
  };
  function download(position) {
      const blob=new Blob([F.stringify(position)],{type:"application/json"});
      const link=document.createElement("a");
      link.href=URL.createObjectURL(blob);
      link.download="波波攒_局面_"+String(position.challenge?.title||"自定义").replace(/[^\w\u4e00-\u9fff-]/g,"_").slice(0,48)+".json";
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      remember(position);persist();
  }
  $("Export").onclick=()=>{
    try {download(draft);} catch(error) {note(error.message);}
  };
  document.addEventListener("keydown",e=>{
    if(screen.hidden || $("Editor").hidden || !(e.ctrlKey||e.metaKey) || e.altKey ||
      e.target.matches("input,textarea") || document.querySelector(".overlay:not([hidden])")) return;
    const key=e.key.toLowerCase();
    if(key==="z" || key==="y") {
      e.preventDefault();
      $(key==="y" || e.shiftKey?"Redo":"Undo").click();
    }
  });
  root.BoBoZanLab={open,modify,closeLive,download};
})(window);
