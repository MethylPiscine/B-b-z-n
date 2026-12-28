/* 整局复盘只读存档。回合游标定位快照，步骤游标定位同回合的声明和判定。 */
(function(root) {
  "use strict";
  const F=root.BoBoZanFiles, Motion=root.BoBoZanMotion, Board=root.BoBoZanBoard;
  const $=id=>document.getElementById("replay"+id);
  const overlay=$("Overlay");
  overlay.innerHTML=`
    <section class="overlay-card replay-card">
      <header class="rp-row">
        <h2 id="replayTitle">对局复盘</h2>
        <button id="replayUpload" class="ghost-btn">导入对局</button>
        <input id="replayFile" type="file" accept=".json,application/json" hidden>
        <button id="replaySave" class="ghost-btn">保存整局</button>
        <button id="replayCloseBtn" class="ghost-btn">关闭</button>
      </header>
      <div id="replayMsg" role="status"></div>
      <div id="replayDeck" hidden>
        <div class="rp-row rp-time">
          <button id="replayPrevBtn">上一回合</button>
          <select id="replayRound" aria-label="跳到回合"></select>
          <button id="replayNextBtn">下一回合</button>
          <input id="replaySlider" type="range" min="0" step="1" aria-label="回合进度">
          <span id="replayProgress"></span>
        </div>
        <div class="rp-layout">
          <div class="rp-stage">
            <div class="rp-row rp-stage-head"><strong id="replayMeta"></strong><span id="replayPhase"></span></div>
            <div id="replayBoard" class="circle-board"></div>
            <div id="replayBar" class="rp-row">
              <button id="replayPlayBtn" class="primary-btn">播放</button>
              <button id="replayAgain">重播本回合</button>
              <select id="replaySpeed" aria-label="播放速度">
                <option value=".5">0.5×</option><option value="1" selected>1×</option>
                <option value="1.5">1.5×</option><option value="2">2×</option><option value="4">4×</option>
              </select>
            </div>
            <div class="rp-row rp-steps">
              <button id="replayStepPrev">上一步</button>
              <select id="replayStep" aria-label="跳到声明或判定轮"></select>
              <button id="replayStepNext">下一步</button>
            </div>
            <p id="replayHint"></p>
            <section class="rp-take" aria-label="从本回合重新开始">
              <div class="rp-row">
                <select id="replayView" aria-label="接管视角">
                  <option value="play">游玩视角</option><option value="admin">管理员视角</option>
                </select>
                <button id="replayExtract">导出局面</button>
                <button id="replayTakeover">接管本回合</button>
              </div>
              <p id="replayTakeHint" role="status"></p>
            </section>
          </div>
          <aside class="rp-side">
            <div class="rp-row">
              <label>观察席 <select id="replaySeat"></select></label>
              <label><input type="checkbox" id="replayReveal"> 显示全部出招</label>
            </div>
            <div id="replayStats"></div>
            <div id="replayActions"></div>
            <details id="replayMods" hidden><summary>管理员修改</summary><div></div></details>
            <div class="rp-row rp-log-head"><strong>结算记录</strong><small id="replayLogTag"></small></div>
            <div id="replayLog" class="log-list"></div>
            <div id="replayResult"></div>
          </aside>
        </div>
      </div>
    </section>`;
  const text=(tag,content,cls="")=>{
    const el=document.createElement(tag);
    el.textContent=content;el.className=cls;
    return el;
  };
  const speed=()=>Number($("Speed").value);
  const skill=id=>Object.hasOwn(root.BoBoZan.ACTIONS,id)?root.BoBoZan.ACTIONS[id].name:id;
  const roundLabel=n=>"第 "+n+" 回合";
  let data=null,frames=[],at=0,step=0,seat=0,seats=[],playing=false,controller=null;
  let timer=null,focus=null,loadId=0;
  const current=()=>frames[at];
  const ended=()=>step===current().steps.length;
  const final=()=>at===frames.length-1 && ended();
  const mark=()=>playing?"暂停":final()?"从头播放":"播放";

  function buildFrames(d) {
    const frames=[{round:d.initialRound || d.snapshots[0]?.round || 1,initial:true,players:d.initialPlayers,steps:[]}];
    d.snapshots.forEach((s,i)=>{
      frames.push({...s,entry:d.history[i],before:s.before || frames.at(-1).players});
    });
    if(d.kind==="match" && d.round!==d.snapshots.at(-1)?.round &&
        (d.snapshots.length || d.currentChanges?.length || d.phase==="gameover")) {
      frames.push({round:d.round,players:d.players,tail:true,changes:d.currentChanges,steps:[]});
    }
    return frames;
  }
  function prepare(f) {
    if(f.steps) return;
    f.steps=[];
    const events=f.entry.events;
    if(!events?.length || f.entry.eventsVersion!==1 ||
      f.players.some(p=>p.temporarySkill && !Object.hasOwn(root.BoBoZan.ACTIONS,p.temporarySkill))) return;
    // 不兼容的旧事件使用原始快照和日志，不推演缺失的伤害或出招。
    try {
      const actions=events.filter(e=>e.kind==="action");
      if(actions.length!==f.before.filter(p=>p.alive).length ||
        actions.some(e=>!Object.hasOwn(root.BoBoZan.ACTIONS,e.skill) || !Array.isArray(e.targets))) return;
      const steps=Motion.stepsFor(f.entry,f.players,f.before);
      if(steps.every(s=>s.seats.every(p=>Number.isFinite(p.hp) && Number.isFinite(p.zan) &&
          [p.flaw,p.pendingFlaw,p.zanBefore,p.hpBefore].every(n=>n==null || Number.isFinite(n)) &&
          (!p.temporarySkill || Object.hasOwn(root.BoBoZan.ACTIONS,p.temporarySkill))))) f.steps=steps;
    } catch {f.steps=[];}
  }
  function stopMotion() {
    clearTimeout(timer);
    timer=null;
    Motion.stop($("Bar"));
    $("Bar").hidden=false;
    controller=null;
  }
  function stateOf(p) {
    const fist=p.hasFist?(p.chargedRound!=null && [current().round,current().round-1].includes(p.chargedRound)?"已蓄力":"持拳"):
      p.fistsReceived?"已用拳":"无拳";
    return [
      p.alive?"存活":"阵亡",p.silenced?"沉默":null,"沉默阈值 "+(p.silenceThreshold??"—"),
      "破绽 "+(p.flaw??0),"后置破绽 "+(p.pendingFlaw??0),fist,
      "背包 "+(p.temporarySkill?skill(p.temporarySkill):"空")
    ].filter(Boolean).join(" · ");
  }
  function stats() {
    const p=seats[seat];
    $("Stats").replaceChildren(text("b","生命 "+p.hp+" / "+(p.maxHp??"—")+"　攒 "+(p.infinity?"∞":p.zan)),
      text("div",stateOf(p)));
  }
  function setSeat(i) {
    seat=i;
    syncTakeover();
    $("Seat").value=String(i);
    $("Board").querySelectorAll(".circle-node").forEach((node,j)=>{
      node.classList.toggle("is-me",i===j);
      node.querySelector(".you-dot")?.remove();
      if(i===j) node.querySelector(".circle-avatar").append(text("i","观","you-dot"));
    });
    stats();
    $("Actions").querySelectorAll("button").forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
  }
  function actions() {
    const f=current(), all=$("Reveal").checked || ended();
    f.steps.forEach((s,i)=>{
      const label=all || i<=step?s.title:s.tier==="declare"?"声明":"判定";
      $("Step").options[i+1].textContent=(i+1)+" · "+label;
    });
    $("Actions").replaceChildren();
    if(!f.entry) return;
    const names=new Map(f.before.map((p,i)=>[p.id,(i+1)+" 号"]));
    f.entry.actions.forEach((a,i)=>{
      const p=f.before[i];
      if(!p) return;
      const btn=text("button","");
      const source=f.decisions?.[i]?.source;
      const targets=a.targets || (a.target?[a.target]:[]);
      const visible=all || (step>=0 && f.steps[step]?.seats[i].skill);
      const name=(f.decisions?.[i]?.action?.type==="useTemporary"?"背包 · ":"")+
        (a.dual?"双枪":a.name || skill(a.type) || "未知");
      const desc=!p.alive || a.aliveAtStart===false?"已阵亡":!visible?"待揭晓":
        name+(targets.length?" → "+targets.map(id=>names.get(id) || id).join("、"):"");
      btn.append(text("span",(i+1)+" · "+p.name),text("b",desc),text("small",source==="ai"?"AI":source==="manual"?"手动":""));
      btn.setAttribute("aria-pressed",String(i===seat));
      btn.onclick=()=>setSeat(i);
      $("Actions").append(btn);
    });
  }
  function changes(f) {
    const rows=data.kind==="match"?f.changes||[]:[];
    const labels={hp:"生命",maxHp:"生命上限",zan:"攒",infinity:"无限攒",flaw:"破绽",pendingFlaw:"后置破绽",
      hasFist:"持拳",chargedRound:"蓄力回合",fistsReceived:"获拳次数",temporarySkill:"背包",
      alive:"存活",deathRound:"阵亡回合",deathTier:"阵亡速度",silenceThreshold:"沉默阈值",isAI:"AI",name:"名字"};
    $("Mods").hidden=!rows.length;
    const value=v=>v==null?"无":v===true?"是":v===false?"否":String(v);
    $("Mods").querySelector("div").replaceChildren(...rows.map(c=>{
      const i=f.players.findIndex(p=>p.id===c.playerId);
      const label=Object.hasOwn(labels,c.field)?labels[c.field]:c.field;
      return text("p",(i+1)+" 号 · "+label+"　"+value(c.before)+" → "+value(c.after));
    }));
  }
  function controls() {
    const f=current();
    $("Round").value=$("Slider").value=String(at);
    $("Progress").textContent=(at+1)+" / "+frames.length;
    $("PlayBtn").textContent=mark();
    $("PlayBtn").disabled=frames.length<2;
    $("PrevBtn").disabled=at===0;
    $("NextBtn").disabled=at===frames.length-1;
    $("StepPrev").disabled=at===0;
    $("StepNext").disabled=final();
    $("Again").disabled=!f.entry;
    $("Step").disabled=!f.entry;
    $("Step").value=String(step);
    $("Meta").textContent=f.initial?"开局 · "+roundLabel(f.round):roundLabel(f.round);
    $("Hint").textContent=f.initial?"从初始局面播放，或选择回合直接查看结果。":
      f.tail?"已到达存档记录的最后状态。":!f.steps.length?"该回合缺少可播放的事件，展示原始快照和日志。":
      "点头像切换观察席 · 回合跳转停在结算后";
    const result=$("Result");
    result.hidden=!(final() && data.kind==="match" && data.phase==="gameover" && data.ranking?.length);
    result.replaceChildren();
    if(!result.hidden) {
      const report=F.challengeReport(data.setup?.challenge,data,data.snapshots,data.usedAdmin);
      if(report) result.append(text("strong",report.title),text("div",report.summary));
      result.append(text("strong","最终排名"));
      for(const row of data.ranking)
        result.append(text("div","第 "+row.rank+" 名 · "+f.players.find(p=>p.id===row.playerId)?.name+" · 生命 "+row.hp));
    }
  }
  function buildSteps(f) {
    const list=$("Step");
    list.replaceChildren();
    if(f.entry) {
      list.add(new Option("选招前","-1"));
      f.steps.forEach((s,i)=>list.add(new Option("",String(i))));
    }
    list.add(new Option(f.initial?"开局":f.tail?"存档状态":"结算完成",String(f.steps.length)));
  }


  function draw(index,position,run=false) {
    stopMotion();
    at=index;
    const f=current();
    prepare(f);
    step=position??f.steps.length;
    playing=run && !final();
    seats=ended()?f.players:f.before;
    const boardPlayers=seats.map(p=>p.temporarySkill && !Object.hasOwn(root.BoBoZan.ACTIONS,p.temporarySkill)?
      {...p,temporarySkill:null}:p);
    Board.render($("Board"),boardPlayers,{round:f.round,ruleset:data.ruleset,mySeat:seat,
      centerTitle:f.initial?"开局":roundLabel(f.round),onSeatClick:setSeat});
    $("Seat").replaceChildren(...seats.map((p,i)=>new Option((i+1)+" · "+p.name,String(i))));
    setSeat(seat);
    buildSteps(f);
    changes(f);
    $("Log").replaceChildren();
    $("LogTag").textContent="";
    if(step>=0 && !ended()) {
      const player=Motion.play($("Bar"),f.entry,f.players,seat,{
        before:f.before,ruleset:data.ruleset,replay:{
          screen:overlay,phase:$("Phase"),log:$("Log"),logTag:$("LogTag"),
          steps:f.steps,index:step,speed:speed(),paused:!run,
          stage(i,shown) {
            step=i;
            seats=shown;
            stats();
            actions();
            controls();
          },
          health(j,hp) {
            seats[j].hp=hp;
            if(j===seat) stats();
          },
          finish(){draw(at,undefined,true);}
        }
      });
      if(run) controller=player;
      else $("Phase").textContent=f.steps[step].title;
      return;
    }
    $("Phase").textContent=f.initial?"初始局面":f.tail?"存档状态":ended()?"结算完成":"选招前";
    controls();
    actions();
    if(f.entry && ended()) {
      for(const line of f.entry.log) $("Log").append(text("div",line.text,"log-line"));
    } else $("Log").append(text("div",f.tail?"本回合没有结算记录。":"等待播放","empty-log"));
    if(playing) timer=setTimeout(()=>advance(true),750/speed());
  }

  function advance(run=false) {
    if(!ended()) draw(at,step+1,run);
    else if(!final()) draw(at+1,frames[at+1].entry?-1:0,run);
  }
  function toggle() {
    if(!data || frames.length<2) return;
    if(controller) {
      controller.toggle();
      playing=!playing;
      controls();
    } else if(playing) {
      clearTimeout(timer);
      playing=false;
      controls();
    } else if(final()) draw(0,0,true);
    else advance(true);
  }
  $("PlayBtn").onclick=toggle;
  $("Again").onclick=()=>draw(at,current().steps.length?0:-1,true);
  $("StepPrev").onclick=()=>current().entry && step>=0 ? draw(at,step-1) : draw(at-1);
  $("StepNext").onclick=()=>advance();
  $("Step").onchange=e=>draw(at,Number(e.target.value));
  $("PrevBtn").onclick=()=>draw(at-1);
  $("NextBtn").onclick=()=>draw(at+1);
  $("Round").onchange=$("Slider").oninput=e=>draw(Number(e.target.value));
  $("Speed").onchange=()=>controller?.rate(speed());
  $("Seat").onchange=e=>setSeat(Number(e.target.value));
  $("Reveal").onchange=actions;

  function show() {
    if(overlay.hidden) {
      focus=document.activeElement;
      $("Deck").closest(".replay-card").scrollTop=0;
    }
    overlay.hidden=false;
    $("CloseBtn").focus();
    $("Msg").textContent="";
    $("Save").disabled=!data;
    $("Deck").hidden=!data;
  }
  // 切换步骤只改变播放进度，接管始终定位当前回合的选招起点。
  let takeover=null, source=null, official=[], catalogPending=false;
  function syncTakeover() {
    const f=current(), round=f.round;
    const before=data.snapshots[round-data.initialRound]?.before ??
      (data.phase==="choosing" && round===data.round?data.players:null);
    const reason=data.kind!=="match" || data.rulesVersion!==F.RULES?"旧版对局仅供查看，无法提取或接管。":
      !before?"此处没有可接管的选招状态。":catalogPending?"正在核对官方题目…":
      !official?"官方题目目录加载失败，请重新导入对局。":
      $("View").value==="play" && !before[seat].alive?"本席选招前已阵亡，请换席或切换到管理员。":"";
    $("Extract").disabled=$("Takeover").disabled=!!reason;
    $("TakeHint").textContent=reason || roundLabel(round)+"选招前 · "+(seat+1)+" 号 · 仅保留官方题目的初始预设";
    $("Takeover").textContent=takeover?"接管本回合":"新标签页接管";
  }
  function needsCatalog(record) {
    const controls=record.setup?.controls;
    return record.rulesVersion===F.RULES && Array.isArray(controls) && controls.some(c=>c?.preset);
  }
  async function catalog(record) {
    if(!needsCatalog(record)) return [];
    const res=await fetch("js/data/positions.json",{cache:"no-cache"});
    if(!res.ok) throw new Error("无法读取官方题目目录");
    return (await res.json()).map(F.readPosition);
  }
  function loadCatalog(record) {
    catalogPending=needsCatalog(record);
    official=[];
    if(!catalogPending) return;
    catalog(record).catch(()=>null).then(items=>{
      if(data!==record) return;
      official=items;
      catalogPending=false;
      syncTakeover();
    });
  }
  function perform(start) {
    if(playing) toggle();
    const round=current().round, options={seat,view:$("View").value};
    try {
      if(!start) {
        const pos=F.replayPositions(data,official).extract(round,options);
        window.BoBoZanTestSession?.restoreAI(pos,data,round);
        return download(pos,"第"+round+"回合选招前局面");
      }
      if(!takeover) return sendToLocal({source,round,options});
      takeover(source,round,options,official);
      close();
    } catch(error) {
      $("TakeHint").textContent=error.message;
    }
  }
  $("View").onchange=syncTakeover;
  $("Extract").onclick=()=>perform(false);
  $("Takeover").onclick=()=>perform(true);

  // 只在同源的两个页面之间传一次复盘。URL 和本地存储均不包含对局内容。
  function sendToLocal(payload) {
    const child=root.open("index.html#replay-takeover","_blank");
    if(!child) throw new Error("浏览器阻止了新标签页，请允许弹窗或导出局面。");
    function ready(event) {
      if(event.source!==child || event.origin!==location.origin || event.data!=="bobozan:ready") return;
      cleanup();
      child.postMessage({type:"bobozan:takeover",...payload},location.origin);
    }
    function cleanup() {
      clearTimeout(timeout);
      root.removeEventListener("message",ready);
    }
    const timeout=setTimeout(()=>{
      cleanup();
      if(source===payload.source) $("TakeHint").textContent="新标签页未响应，请重试或导出局面。";
    },30000);
    root.addEventListener("message",ready);
  }
  function bindTakeover(fn) {
    takeover=fn;
    if(location.hash!=="#replay-takeover" || !root.opener) return;
    const parent=root.opener;
    async function receive(event) {
      if(event.origin!==location.origin || event.source!==parent || event.data?.type!=="bobozan:takeover") return;
      root.removeEventListener("message",receive);
      history.replaceState(null,"",location.pathname+location.search);
      const {source,round,options}=event.data;
      try {fn(source,round,options,await catalog(source));}
      catch(error) {
        open(source);
        $("Msg").textContent="接管失败 · "+error.message;
      }
    }
    root.addEventListener("message",receive);
    parent.postMessage("bobozan:ready",location.origin);
  }

  function open(input,readOnlySource=false) {
    ++loadId;
    try {
      const checked=F.readMatch(input);
      data=checked;
      source=readOnlySource?input:checked;
      loadCatalog(data);
      $("View").value=data.setup?.view==="admin"?"admin":"play";
      frames=buildFrames(data);
      seat=Number.isInteger(data.setup?.seat) && data.initialPlayers[data.setup.seat]?data.setup.seat:0;
      $("Title").textContent=["整局复盘",data.ruleset==="melee"?"肉搏模式":data.ruleset==="standard"?"一般模式":"",
        data.branch?.name].filter(Boolean).join(" · ");
      $("Reveal").checked=false;
      $("Mods").open=false;
      $("Slider").max=String(frames.length-1);
      $("Round").replaceChildren(...frames.map((f,i)=>new Option(f.initial?"开局":
        roundLabel(f.round)+(f.tail?" · 存档":""),String(i))));
      show();
      draw(0);
      return true;
    } catch(error) {
      if(playing) toggle();
      show();
      $("Msg").textContent="无法载入对局 · "+error.message;
      return false;
    }
  }
  function openUpload() {
    if(playing) toggle();
    show();
    $("File").click();
  }
  $("Upload").onclick=openUpload;
  $("File").onchange=e=>{
    const file=e.target.files[0];
    if(!file) return;
    const id=++loadId;
    e.target.value="";
    const reader=new FileReader();
    reader.onload=()=>{
      if(id===loadId && open(reader.result)) $("Msg").textContent="已载入 · "+file.name;
    };
    reader.onerror=()=>{if(id===loadId) $("Msg").textContent="文件读取失败，请重新选择。";};
    reader.readAsText(file);
  };
  function download(record,label) {
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([F.stringify(record)],{type:"application/json"}));
    a.download="波波攒-"+label+"-"+Date.now()+".json";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  $("Save").onclick=()=>download(data,"整局复盘");
  function close() {
    ++loadId;
    stopMotion();
    playing=false;
    data=source=null;
    frames=[];
    seats=[];
    overlay.hidden=true;
    $("Title").textContent="对局复盘";
    focus?.focus();
  }
  $("CloseBtn").onclick=close;
  document.addEventListener("keydown",event=>{
    if(overlay.hidden) return;
    event.stopPropagation();
    if(event.key==="Tab") {
      const items=Array.from(overlay.querySelectorAll("button:enabled,select:enabled,input:enabled,summary"))
        .filter(el=>el.getClientRects().length);
      const end=event.shiftKey?items[0]:items.at(-1);
      if(event.target===end) {
        event.preventDefault();
        (event.shiftKey?items.at(-1):items[0]).focus();
      }
      return;
    }
    if(event.key==="Escape") close();
    else if(event.key===" " && !event.target.closest?.("input,select,button,summary")) toggle();
    else return;
    event.preventDefault();
  },true);
  root.BoBoZanReplay={open,openUpload,close,bindTakeover};
})(window);
