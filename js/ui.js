/*
 * 波波攒 · 页面交互（测试模式支持 2–8 人）
 */
(function () {
  "use strict";

  const Engine = window.BoBoZan;
  const Files = window.BoBoZanFiles;
  const AI = window.BoBoZanAI;
  const Skills = window.BoBoZanSkills;
  if (!Engine || !AI) {
    console.error("波波攒：引擎或 AI 未加载。");
    return;
  }

  // 2 人局优先使用训练策略表；表未加载/状态未覆盖时自动回退到原 AI。
  AI.setLevel("table");

  const temperature = document.getElementById("cfrTemperature");
  function applyTemperature() {
    AI.strategies.table.setTemperature(temperature.valueAsNumber);
    document.getElementById("cfrTempValue").value = temperature.valueAsNumber.toFixed(1);
  }
  temperature.addEventListener("input", applyTemperature);
  document.addEventListener("bobozan:temperaturechange",applyTemperature);

  const $ = function (selector) { return document.querySelector(selector); };

  const els = {
    startScreen: $("#startScreen"),
    gameScreen: $("#gameScreen"),
    roundNum: $("#roundNum"),
    phasePill: $("#phasePill"),
    arena: $("#arena"),
    logList: $("#logList"),
    logTag: $("#logTag"),
    choiceTitle: $("#choiceTitle"),
    choiceHint: $("#choiceHint"),
    choiceTag: $("#choiceTag"),
    actionGrid: $("#actionGrid"),
    targetArea: $("#targetArea"),
    selectedLine: $("#selectedLine"),
    confirmBtn: $("#confirmBtn"),
    privacyOverlay: $("#privacyOverlay"),
    privacyTitle: $("#privacyTitle"),
    privacyBtn: $("#privacyBtn"),
    revealBar: $("#revealBar"),
    revealContinueBtn: $("#revealContinueBtn"),
    endOverlay: $("#endOverlay"),
    endTitle: $("#endTitle"),
    endSub: $("#endSub"),
    endRanking: $("#endRanking"),
    endHomeBtn: $("#endHomeBtn"),
    endReplayBtn: $("#endReplayBtn"),
    endSaveBtn: $("#endSaveBtn"),
    endRestartBtn: $("#endRestartBtn"),
    rulesOverlay: $("#rulesOverlay"),
    rulesBtn: $("#rulesBtn"),
    rulesCloseBtn: $("#rulesCloseBtn"),
    restartBtn: $("#restartBtn"),
    saveBtn: $("#saveBtn"),
    homeBtn: $("#homeBtn")
  };

  const MODE_CONFIG = {
    ai: { players: [{ name: "你" }, { name: "电脑" }], aiSeats: [1] },
    hotseat: { players: [{ name: "玩家 1" }, { name: "玩家 2" }], aiSeats: [] },
    ai3: { players: [{ name: "你" }, { name: "电脑A" }, { name: "电脑B" }], aiSeats: [1, 2] },
    hotseat3: { players: [{ name: "玩家 1" }, { name: "玩家 2" }, { name: "玩家 3" }], aiSeats: [] },
    hotseat4: { players: [{ name: "玩家 1" }, { name: "玩家 2" }, { name: "玩家 3" }, { name: "玩家 4" }], aiSeats: [] }
  };

  let game = null;
  let replayInitial = null;
  let replaySnapshots = [];
  let mode = "ai";
  let lastMode = "ai";
  let aiSeats = [];
  const Local=window.BoBoZanLocal;
  let multiConfig,localSetup,roundAI,generation=0;
  const explicit=c=>c?.multi!=null||c?.duel!=null;
  function invalidateAI() {
    generation++;
    Local?.stop();
    $("#testControls").inert=false;
    roundAI=null;
  }
  let chooser = 0;
  let pending = [];
  let displayedOptions = [];
  let selectedOption = null;
  let selectedTarget = null;
  let selectedTargets = [];
  let busy = false;
  let aiTimer = null;

  /* ------------------------------------------------------------------ *
   * 基础工具
   * ------------------------------------------------------------------ */

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[ch];
    });
  }

  function skillNameHtml(type, name) {
    return escapeHtml(name) + skillEmojiHtml(type);
  }

  function skillEmojiHtml(type) {
    const emoji = Skills.getSkill(type).emoji;
    return emoji ? ' <span class="skill-emoji" aria-hidden="true">' + escapeHtml(emoji) + "</span>" : "";
  }

  function skillNameText(type, name) {
    const emoji = Skills.getSkill(type).emoji;
    return name + (emoji ? " " + emoji : "");
  }

  function playerName(id) {
    const p = game && Engine.getPlayer(game, id);
    return p ? p.name : id;
  }

  function isAiSeat(index) {
    return aiSeats.indexOf(index) >= 0;
  }

  function phaseText() {
    if (!game) return "等待开始";
    if (game.phase === "gameover") return "对局结束";
    if (game.phase === "resolved") return "结算完成";
    if (game.phase === "choosing") return "选择操作";
    return "等待开始";
  }

  function hideOverlays() {
    els.privacyOverlay.hidden = true;
    window.BoBoZanMotion?.stop(els.revealBar);
    els.revealBar.hidden = true;
    els.endOverlay.hidden = true;
    els.rulesOverlay.hidden = true;
  }

  function clearSelection() {
    delete els.actionGrid.dataset.invalid;
    selectedOption = null;
    selectedTarget = null;
    selectedTargets = [];
  }

  /* ------------------------------------------------------------------ *
   * 开局 / 首页
   * ------------------------------------------------------------------ */

  let test=null;
  const lab=window.BoBoZanLab;
  function testError(error) {
    $("#testStatus").textContent=error.message;
    $("#testStatus").classList.add("bad");
  }

  // 分支只在本次测试中驻留。切换保留原会话，回退则独立复制历史前缀。
  const branches=[];
  const replaySources=[];
  function takeOverReplay(source,round,options,official) {
    // 先完整建立会话。失败时保留当前对局和播放器。
    const session=window.BoBoZanTestSession.takeover(source,round,options,official);
    session.controls.forEach((c,i)=>{
      if(!explicit(c.ai)) return;
      try {Local.validate(session.state,c.ai);}
      catch(e) {throw Error((i+1)+" 号 · "+e.message);}
    });
    let index=replaySources.indexOf(source);
    if(index<0) index=replaySources.push(source)-1;
    branches.push({session,imported:true,from:"复盘 "+(index+1)+" · 第 "+round+" 回合"});
    activateBranch(branches.length-1);
  }
  let activeBranch=0;
  const branchName=i=>branches[0]?.imported?"分支 "+(i+1):i===0?"原对局":"分支 "+i;
  function startTest(input) {
    const session=new window.BoBoZanTestSession(input);
    branches.length=replaySources.length=0;
    branches.push({session,from:"初始局面"});
    activateBranch(0);
  }
  function forkTest(round,seed) {
    const session=test.fork(round,seed);
    const from=branchName(activeBranch)+" · "+(round==null?"初始局面":"第 "+round+" 回合");
    branches.push({session,from});
    activateBranch(branches.length-1);
  }
  function activateBranch(i) {
    invalidateAI();
    if(test && game.phase==="choosing") {
      branches[activeBranch].selection={selectedOption,selectedTarget,selectedTargets:selectedTargets.slice()};
    }
    activeBranch=i;
    test=branches[i].session;
    if(test.state.phase==="resolved") test.next();
    game=test.state;
    mode=lastMode="test";
    aiSeats=[];
    replayInitial=test.setup.players;
    replaySnapshots=test.snapshots;
    chooser=test.seat;
    pending=[];
    busy=false;
    hideOverlays();
    clearSelection();
    const draft=branches[i].selection;
    if(draft) {
      selectedOption=draft.selectedOption;
      selectedTarget=draft.selectedTarget;
      selectedTargets=draft.selectedTargets.slice();
    }
    $("#testScreen").hidden=els.startScreen.hidden=true;
    els.gameScreen.hidden=els.restartBtn.hidden=els.saveBtn.hidden=false;
    els.gameScreen.classList.add("test-playing");
    $("#endBranches").hidden=false;
    renderAll();
    if(game.phase==="gameover") showEnd();
    window.scrollTo(0,0);
  }
  function restart() {
    if(test) forkTest(null);
    else {invalidateAI();startGame(lastMode);}
  }
  function branchArchive(i) {
    const {session,from}=branches[i];
    return {...session.match(),branch:{name:branchName(i),from}};
  }
  function archive() {
    return test ? branchArchive(activeBranch) : Files.match(game,replayInitial,replaySnapshots,{setup:localSetup});
  }
  function bindBranches(download) {
    const dialog=$("#branchDialog"),round=$("#branchRound"),seedMode=$("#branchSeedMode");
    const seed=$("#branchSeed"),create=$("#branchCreate");
    function refresh() {
      const custom=seedMode.value==="custom";
      $("#branchSeedField").hidden=!custom;
      create.disabled=custom && !seed.value.trim();
      const index=test.snapshots.findIndex(s=>s.round===Number(round.value));
      const origin=index<0?test.seed:test.checkpoints[index].seed;
      $("#branchHint").textContent=(seedMode.value==="same"?"沿用种子 "+origin+"。":"")+
        (index<0?"恢复最初导入或创建的局面。":"保留此前历史和本轮状态修改，重新选招。原有预设继续有效。");
    }
    function open() {
      $("#branchCurrent").textContent=branchName(activeBranch)+" · 第 "+game.round+" 回合 · 种子 "+test.seed;
      round.replaceChildren();
      for(let i=test.snapshots.length-1;i>=0;i--) {
        const n=test.snapshots[i].round;
        round.add(new Option((i===test.snapshots.length-1?"重试最近一回合 · ":"")+"第 "+n+" 回合",String(n)));
      }
      round.add(new Option("初始局面 · 第 "+test.setup.round+" 回合",""));
      seedMode.value="same";
      seed.value="";
      refresh();
      const list=$("#branchList");
      list.replaceChildren();
      replaySources.forEach((source,i)=>{
        const row=document.createElement("div"),body=document.createElement("div");
        const title=document.createElement("strong"),desc=document.createElement("small");
        const view=document.createElement("button"),save=document.createElement("button");
        row.className="test-row";
        title.textContent="复盘 "+(i+1)+" · 只读";
        desc.textContent="第 "+source.initialRound+" 至 "+source.round+" 回合 · 原始存档";
        body.append(title,desc);
        view.className=save.className="ghost-btn";
        view.textContent="查看";
        view.onclick=()=>{dialog.close();window.BoBoZanReplay.open(source,true);};
        save.textContent="导出";
        save.onclick=()=>download(null,source);
        row.append(body,view,save);
        list.append(row);
      });
      branches.forEach(({session,from},i)=>{
        const row=document.createElement("div"),body=document.createElement("div");
        const title=document.createElement("strong"),desc=document.createElement("small");
        const select=document.createElement("button"),save=document.createElement("button");
        row.className="test-row";
        title.textContent=branchName(i)+" · 第 "+session.state.round+" 回合"+(session.state.phase==="gameover"?" · 已结束":"");
        desc.textContent=from+" · 种子 "+session.seed;
        body.append(title,desc);
        select.disabled=i===activeBranch;
        select.textContent=select.disabled?"当前":"切换";
        select.className=save.className="ghost-btn";
        select.onclick=()=>{dialog.close();activateBranch(i);};
        save.textContent="导出";
        save.onclick=()=>download(i);
        row.append(body,select,save);
        list.append(row);
      });
      dialog.showModal();
    }
    $("#testHistory").onclick=$("#endBranches").onclick=open;
    $("#branchClose").onclick=()=>dialog.close();
    round.onchange=seedMode.onchange=seed.oninput=refresh;
    create.onclick=()=>{
      const nextSeed=seedMode.value==="same"?undefined:seedMode.value==="new"?
        window.BoBoZanTestSession.newSeed():seed.value.trim();
      dialog.close();
      forkTest(round.value?Number(round.value):null,nextSeed);
    };
    window.addEventListener("beforeunload",e=>{
      if(test && (replaySources.length || branches.length>1 || game.history.length)) {
        e.preventDefault();
        e.returnValue=true;
      }
    });
  }
  function changeSeat(i,view=test.view) {
    test.setView(view,i);
    chooser=i;
    clearSelection();
    renderAll();
  }
  function testLabel(i) {
    const d=test.decision(i);
    if(!game.players[i].alive) return "阵亡";
    if(!d) return "未决定";
    const lock=d.locked?"锁定 · ":"";
    if(d.source==="ai") return lock+"AI 托管";
    const a=d.action;
    const ids=a.targets || (a.target?[a.target]:[]);
    const names=ids.map(id=>game.players.findIndex(p=>p.id===id)+1);
    return lock+"已定 · "+Engine.ACTIONS[a.type].name+(names.length?" → "+names.join("、"):"");
  }
  function renderGoal(node) {
    const report=test?.report();
    node.hidden=!report;
    node.textContent=report?report.title+"　"+report.summary:"";
  }
  function renderTest() {
    renderGoal($("#testGoal"));
    const admin=test.admin, p=test.current, own=test.decision(chooser);
    $("#testControls").hidden=false;
    $("#testTitle").textContent=(branches.length>1 || replaySources.length?branchName(activeBranch)+" · ":"")+(test.setup.challenge?.title || "测试对局")+" · "+(admin?"管理员":"游玩视角");
    $("#testView").textContent=admin?"以本席游玩":"切换管理员";
    $("#testView").disabled=admin && !p.alive;
    $("#testInspect").hidden=!admin;
    $("#testEdit").hidden=$("#testAI").hidden=$("#testAll").hidden=!admin;
    const prefs=BoBoZanBoard.getSettings();
    const reserved=BoBoZanHotkeys.desktop() && ["skillModifier","confirmModifier"].some(key=>
      prefs[key]==="custom" && prefs[key+"Key"]==="Slash");
    $("#testAI").textContent=reserved || !BoBoZanHotkeys.desktop()?"本席托管":"本席托管 /";
    $("#testAI").title=reserved?"斜杠键已用作组合键，请点击此处托管":"仅本回合由 AI 代选";
    $("#testAI").disabled=!p.alive || !!own?.locked;
    $("#testAll").disabled=!game.players.some((player,i)=>player.alive && !test.decision(i)?.locked);
    $("#testSeats").hidden=!admin;
    $("#testSeats").replaceChildren();
    if(admin) game.players.forEach((player,i)=>{
      const btn=document.createElement("button");
      btn.type="button";
      btn.dataset.seat=i;
      btn.textContent=(i+1)+" "+player.name+" · "+testLabel(i);
      btn.setAttribute("aria-pressed",i===chooser);
      btn.classList.toggle("undecided",player.alive && !test.decision(i));
      btn.onclick=()=>changeSeat(i);
      $("#testSeats").append(btn);
    });
    if(admin) {
      const strip=$("#testSeats"), current=strip.children[chooser];
      if(strip.scrollWidth>strip.clientWidth)
        strip.scrollLeft=current.offsetLeft-strip.firstElementChild.offsetLeft-(strip.clientWidth-current.offsetWidth)/2;
    }
    const count=game.players.filter((x,i)=>x.alive && !test.decision(i)).length;
    const status=$("#testStatus");
    status.classList.remove("bad");
    status.textContent=admin ? (selectedOption?"确认当前选择或按 Esc 取消":
      count?"还有 "+count+" 席未决定":"全部就绪") :
      (chooser+1)+" 号 · "+p.name+" · "+testLabel(chooser);
    $("#testSettle").hidden=!admin && p.alive && !own;
    $("#testSettle").disabled=!test.ready || !!selectedOption;
    $("#testSettle").textContent=admin?"本回合结算":p.alive?"按预设出招":"继续观战";
    els.choiceTitle.textContent=(chooser+1)+" 号 · "+p.name;
    els.choiceTag.textContent=testLabel(chooser);
    if(!p.alive || own?.locked) {
      displayedOptions=[];
      els.actionGrid.replaceChildren();
      els.targetArea.hidden=true;
      els.confirmBtn.disabled=true;
      els.selectedLine.textContent=testLabel(chooser);
      els.choiceHint.textContent=!p.alive?"本席已阵亡，可切换席位或在修改局面中复活。":"本回合行动已锁定。";
      if(!p.alive && !admin) BoBoZanPicker.watch(els.actionGrid,game.players,chooser,{
        leave:showStart,waiting:"点击「继续观战」推进其余成员的回合"
      });
      return false;
    }
    return true;
  }
  function useAI(all=false) {
    if(busy || !test?.admin || game.phase!=="choosing") return;
    if(all) test.delegateAll();
    else test.submit(null);
    clearSelection();
    renderAll();
  }
  // 无显式策略的旧测试局才需要 training/models，正式对局只使用 Worker 的模型。
  const legacyLoads=new Map();
  function legacyTable(){
    if(!Local||game.players.filter(p=>p.alive).length!==2)return;
    const mode=game.ruleset,table=AI.strategies.table;
    if(table.isReady(mode))return;
    if(!legacyLoads.has(mode))legacyLoads.set(mode,table.loadFromUrl("training/models/"+table.filenames[mode],mode));
    return legacyLoads.get(mode);
  }
  async function settleTest() {
    if(!test?.ready || selectedOption || busy) return;
    const token=generation;
    try {
      let rows;
      const seats=test.controls.map((c,i)=>explicit(c.ai)&&test.decision(i)?.source==="ai"?
        AI.router.normalize(c.ai,temperature.valueAsNumber):null);
      const legacy=test.controls.some((c,i)=>!explicit(c.ai)&&test.decision(i)?.source==="ai")&&legacyTable();
      if(seats.some(Boolean)||legacy) {
        busy=true;
        $("#testControls").inert=true;
        renderAll();
        if(legacy)await legacy;
        if(token!==generation) return;
        if(seats.some(Boolean))rows=await Local.decide(game,seats,test.seed,false,test.setup.randomProtocol);
        if(token!==generation) return;
        busy=false;
        $("#testControls").inert=false;
      }
      const snap=test.settle((state,id,t,rng)=>{
        const decision=rows?.find(r=>r?.id===id);
        if(decision) return decision.action;
        try {
          AI.strategies.table.setTemperature(t??temperature.valueAsNumber);
          return AI.choose(state,id,rng);
        } finally {AI.strategies.table.setTemperature(temperature.valueAsNumber);}
      });
      if(rows) snap.ai=Local.trace(rows);
      game=test.state;
      clearSelection();
      $("#testControls").inert=true;
      playResult(snap.before);
    } catch(e) {
      if(token!==generation) return;
      busy=false;
      $("#testControls").inert=false;
      renderAll();
      testError(e);
    }
  }
  function bindInspector() {
    const dialog=$("#aiDialog"),seat=$("#aiSeat"),temp=$("#aiTemp"),apply=$("#aiApply");
    const names={table:"双人策略表",search:"双人前瞻搜索",heuristic:"启发式加权",
      multiplayer:"多人同步出招模拟"};
    const percent=q=>q>0 && q<.00005?"<0.01%":(100*q).toFixed(2)+"%";
    let inspection=0;
    async function refresh(reset) {
      const ticket=++inspection;
      const i=Number(seat.value),control=test.controls[i],p=game.players[i];
      const current=control.ai?.temperature??temperature.valueAsNumber;
      if(reset) temp.value=current;
      const value=temp.valueAsNumber;
      $("#aiTempValue").textContent=value.toFixed(1);
      let result;
      if(explicit(control.ai)){
        apply.disabled=true;
        $("#aiRows").replaceChildren();
        $("#aiSource").textContent="计算中…";
        try {
          const seats=test.controls.map((c,j)=>i===j?{...c.ai,temperature:value}:null);
          if(ticket!==inspection||!test) return;
          result=(await Local.decide(game,seats,test.seed,true,test.setup.randomProtocol))[i];
          if(ticket!==inspection) return;
        } catch(e) {
          if(ticket===inspection) $("#aiSource").textContent=e.message;
          return;
        }
      } else {
        const legacy=legacyTable();
        if(legacy)await legacy;
        if(ticket!==inspection||!test)return;
        result=AI.inspect(game,p.id,value);
      }
      const hit=result.strategy==="table";
      const selected=test.decision(i)?.source==="ai";
      $("#aiTitle").textContent="第 "+game.round+" 回合 · AI 决策";
      $("#aiSource").textContent=[hit?"命中策略表":result.policy&&result.policy!=="table"?"":"未命中",result.source,result.reason,names[result.strategy]||Local?.names[result.strategy]].filter(Boolean).join(" · ");
      $("#aiHint").textContent=(selected?"本席已交给 AI。":"本席为手动出招，以下为交给 AI 时的策略。")+
        (hit?"对比原始概率和试算概率。":"此算法不使用查表温度。")+
        (result.rows.length?result.rows[0].label?"按技能和目标显示。":"按技能显示，目标另行决定。":"搜索依赖随机模拟，没有固定概率向量。");
      temp.disabled=!hit;
      apply.disabled=!hit || current===value;
      $("#aiStatus").textContent="本席温度 "+current.toFixed(1)+" · 仅结算时抽取行动";
      const rows=$("#aiRows");
      rows.replaceChildren();
      for(const {opt,base,prob,label:actionLabel} of result.rows.slice().sort((a,b)=>b.prob-a.prob)) {
        const row=document.createElement("div"),bar=document.createElement("progress");
        const label=document.createElement("span"),num=document.createElement("b");
        label.textContent=actionLabel|| (opt.dual?"双枪":opt.type==="useTemporary"?"背包 · "+Skills.getSkill(p.temporarySkill).name:opt.name);
        bar.value=prob;bar.max=1;
        num.textContent=(base==null?"":percent(base)+" → ")+percent(prob);
        row.append(label,bar,num);rows.append(row);
      }
    }
    $("#testInspect").onclick=()=>{
      if(!test?.admin || game.phase!=="choosing") return;
      seat.replaceChildren();
      game.players.forEach((p,i)=>{if(p.alive) seat.add(new Option((i+1)+" · "+p.name,i));});
      if(test.current.alive) seat.value=chooser;
      refresh(true);
      dialog.showModal();
    };
    $("#aiClose").onclick=()=>dialog.close();
    seat.onchange=()=>refresh(true);
    temp.oninput=()=>refresh(false);
    apply.onclick=()=>{
      const c=test.controls[Number(seat.value)];
      c.ai={...c.ai,temperature:temp.valueAsNumber};
      refresh(true);
    };
    document.addEventListener("bobozan:tableloaded",()=>{if(dialog.open) refresh(true);});
  }
  function bindTest() {
    bindInspector();
    window.addEventListener("bobozan:teststart",event=>startTest(event.detail));
    $("#testView").onclick=()=>changeSeat(chooser,test.admin?"play":"admin");
    $("#testAI").onclick=()=>useAI();
    $("#testAll").onclick=()=>useAI(true);
    $("#testSettle").onclick=settleTest;
    $("#testReturn").onclick=()=>{
      if(showStart()) lab.open();
    };
    $("#testExport").onclick=()=>{
      try {lab.download(test.position());} catch(e) {testError(e);}
    };
    $("#testEdit").onclick=()=>{
      try {
        lab.modify(test.position(),pos=>{
          if(pos) {
            test.apply(pos);
            chooser=test.seat;
            clearSelection();
          }
          els.gameScreen.hidden=els.restartBtn.hidden=els.saveBtn.hidden=false;
          renderAll();
          window.scrollTo(0,0);
        });
        els.gameScreen.hidden=els.restartBtn.hidden=els.saveBtn.hidden=true;
        window.scrollTo(0,0);
      } catch(e) {testError(e);}
    };
  }

  function showStart() {
    if(test && (replaySources.length || branches.length>1 || game.history.length) &&
      !confirm("离开将清除本次测试的 "+(branches.length+replaySources.length)+" 份对局。请先在「回退与分支」中导出需要的记录。确认离开？")) return false;
    invalidateAI();
    branches.length=replaySources.length=0;
    $("#endBranches").hidden=true;
    lab?.closeLive();
    test=null;
    $("#testControls").hidden=true;
    els.gameScreen.classList.remove("test-playing");
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
    game = null;
    busy = false;
    pending = [];
    clearSelection();
    hideOverlays();
    $("#testScreen").hidden = true;
    els.startScreen.hidden = false;
    els.gameScreen.hidden = true;
    els.restartBtn.hidden = true;
    els.saveBtn.hidden = true;
    els.actionGrid.innerHTML = "";
    els.targetArea.hidden = true;
    els.confirmBtn.disabled = true;
    els.selectedLine.textContent = "尚未选择操作";
    els.arena.innerHTML = "";
    els.logList.innerHTML = '<div class="empty-log">出招后，这里会显示每一步结算。</div>';
    window.scrollTo({ top: 0, behavior: "smooth" });
    return true;
  }

  function startGame(nextMode,settings=multiConfig) {
    generation++;
    roundAI=localSetup=null;
    if(nextMode==="aiMulti"||nextMode==="ai"&&settings) {
      multiConfig=settings;
      MODE_CONFIG[nextMode]={
        players:settings.seats.map((_,i)=>({name:i?"电脑 "+(i+1):"你"})),
        aiSeats:settings.seats.map((_,i)=>i).slice(1)
      };
    }
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
    const config = MODE_CONFIG[nextMode];
    if (!config) return;

    mode = nextMode;
    lastMode = nextMode;
    aiSeats = config.aiSeats.slice();

    const players = config.players.map(function (cfg, index) {
      return {
        id: "p" + (index + 1),
        name: cfg.name,
        isAI: isAiSeat(index)
      };
    });

    replayInitial = null;
    replaySnapshots = [];
    game = Engine.createGame({
      mode: nextMode,
      ruleset: (nextMode==="aiMulti"||nextMode==="ai"&&settings)?settings.ruleset:document.getElementById("ruleset").value,
      players: players
    });
    if(nextMode==="aiMulti"||nextMode==="ai"&&settings) {
      const seed=crypto.getRandomValues(new Uint32Array(4)).join("-");
      const controls=settings.seats.map(ai=>ai?{default:"ai",ai,preset:null}:{default:"manual",preset:null});
      localSetup=Files.position(game,{seed,controls});
      localSetup.randomProtocol=crypto.subtle?"match-v1":"local-v1";
    }
    replayInitial = game.players.map(function (p) { return Object.assign({}, p); });
    chooser = 0;
    pending = new Array(players.length).fill(null);
    busy = false;
    clearSelection();
    hideOverlays();

    els.startScreen.hidden = true;
    els.gameScreen.hidden = false;
    els.restartBtn.hidden = false;
    els.saveBtn.hidden = false;
    els.logList.innerHTML = '<div class="empty-log">出招后，这里会显示每一步结算。</div>';

    beginSelectionPhase();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* 进入一个新的选择阶段：跳过阵亡玩家；若没有存活人类，则由 AI 自动打完 */
  function beginSelectionPhase() {
    if (!game || game.phase !== "choosing") return;
    const n = game.players.length;

    for (let i = 0; i < n; i++) {
      if (!game.players[i].alive && !pending[i]) pending[i] = { type: "noop" };
    }

    const firstHuman = game.players.findIndex(function (p, i) {
      return p.alive && !isAiSeat(i);
    });

    if (firstHuman >= 0) {
      chooser = firstHuman;
      busy = false;
      renderAll();
      return;
    }

    // 人类已全部阵亡（例如 1 人 + 2 电脑的混战），剩余电脑自动对局
    runAllAiSeats();
  }

  async function runConfigured() {
    const token=generation;
    busy=true;
    renderAll();
    try {
      const rows=await Local.decide(game,multiConfig.seats,localSetup.seed,false,localSetup.randomProtocol);
      if(token!==generation) return;
      rows.forEach((r,i)=>{if(r) pending[i]=r.action;});
      roundAI=Local.trace(rows);
      resolveNow();
    } catch(e) {
      if(token!==generation) return;
      busy=false;
      renderAll();
      if(window.confirm("电脑决策失败 · "+e.message+"。重新尝试本回合？")) {
        runConfigured();
      } else showStart();
    }
  }

  function runAllAiSeats() {
    if(localSetup) return runConfigured();
    const seats = [];
    game.players.forEach(function (p, i) {
      if (p.alive && isAiSeat(i) && !pending[i]) seats.push(i);
    });
    if (!seats.length) {
      resolveNow();
      return;
    }

    busy = true;
    let idx = 0;
    const step = function () {
      if (idx >= seats.length) {
        resolveNow();
        return;
      }
      const seat = seats[idx++];
      pending[seat] = AI.choose(game, game.players[seat].id);
      renderAll();
      aiTimer = setTimeout(step, 320);
    };
    step();
  }

  /* ------------------------------------------------------------------ *
   * 渲染
   * ------------------------------------------------------------------ */

  function renderAll() {
    if (!game || !els.revealBar.hidden) return;
    $("#pastRounds").disabled=!replaySnapshots.length || busy;
    els.gameScreen.classList.toggle("duel-layout", !test && game.players.length === 2);
    $("#testControls").inert=false;
    $("#testControls").hidden=!test || game.phase!=="choosing";
    els.roundNum.textContent = "第 " + game.round + " 回合";
    els.phasePill.textContent = phaseText();
    renderArena();
    renderLog();
    renderChoice();
  }

  function arenaHistory(seat) {
    const p = game.players[seat];
    const rows = [];
    game.history.slice(-5).forEach(function (round) {
      const action = (round.actions || []).find(function (a) { return a.playerId === p.id; });
      if (!action) return;
      let target = "";
      if (action.targets && action.targets.length) target = " → " + action.targets.map(playerName).join("、");
      else if (action.target) target = " → " + playerName(action.target);
      else if (action.category === "defense") target = " → 自身";
      else if (action.type === "selfdestruct") target = " → 邻位";
      rows.push('<div class="history-row"><b>第' + round.round + "回合</b> " +
        skillNameHtml(action.type, action.name) + escapeHtml(target) + "</div>");
    });
    if (!rows.length) rows.push('<div class="history-row muted">还没有历史出招。</div>');
    return '<div class="history-title">' + escapeHtml(p.name) + " · 最近出招</div>" + rows.join("");
  }

  function actionTargetIds(action) {
    if (!action) return [];
    if (action.targets && action.targets.length) return action.targets.slice();
    return action.target ? [action.target] : [];
  }

  /* “吸”只持续本回合；这里从上一回合动作推导，给演示画面保留可见结果。 */
  function latestAbsorbedSkills(playerId) {
    if (!game || !game.history.length) return [];
    const round = game.history[game.history.length - 1];
    const myAction = (round.actions || []).find(function (action) {
      return action.playerId === playerId;
    });
    if (!myAction || myAction.type !== "absorb" || !myAction.target) return [];

    const targetId = myAction.target;
    const names = [];
    const ownAbsorbable = new Set(["dian", "qiang", "fireball", "selfdestruct"]);
    const inboundAttacks = new Set(["dian", "qiang", "fireball"]);
    const targetAction = (round.actions || []).find(function (action) {
      return action.playerId === targetId;
    });

    if (targetAction && ownAbsorbable.has(targetAction.type)) {
      names.push(skillNameText(targetAction.type, targetAction.name));
    }
    (round.actions || []).forEach(function (action) {
      if (action.playerId === playerId || action.playerId === targetId) return;
      if (!inboundAttacks.has(action.type)) return;
      if (actionTargetIds(action).indexOf(targetId) >= 0) names.push(skillNameText(action.type, action.name));
    });

    return names.filter(function (name, index) {
      return names.indexOf(name) === index;
    });
  }

  function renderArena() {
    const p = game.players[chooser];
    let centerMode = "选择技能：单击或按 " + BoBoZanHotkeys.modifierLabel("skillModifier") + "技能键";
    let centerHint = BoBoZanHotkeys.modifierLabel("confirmModifier") + "Enter 确认 / Esc 取消";
    if (selectedOption && selectedOption.needsTarget) {
      centerMode = "选择目标：点击头像或按数字键";
      centerHint = "已选「" + skillNameText(selectedOption.type, selectedOption.name) + "」 · Esc 取消";
    }
    if(test?.admin && !selectedOption?.needsTarget) {
      centerMode="点击头像切换操控席";
      centerHint="AI 在本回合结算时出招";
    }
    if (!p || !p.alive) {centerMode="观战中";centerHint = "等待其他玩家出招";}

    BoBoZanBoard.render(els.arena, game.players, {
      round: game.round,
      ruleset: game.ruleset,
      mySeat: chooser,
      activeSeat: chooser,
      option: selectedOption,
      selectedTarget: selectedTarget,
      selectedTargets: selectedTargets,
      centerMode: centerMode,
      centerHint: centerHint,
      history: arenaHistory,
      absorbedSkills: latestAbsorbedSkills,
      onSeatClick: function (seat) {
        if (!game || game.phase !== "choosing" || busy) return;
        if(test?.admin && !selectedOption?.needsTarget) return changeSeat(seat);
        const me = game.players[chooser];
        if (!me || !me.alive) return;
        const target = game.players[seat];
        if (!target || !target.alive || target.id === me.id) return;

        if (!selectedOption || !selectedOption.needsTarget) {
          els.choiceHint.textContent = "先选择一个需要目标的技能，再点击头像。";
          return;
        }
        pickTarget(target.id);
        renderChoice();
        renderArena();
      }
    });
  }

  function logLines(lines) {
    if (!lines || !lines.length) {
      return '<div class="empty-log">本回合没有产生效果。</div>';
    }
    return lines.map(function (line) {
      return '<div class="log-line kind-' + escapeHtml(line.kind || "info") + '">' + escapeHtml(line.text) + "</div>";
    }).join("");
  }

  function renderLog() {
    if (!game) return;
    if (!game.history.length) {
      els.logList.innerHTML = '<div class="empty-log">出招后，这里会显示每一步结算。</div>';
      els.logTag.textContent = "等待出招";
      return;
    }
    els.logList.innerHTML = game.history.map(function (round) {
      const actions = round.actions.map(function (a) { return a.name; }).join(" / ");
      return '<div class="log-round">' +
        '<div class="log-round-head">' +
          "<span>第 " + round.round + " 回合</span>" +
          '<span class="log-round-actions">' + escapeHtml(actions) + "</span>" +
        "</div>" +
        logLines(round.log) +
      "</div>";
    }).join("");
    els.logTag.textContent = game.phase === "gameover"
      ? "对局结束"
      : "共 " + game.history.length + " 回合";
    els.logList.scrollTop = els.logList.scrollHeight;
  }

  /* ------------------------------------------------------------------ *
   * 操作面板
   * ------------------------------------------------------------------ */

  function optionKey(opt) {
    return opt ? opt.type + (opt.dual ? ":dual" : "") : "";
  }

  function watchRound() {
    if (!game || game.phase==="gameover" || !aiSeats.length || game.players[0].alive) return;
    els.confirmBtn.disabled=true;
    BoBoZanPicker.watch(els.actionGrid,game.players,0,{
      leave:showStart,waiting:els.revealBar.hidden?"电脑正在出招":"点击继续观看下一回合"
    });
  }

  function renderChoice() {
    if (!game || !els.revealBar.hidden) return;

    els.actionGrid.closest(".choice-panel").classList.remove("watching");
    if(game.phase!=="gameover" && aiSeats.length && !game.players[0].alive) return watchRound();
    if (game.phase !== "choosing") {
      els.choiceTitle.textContent = game.phase === "gameover" ? "对局结束" : "等待下一回合";
      els.choiceHint.textContent = game.phase === "gameover"
        ? "本局已经结束，可以返回首页或再来一局。"
        : "上一回合已经结算，点击继续进入下一回合。";
      els.choiceTag.textContent = phaseText();
      els.actionGrid.innerHTML = "";
      els.targetArea.hidden = true;
      els.selectedLine.textContent = "—";
      els.confirmBtn.disabled = true;
      return;
    }

    els.actionGrid.inert = busy;
    if (busy) {
      els.choiceTitle.textContent = "出招收集中";
      els.choiceHint.textContent = aiSeats.length
        ? "电脑正在思考，请稍候。"
        : "请把设备交给下一位玩家。";
      els.choiceTag.textContent = "等待结算";
      els.actionGrid.inert = true;
      els.targetArea.hidden = true;
      els.selectedLine.textContent = "—";
      els.confirmBtn.disabled = true;
      return;
    }

    const p = game.players[chooser];
    if(test && !renderTest()) return;
    if (!p || !p.alive) return;

    if(!test) els.choiceTitle.textContent = mode === "ai" || mode === "ai3" || mode === "aiMulti"
      ? "你的回合"
      : "玩家 " + (chooser + 1) + "，请秘密选择";
    if(!test) els.choiceTag.textContent = aiSeats.length ? "VS 电脑" : "秘密选择";
    if(!test&&mode==="ai"&&localSetup){
      const route=AI.router.resolve(game,multiConfig.seats[1]);
      els.choiceTag.textContent=Local.names[route.policy==="table"?route.config.duel:route.policy]||"VS 电脑";
    }
    els.choiceHint.textContent = p.flaw > 0
      ? "你处于破绽：本回合只能自爆或无行动。"
      : BoBoZanHotkeys.desktop()
        ? BoBoZanHotkeys.modifierLabel("skillModifier") + "技能键或方向键选招 · 数字选人 · Esc 取消 · " +
          BoBoZanHotkeys.modifierLabel("confirmModifier") + "Enter 确认"
        : "点击技能，需要目标时再选择玩家。";

    displayedOptions = BoBoZanPicker.optionsFor(game,p);
    const legal = displayedOptions.filter(opt=>!opt.disabled);

    if (selectedOption && !legal.some(function (opt) {
      return optionKey(opt) === optionKey(selectedOption);
    })) {
      clearSelection();
    }

    BoBoZanPicker.render(els.actionGrid, displayedOptions, p, selectedOption,
      game.ruleset === "melee", opt => selectOption(opt, p));

    if (els.actionGrid.dataset.invalid) {
      els.choiceHint.textContent = "预选位置不可用，换招后再确认";
    }
    renderTargetArea(p);

    if (!selectedOption) {
      els.selectedLine.textContent = "尚未选择操作";
    } else {
      let line = "已选：" + skillNameText(selectedOption.type, selectedOption.name) +
        (selectedOption.cost === 0 ? " · 免费" : " · " + selectedOption.cost + " 攒");
      if (selectedOption.needsTwoTargets) {
        line += selectedTargets.length
          ? " · 目标 " + selectedTargets.map(playerName).join("、")
          : " · 还需选择两名目标";
      } else if (selectedOption.needsTarget) {
        line += selectedTarget ? " · 目标 " + playerName(selectedTarget) : " · 还需选择目标";
      }
      els.selectedLine.textContent = line;
    }

    const targetReady = !selectedOption ? false
      : selectedOption.needsTwoTargets ? selectedTargets.length === 2
      : selectedOption.needsTarget ? !!selectedTarget
      : true;
    els.confirmBtn.disabled = !selectedOption || !targetReady;
  }

  function pickTarget(id) {
    if (selectedOption.type!=="qiang") {
      selectedTarget=id;
      return;
    }
    const ids=selectedTarget ? [selectedTarget] : selectedTargets;
    const gun=BoBoZanPicker.gunTargets(displayedOptions,ids,id);
    selectedOption=gun.option;
    selectedTarget=gun.option.dual ? null : gun.targets[0] || null;
    selectedTargets=gun.option.dual ? gun.targets : [];
  }

  function renderTargetArea(p) {
    if (!selectedOption || !selectedOption.needsTarget) {
      els.targetArea.hidden = true;
      return;
    }

    const others = game.players.filter(function (x) {
      return x.alive && x.id !== p.id;
    });
    if (!others.length) {
      els.targetArea.hidden = true;
      return;
    }

    if (!selectedOption.needsTwoTargets && others.length === 1 && selectedTarget) {
      selectedTarget = others[0].id;
      els.targetArea.hidden = true;
      return;
    }

    const multi = selectedOption.needsTwoTargets;
    const canAdd = selectedOption.type==="qiang" && displayedOptions.some(o=>o.dual && !o.disabled);
    els.targetArea.hidden = false;
    els.targetArea.innerHTML =
      '<div class="target-label">' + (canAdd ? "选择一至两名目标 · 再选取消" : "选择目标") + "</div>" +
      '<div class="target-list">' +
        others.map(function (t) {
          const isSelected = multi
            ? selectedTargets.indexOf(t.id) >= 0
            : selectedTarget === t.id;
          return '<button type="button" class="target-btn' + (isSelected ? " is-selected" : "") + '" data-target="' + escapeHtml(t.id) + '"><span class="target-key">' + (game.players.indexOf(t) + 1) + "</span>" + escapeHtml(t.name) + "</button>";
        }).join("") +
      "</div>";

    els.targetArea.querySelectorAll(".target-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.getAttribute("data-target");
        pickTarget(id);
        renderChoice();
        renderArena();
      });
    });
  }

  function selectOption(opt, p) {
    if (busy || game.phase !== "choosing") return;
    if (!opt) {
      clearSelection();
      renderChoice();
      renderArena();
      return;
    }
    selectedOption = opt;
    selectedTarget = null;
    selectedTargets = [];

    const others = game.players.filter(function (x) {
      return x.alive && x.id !== p.id;
    });

    if (opt.needsTarget) {
      selectedTarget = others.length === 1 ? others[0].id : null;
    }

    renderChoice();
    renderArena();
  }

  function confirmChoice() {
    if (!game || game.phase !== "choosing" || busy || !selectedOption) return;

    const p = game.players[chooser];
    if (!p || !p.alive) return;

    if (selectedOption.needsTwoTargets && selectedTargets.length !== 2) return;
    if (!selectedOption.needsTwoTargets && selectedOption.needsTarget && !selectedTarget) return;

    const action = { type: selectedOption.type };
    if (selectedOption.needsTwoTargets) {
      action.targets = selectedTargets.slice();
    } else if (selectedOption.needsTarget) {
      action.target = selectedTarget;
    }

    if(test) {
      try {test.submit(action);} catch(error) {testError(error);return;}
      clearSelection();
      if(!test.admin) return settleTest();
      const next=game.players.findIndex((player,i)=>player.alive && !test.decision(i));
      return changeSeat(next<0?chooser:next);
    }
    pending[chooser] = action;
    clearSelection();
    advanceAfterHuman();
  }

  function showPrivacyFor(index) {
    els.privacyTitle.textContent = "请把设备交给 " + game.players[index].name;
    els.privacyBtn.textContent = "我是" + game.players[index].name;
    els.privacyOverlay.hidden = false;
  }

  /* 人类确认后：先安排 AI / 阵亡玩家，再交棒下一位人类或结算 */
  function advanceAfterHuman() {
    if(localSetup) return runConfigured();
    const n = game.players.length;

    // 阵亡玩家自动无行动
    for (let i = 0; i < n; i++) {
      if (!game.players[i].alive && !pending[i]) pending[i] = { type: "noop" };
    }

    const aiPending = [];
    for (let i = 0; i < n; i++) {
      if (isAiSeat(i) && game.players[i].alive && !pending[i]) aiPending.push(i);
    }

    const nextHuman = (function () {
      for (let i = chooser + 1; i < n; i++) {
        if (!isAiSeat(i) && game.players[i].alive) return i;
      }
      return -1;
    })();

    if (!aiPending.length) {
      if (nextHuman < 0) {
        resolveNow();
      } else {
        chooser = nextHuman;
        busy = true;
        renderAll();
        showPrivacyFor(nextHuman);
      }
      return;
    }

    // 有电脑座位：逐个“思考”，结束后交棒或结算
    busy = true;
    let idx = 0;
    const step = function () {
      if (idx >= aiPending.length) {
        if (nextHuman < 0) {
          resolveNow();
        } else {
          chooser = nextHuman;
          busy = false;
          renderAll();
          showPrivacyFor(nextHuman);
        }
        return;
      }
      const seat = aiPending[idx++];
      pending[seat] = AI.choose(game, game.players[seat].id);
      renderAll();
      aiTimer = setTimeout(step, 320);
    };
    step();
  }

  /* ------------------------------------------------------------------ *
   * 结算与揭晓
   * ------------------------------------------------------------------ */

  function resolveNow() {
    if (!game || game.phase !== "choosing") return;

    const before = game.players.map(p => ({...p}));
    const actions = pending.slice();
    pending = new Array(game.players.length).fill(null);
    chooser = 0;
    busy = false;
    clearSelection();

    try {
      Engine.resolveRound(game, actions);
      const snap=Files.snapshot(game,before);
      if(roundAI) snap.ai=roundAI;
      roundAI=null;
      replaySnapshots.push(snap);
    } catch (error) {
      console.error(error);
      els.selectedLine.textContent = "结算出错：" + error.message;
      renderAll();
      return;
    }

    playResult(before);
  }

  function playResult(before) {
    const seat=test?.seat??0;
    const round = game.lastRound;
    $("#finalLeave").hidden=game.phase!=="gameover";
    els.revealContinueBtn.textContent = game.phase === "gameover" ? "查看结果" : "继续下一回合";
    window.BoBoZanSlogans.show($("#revealSlogan"), game.players, seat, round.round);
    const plan = (aiSeats.length || (test && !test.admin && game.players[seat].alive)) ? {seat, maxRounds:game.maxRounds, maxZan:game.maxZan, watch:watchRound, finished:watchRound, next:()=>{
      if (game.phase==="gameover") return null;
      // 仅在播完时预览下一回合的破绽和资源，正式进入时由原流程推进。
      return Engine.beginRound({round:game.round, ruleset:game.ruleset, maxRounds:game.maxRounds, maxZan:game.maxZan, players:game.players.map(p=>({...p}))});
    }} : null;
    BoBoZanMotion.play(els.revealBar, round, game.players, seat, { before, ruleset:game.ruleset, plan,
      autoContinue:()=>{ if(game && game.phase!=="gameover") continueReveal(); }
    });
  }

  function continueReveal() {
    const draft=window.BoBoZanMotion?.stop(els.revealBar);
    els.revealBar.hidden = true;
    if (!game) return;

    if (game.phase === "gameover") {
      renderAll();
      showEnd();
      return;
    }

    if(test) test.next();
    else Engine.beginRound(game);
    chooser = test?.seat??0;
    pending = new Array(game.players.length).fill(null);
    busy = false;
    clearSelection();
    const restored=BoBoZanPicker.restore(els.actionGrid,draft,game,chooser);
    if (restored) {
      selectedOption=restored.option;
      if (selectedOption.dual) selectedTargets=restored.targets;
      else selectedTarget=restored.targets[0] || null;
    }
    if(test) renderAll();
    else beginSelectionPhase();
    BoBoZanPicker.reveal(els.actionGrid);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showEnd() {
    window.BoBoZanMotion?.stop(els.revealBar);
    els.revealBar.hidden = true;

    const winnerId = game.winner;
    const winner = winnerId ? Engine.getPlayer(game, winnerId) : null;

    if (!winner) {
      els.endTitle.textContent = "并列";
      els.endSub.textContent = game.players.some(p => p.alive) ? "达到回合上限，存活玩家先比较血量，血量相同再比较攒数，两项相同则并列。" : "最后的玩家同时倒下。";
    } else if (game.players.length > 2) {
      els.endTitle.textContent = winner.name + " 获胜";
      els.endSub.textContent = "后倒下的人更接近胜利。";
    } else if (mode === "ai" || mode === "ai3") {
      els.endTitle.textContent = winner.id === game.players[0].id ? "你赢了" : "你输了";
      els.endSub.textContent = winner.id === game.players[0].id ? "你活到了最后。" : "电脑活到了最后。";
    } else {
      els.endTitle.textContent = winner.name + " 获胜";
      els.endSub.textContent = "后倒下的人更接近胜利。";
    }

    els.endRanking.innerHTML = game.ranking.map(function (row) {
      return '<div class="rank-row' + (row.rank === 1 ? " is-first" : "") + '">' +
        '<div class="rank-index">' + row.rank + "</div>" +
        '<div class="rank-name">' + escapeHtml(row.name) + "</div>" +
        '<div class="rank-meta">' +
          (row.alive
            ? "存活 · HP " + row.hp + " · 攒 " + (Engine.getPlayer(game, row.playerId) ? Engine.getPlayer(game, row.playerId).zan : 0)
            : "第 " + row.deathRound + " 回合 · 速度 " + row.deathTier + " 倒下") +
        "</div>" +
      "</div>";
    }).join("");

    if(test) {
      const limit=game.lastRound?.events?.at(-1)?.reason==="limit";
      els.endSub.textContent=(limit?"达到回合上限，先比较生命，再比较攒。":winner?"最终仅剩一名存活成员。":"按阵亡回合和速度判定名次。")+
        (test.usedAdmin?" 本局使用过管理员视角。":"");
    }
    renderGoal($("#endGoal"));
    if (els.endReplayBtn) els.endReplayBtn.hidden = !replaySnapshots.length;
    els.endOverlay.hidden = false;
  }

  /* ------------------------------------------------------------------ *
   * 键盘快捷键
   * ------------------------------------------------------------------ */

  function handleHotkey(event) {
    const tag = (event.target && event.target.tagName) || "";
    if ($("#aiDialog").open || $("#branchDialog").open || els.gameScreen.hidden || !$("#replayOverlay").hidden) return;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const settingsOverlay = document.getElementById("settingsOverlay");
    if (settingsOverlay && !settingsOverlay.hidden) return;
    if (!game || game.phase !== "choosing" || busy) return;

    const p = game.players[chooser];
    if (!p || !p.alive) return;

    const hotkeys = window.BoBoZanHotkeys;
    if (event.defaultPrevented || event.isComposing || event.target?.isContentEditable) return;
    if (!els.rulesOverlay.hidden || !els.revealBar.hidden || !els.endOverlay.hidden ||
        !els.privacyOverlay.hidden || hotkeys.reserveModifier(event)) return;
    if(test) {
      const locked=test.decision(chooser)?.locked;
      if(test.admin && event.key==="/" && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        if(!event.repeat && !locked) useAI();
        return;
      }
      if(event.key==="Enter" && !selectedOption) {
        event.preventDefault();
        if(!test.admin && !event.repeat && test.ready && hotkeys.matchesModifier(event,"confirmModifier")) settleTest();
        return;
      }
      if(locked) return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.repeat || !hotkeys.matchesModifier(event, "confirmModifier")) return;
      if (!els.confirmBtn.disabled) {
        confirmChoice();
      }
      return;
    }
    if (event.key === "Escape") {
      clearSelection();
      renderChoice();
      renderArena();
      return;
    }

    if (BoBoZanPicker.navigate(event, els.actionGrid)) return;
    if (hotkeys) {
      const opt = hotkeys.actionByKey(displayedOptions, event.key,
        selectedOption ? (selectedOption.type + (selectedOption.dual ? ":dual" : "")) : "", event);
      if (opt) {
        event.preventDefault();
        if (event.repeat) return;
        selectOption(opt, p);
        BoBoZanPicker.reveal(els.actionGrid);
        return;
      }
    }

    if (!selectedOption || !selectedOption.needsTarget) return;
    const num = hotkeys.targetIndexFromEvent(event);
    if (!(num >= 1 && num <= 9)) return;

    const target = game.players[num - 1];
    if (!target || !target.alive || target.id === p.id) return;

    event.preventDefault();
    pickTarget(target.id);
    renderChoice();
    renderArena();
  }

  /* ------------------------------------------------------------------ *
   * 事件绑定
   * ------------------------------------------------------------------ */

  function decorateStaticSkillNames() {
    const typeByName = {};
    Object.keys(Engine.ACTIONS).forEach(function (type) {
      typeByName[Engine.ACTIONS[type].name] = type;
    });
    document.querySelectorAll(".rule-table:not(.installed-skills) td:first-child").forEach(function (cell) {
      cell.querySelector(".skill-emoji")?.remove();
      const type = typeByName[cell.textContent.trim()];
      if (type) cell.insertAdjacentHTML("beforeend", skillEmojiHtml(type));
    });
  }

  async function initHomeSlogan() {
    const button = $("#homeKicker");
    // Browsers generally block fetches between local files opened with file://.
    let slogans = [
      { sentence: "一起来玩波波攒吧！", weight: 1 },
      { sentence: "<del>友尽</del>增进友谊的多人小游戏", weight: 1 },
      { sentence: "绝对不能错过的超新回合制游戏！", weight: 1 }
    ];
    if (window.location.protocol !== "file:") {
      try {
        slogans = await window.BoBoZanSlogans.loadActive("home");
      } catch (error) {
        console.warn("无法读取首页短句配置，使用默认短句：", error);
      }
    }
    let current;

    function draw() {
      const chosen = window.BoBoZanSlogans.pick(slogans.filter(entry => entry.sentence !== current));
      if (!chosen) return;
      current = chosen.sentence;
      window.BoBoZanSlogans.renderSentence(button, current, true);
    }

    button.hidden = !slogans.length;
    draw();
    button.disabled = !slogans.some(entry => entry.sentence !== current);
    button.addEventListener("click", draw);
  }

  function init() {
    bindTest();
    temperature.value = window.BoBoZanBoard.getSettings().cfrTemperature;
    applyTemperature();
    initHomeSlogan();
    $("#testModeBtn").addEventListener("click", function () {
      window.BoBoZanLab.open();
    });
    document.addEventListener("keydown", handleHotkey);
    document.addEventListener("bobozan:settingschange", function () {
      if (game) renderAll();
    });
    document.addEventListener("bobozan:skillschange", function () {
      decorateStaticSkillNames();
      if (game) renderAll();
    });
    document.addEventListener("bobozan:hotkeyschange", function () {
      if (game) renderChoice();
    });
    decorateStaticSkillNames();

    document.querySelectorAll(".mode-card[data-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (btn.disabled) return;
        const target=btn.getAttribute("data-mode");
        if(Local?.open&&(target==="aiMulti"||target==="ai"))
          Local.open(config=>startGame(target,config),target==="ai");
        else startGame(target);
      });
    });

    els.rulesBtn.addEventListener("click", function () {
      els.rulesOverlay.hidden = false;
    });
    els.rulesCloseBtn.addEventListener("click", function () {
      els.rulesOverlay.hidden = true;
    });
    els.rulesOverlay.addEventListener("click", function (event) {
      if (event.target === els.rulesOverlay) els.rulesOverlay.hidden = true;
    });

    els.confirmBtn.addEventListener("click", confirmChoice);
    els.privacyBtn.addEventListener("click", function () {
      els.privacyOverlay.hidden = true;
      busy = false;
      clearSelection();
      renderAll();
    });
    els.revealContinueBtn.addEventListener("click", continueReveal);
    els.endRestartBtn.addEventListener("click", function () {
      restart();
    });
    function leaveFinal() {
      const returnToLab=!!test;
      if(showStart() && returnToLab) lab.open();
    }
    els.endHomeBtn.addEventListener("click", leaveFinal);
    $("#finalLeave").onclick=leaveFinal;
    els.homeBtn.addEventListener("click", showStart);
    els.restartBtn.addEventListener("click", function () {
      restart();
    });

    // 单机/同屏模式：把当前对局保存为一个 JSON 文件下载到本地
    function saveLocalGame(index=activeBranch,source=null) {
      if (!game) return;
      const pad = function (n) { return n < 10 ? "0" + n : String(n); };
      const now = new Date();
      const data = source || (test ? branchArchive(index) : archive());
      const blob = new Blob([Files.stringify(data)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "波波攒_" + (source?"原复盘_":test?branchName(index)+"_":"") + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
        "_" + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + ".json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
    bindBranches(saveLocalGame);
    els.saveBtn.addEventListener("click", ()=>saveLocalGame());
    els.endSaveBtn.addEventListener("click", ()=>saveLocalGame());
    $("#pastRounds").onclick=()=>{
      if(game&&!busy&&replaySnapshots.length) window.BoBoZanReplay.open(archive());
    };
    if (els.endReplayBtn) {
      els.endReplayBtn.addEventListener("click", function () {
        if (window.BoBoZanReplay) {
          BoBoZanReplay.open(archive());
        }
      });
    }

    document.addEventListener("keydown", function (event) {
      if ($("#aiDialog").open || $("#branchDialog").open || event.defaultPrevented || document.body.classList.contains("settings-open") || !$("#replayOverlay").hidden) return;
      if (event.key === "Escape" && !els.rulesOverlay.hidden) {
        els.rulesOverlay.hidden = true;
      }
      if (event.key !== "Enter" || event.repeat) return;
      if (!els.revealBar.hidden && els.rulesOverlay.hidden) {
        event.preventDefault();
        continueReveal();
        return;
      }
      if (!els.endOverlay.hidden) {
        event.preventDefault();
        restart();
        return;
      }
      if (!els.rulesOverlay.hidden) {
        event.preventDefault();
        els.rulesOverlay.hidden = true;
      }
    });

    showStart();
    window.BoBoZanReplay?.bindTakeover(takeOverReplay);
  }

  window.BoBoZanSettings.ready.then(init);
})();
