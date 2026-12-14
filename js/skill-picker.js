(function (root) {
  "use strict";
  const Hotkeys = root.BoBoZanHotkeys;
  const Skills = root.BoBoZanSkills;
  const Board = root.BoBoZanBoard;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  const Engine = root.BoBoZan;
  const idOf = opt => opt ? opt.type + (opt.dual ? ":dual" : "") : "";
  function touchLayout(settings = Board.getSettings()) {
    return !root.BoBoZanSettings.desktopControls(settings) && settings.mobileLayout !== "now"
      ? settings.mobileLayout : null;
  }
  function keyboardLayout() {
    const settings = Board.getSettings();
    return root.BoBoZanSettings.desktopControls(settings)
      ? settings.skillLayout === "keyboard" : settings.mobileLayout !== "now";
  }

  // 两种触屏键盘共用技能分组，位置独立于电脑快捷键。
  const touchGroups = [
    ["攻击", ["dian","dao","qiang","fireball","chui","nuke","punch","taunt","haixiao","sheshen"]],
    ["防御", ["wave","defense","reflect","gaofang","dodge","closure","xiwang","flash","barrier"]],
    ["攒", ["zan","zan10","zanInf"]],
    ["功能", ["absorb","selfdestruct","buyFist","noop","useTemporary"]]
  ];

  // 所有布局共用一个枪键，按合法目标数切换引擎现有的两种动作。
  function gunTargets(options, ids, id) {
    const single = options.find(o=>o.type==="qiang" && !o.dual);
    const dual = options.find(o=>o.dual && !o.disabled);
    const targets = ids.includes(id) ? ids.filter(t=>t!==id) : [...ids,id].slice(dual ? -2 : -1);
    return {option: targets.length===2 ? dual : single, targets};
  }

  function installLogToggle() {
    const head = document.querySelector("#gameScreen .log-panel .panel-head");
    if (!head) return;
    const toggle = element("button","log-toggle","展开");
    toggle.type = "button";
    toggle.setAttribute("aria-controls", head.parentElement.querySelector(".log-list").id);
    toggle.setAttribute("aria-expanded","false");
    head.append(toggle);
    head.addEventListener("click", () => {
      if (toggle.hidden || getComputedStyle(toggle).display === "none") return;
      const open = head.parentElement.classList.toggle("log-open");
      toggle.setAttribute("aria-expanded", String(open));
      toggle.textContent = open ? "收起" : "展开";
      if (open) {
        const list = head.parentElement.querySelector(".log-list");
        list.scrollTop = list.scrollHeight;
      }
    });
  }
  installLogToggle();

  // 只使用本轮开始时公开的资料建立预选区。下一回合重新向引擎查询合法动作。
  function optionsFor(state, player, planning = false) {
    const legal = new Map((planning ? [] : Engine.getLegalActions(state, player.id)).map(o => [idOf(o),o]));
    const list = [];
    for (const type of Skills.getGroups().flatMap(group => group.types)) {
      const def = Engine.ACTIONS[type];
      if (!def || !Engine.allowedInRuleset(state.ruleset,type)) continue;
      const {brief,desc} = Skills.getSkill(type);
      for (const dual of type === "qiang" && state.players.length >= 3 ? [false,true] : [false]) {
        const opt = legal.get(idOf({type,dual}));
        list.push({type, dual, name:def.name, category:def.category, brief, desc,
          cost:opt?.cost ?? (player.infinity ? 0 : dual ? 2 : def.cost),
          needsTarget:def.target === "enemy", needsTwoTargets:dual, disabled:!planning && !opt});
      }
    }
    if (state.ruleset !== "melee") {
      list.push(legal.get("useTemporary") || {type:"useTemporary",name:"背包",category:"exclusive",
        cost:0,disabled:!planning,brief:"预选背包位置",desc:"下一回合按背包实际内容确认。"});
    }
    return list;
  }

  // 购拳与蓄力在可视化键盘上共用同一格，卡片模式仍可分别选择。
  function slot(type,player) {
    return keyboardLayout() && ["buyFist","chargeFist"].includes(type)
      ? player.hasFist ? "chargeFist" : "buyFist" : type;
  }

  function reconcile(draft,state,seat,options) {
    const player = state?.players[seat];
    if (!draft || !player?.alive || draft.owner !== player.id || draft.round !== state.round ||
        state.phase !== "choosing") return null;
    const type = draft.shared ? (player.hasFist ? "chargeFist" : "buyFist") : draft.type;
    const option = (options || optionsFor(state,player)).find(o => o.type===type && !!o.dual===draft.dual);
    if (!option) return null;
    const others = state.players.filter(p => p.alive && p.id!==player.id);
    const targets = draft.targets.filter(id=>others.some(p=>p.id===id));
    const lost = draft.lost || targets.length !== draft.targets.length;
    if (!lost && option.needsTarget && !option.dual && !targets.length && others.length===1)
      targets.push(others[0].id);
    return {option,targets,lost};
  }

  function restore(grid,draft,state,seat) {
    delete grid.dataset.invalid;
    const result=reconcile(draft,state,seat);
    if (!result) return null;
    if (result.option.disabled) {
      grid.dataset.invalid=idOf(result.option);
      return null;
    }
    return result;
  }

  function watch(grid,players,seat,{leave,scheduled,changeSchedule,waiting}) {
    const panel=grid.closest(".choice-panel");
    const ranking=Engine.computeRanking({players});
    const row=ranking.find(r=>r.playerId===players[seat].id);
    const tied=ranking.some(r=>r!==row && r.rank===row.rank);
    panel.inert=grid.inert=false;
    panel.classList.add("watching");
    panel.querySelector("h2").textContent="你已阵亡";
    panel.querySelector(".panel-tag").textContent="观战";
    panel.querySelector(".choice-hint").textContent=waiting;
    panel.querySelector(".target-area").hidden=true;
    grid.replaceChildren();
    const card=element("div","watch-card");
    const rank=element("strong","watch-rank",(tied?"并列":"")+"第 "+row.rank+" 名");
    const details=element("span","watch-count",
      (row.deathRound ? "第 "+row.deathRound+" 回合阵亡 · ":"")+"场上还剩 "+players.filter(p=>p.alive).length+" 人");
    card.append(rank,details);
    const actions=element("div","watch-actions");
    if (changeSchedule) {
      const label=element("label","watch-close");
      const check=element("input","");
      check.type="checkbox";
      check.checked=scheduled;
      check.onchange=()=>changeSchedule(check.checked);
      label.append(check,"本局结束后关闭房间");
      actions.append(label);
    } else if (scheduled) actions.append(element("span","watch-close","本局结束后房间将关闭"));
    const exit=element("button","ghost-btn","离开对局");
    exit.type="button";
    exit.onclick=leave;
    actions.append(exit);
    card.append(actions);
    grid.append(card);
  }

  // 不枚举对手的出招组合。每种资源来源只保留能解锁新动作的分支。
  // 不把吸攒、吸拳、吸入背包合为一次行动，尤其要保留有限攒分支的「无限攒」。
  function possiblePositions(initial,seat,own,revealed=[],batch=-1) {
    const player=initial.players[seat], result=new Set();
    if(!player?.alive || !own || initial.round>=(initial.maxRounds??Engine.MAX_ROUNDS)) return result;
    const others=initial.players.filter(p=>p.alive && p!==player);
    const known=new Map(revealed.filter(p=>p.skill).map(p=>[p.id,p]));
    const allowed=type=>Engine.allowedInRuleset(initial.ruleset,type);
    const can=(p,type)=>{
      const shown=known.get(p.id);
      if(shown) return shown.skill===type;
      const def=Engine.ACTIONS[type];
      if(!allowed(type) || p.flaw>0) return false;
      if(def.category==="defense" && batch>=0) return false;
      if(["zan","zan10","zanInf","buyFist"].includes(type) && batch>=1) return false;
      if(type==="absorb" && batch>=2) return false;
      if(type==="zanInf" && p.infinity) return false;
      if(type==="buyFist" && (p.hasFist || p.fistsReceived)) return false;
      return p.infinity || p.zan>=def.cost || p.temporarySkill===type;
    };
    const absorbsMe=p=>can(p,"absorb") && (!known.has(p.id) || known.get(p.id).targets.includes(player.id));
    const threshold=player.silenceThreshold??Engine.DEFAULT_SILENCE_THRESHOLD;
    // 自爆之前，只有刀能让自爆者带着剩余血量被沉默。
    const earlySilence=own.skill==="selfdestruct" && player.hp>threshold && others.reduce((total,p)=>{
      const attack=known.get(p.id);
      if(attack && !attack.targets?.includes(player.id)) return total;
      return total+(can(p,"dao") ? 2 : 0);
    },0)>=threshold;
    const base={...player,zan:own.zanAfter,flaw:Math.max(0,(player.flaw||0)-1),
      hasFist:own.hasFist, chargedRound:own.chargedRound,
      fistsReceived:own.skill==="punch"?1:player.fistsReceived,
      temporarySkill:own.fromTemporary?null:player.temporarySkill};
    const state={...initial,phase:"choosing",round:initial.round+1,players:initial.players.slice()};
    const add=(changes={},lostOpponent=false)=>{
      const p={...base,...changes};
      p.zan=Math.min(p.zan,Engine.zanLimit(state));
      state.players[seat]=p;
      for(const opt of Engine.getLegalActions(state,p.id)) {
        if(lostOpponent && others.length<3 && opt.dual) continue;
        result.add(idOf(opt));
      }
    };
    switch(own.skill) {
      case "zan": add({zan:base.zan+1}); break;
      case "zan10": case "zanInf":
        add({flaw:base.flaw+(own.skill==="zanInf"?3:1)});
        // 存活但被沉默时，攒和相应的后置破绽均不产生。
        if(player.hp>(player.silenceThreshold??Engine.DEFAULT_SILENCE_THRESHOLD)) add();
        break;
      case "closure": {
        const count=others.filter(p=>{
          const move=known.get(p.id);
          if(move?.skill==="taunt" && !move.targets.includes(player.id)) return false;
          return ["sheshen","haixiao","taunt"].some(type=>can(p,type));
        }).length;
        add({zan:base.zan+count});
        break;
      }
      case "buyFist":
        add({hasFist:true,fistsReceived:1});
        if(others.some(p=>!p.fistsReceived && absorbsMe(p)) ||
            player.hp>(player.silenceThreshold??Engine.DEFAULT_SILENCE_THRESHOLD)) add();
        break;
      case "selfdestruct":
        if(earlySilence) add();
        else if(others.length>1 && others.some(absorbsMe)) add({},true);
        break;
      case "absorb": {
        const source=others.find(p=>p.id===own.targets[0]);
        add();
        if(!source) break;
        if(can(source,"zan10")) add({zan:base.zan+10});
        else if(can(source,"zan")) add({zan:base.zan+1});
        if(can(source,"zanInf")) add({infinity:true});
        if(!player.fistsReceived && can(source,"buyFist")) add({hasFist:true,fistsReceived:1});
        const stored=["reflect","haixiao"].find(type=>can(source,type));
        if(stored) add({temporarySkill:stored});
        break;
      }
      default: add();
    }
    return result;
  }

  function startPlan(panel,initial,seat,next,own) {
    const owner=initial.players[seat];
    if (!owner?.alive) return;
    const grid=panel.querySelector(".action-grid");
    const area=panel.querySelector(".target-area");
    const title=panel.querySelector("h2"), hint=panel.querySelector(".choice-hint");
    let draft=null, done=false, options=[], state=initial;
    const field=panel.closest("#gameScreen").querySelector(".circle-board");
    // 预选只转发到本轮的选人逻辑，阻止头像的普通选招或管理员事件。
    function touchTarget(event) {
      if (!touchLayout()) return;
      event.stopPropagation();
      const node=event.target.closest(".circle-node");
      if (node && !node.classList.contains("is-dead") && event.type==="click" && state)
        target(state.players[Number(node.dataset.seat)],options.find(o=>idOf(o)===idOf(draft)));
      if (event.type==="contextmenu") event.preventDefault();
    }
    field.addEventListener("click",touchTarget,true);
    field.addEventListener("contextmenu",touchTarget,true);
    const cache=new Map();
    let positions=possiblePositions(initial,seat,own);
    const starting=positions;
    let lastFrame;
    const displayPlayer=p=>p && !done && !p.hasFist && positions.has("chargeFist") && !positions.has("buyFist")
      ? {...p,hasFist:true} : p;
    panel.inert=grid.inert=false;
    panel.classList.add("planning");
    delete grid.dataset.invalid;

    function choose(opt) {
      if (opt?.disabled) return;
      if (document.activeElement?.closest(".motion-controls")) document.activeElement.blur();
      draft=opt ? {owner:owner.id,round:initial.round+1,type:opt.type,dual:!!opt.dual,
        shared:keyboardLayout() && ["buyFist","chargeFist"].includes(opt.type),targets:[]} : null;
      refresh();
      reveal(grid);
    }

    function target(p,opt) {
      if (!draft || !opt?.needsTarget || opt.disabled || !p?.alive || p.id===owner.id) return;
      const ids=draft.targets;
      if (opt.type==="qiang") {
        const gun=gunTargets(options,ids,p.id);
        draft.targets=gun.targets;
        draft.dual=!!gun.option.dual;
      } else draft.targets=[p.id];
      draft.lost=false;
      refresh();
    }

    function refresh() {
      const player=state && displayPlayer(state.players[seat]);
      field.inert=!touchLayout();
      field.querySelectorAll(".plan-target").forEach(node=>node.classList.remove("plan-target"));
      area.replaceChildren();
      area.hidden=true;
      if (!player?.alive || player.id!==owner.id) {
        draft=null;
        options=[];
        grid.replaceChildren();
        title.textContent="回合结算";
        hint.textContent="本轮无需选招";
        return;
      }
      options=optionsFor(state,player,!done);
      if(!done) for(const opt of options) opt.disabled=!positions.has(idOf(opt));
      if (draft && keyboardLayout() && ["buyFist","chargeFist"].includes(draft.type)) {
        draft.type=slot(draft.type,player);
        draft.shared=true;
      }
      if (draft?.dual) {
        if (done) {
          const previous=draft.targets;
          draft.targets=previous.filter(id=>state.players.some(p=>p.id===id && p.alive));
          if (draft.targets.length!==previous.length) draft.lost=true;
        }
        if (!options.some(o=>o.dual && !o.disabled)) {
          draft.dual=false;
          if (draft.targets.length===2) draft.targets=[];
          draft.lost=draft.lost || !draft.targets.length;
        }
      }
      const result=done ? reconcile(draft,state,seat,options) : null;
      if (result) Object.assign(draft,{type:result.option.type,targets:result.targets,lost:result.lost});
      const selected=options.find(o=>idOf(o)===idOf(draft));
      title.textContent="预选下一回合";

      const status=selected ? (selected.dual?"双枪":selected.name) : "";
      hint.textContent=!options.some(opt=>!opt.disabled)?"当前没有可预选的技能":selected?.disabled ? status+" 本回合不可用，请换招" :
        (status ? "预选 "+status+" · " : "")+(result?.lost?"目标已阵亡，请重新选人":
          done?"继续后再确认出招":selected?.needsTarget && state.players.length>2
            ? "点选目标或按座位数字键":"随亮招更新可选范围 · 继续后再确认");
      render(grid,options,player,selected,state.ruleset==="melee",choose);
      if (touchLayout()) {
        if (selected?.needsTarget && !selected.disabled) {
          field.querySelectorAll(".circle-node").forEach(node=>{
            const p=state.players[Number(node.dataset.seat)];
            if (p?.alive && draft.targets.includes(p.id)) node.classList.add("plan-target");
          });
        }
        return;
      }
      if (!selected?.needsTarget || selected.disabled || state.players.length===2) return;
      const list=element("div","target-list");
      state.players.forEach((p,index)=>{
        if (p.id===owner.id || !p.alive) return;
        const btn=element("button","target-btn",(index+1)+" "+p.name);
        btn.type="button";
        btn.dataset.target=p.id;
        btn.classList.toggle("is-selected",draft.targets.includes(p.id));
        btn.onclick=()=>target(p,selected);
        list.append(btn);
      });
      area.hidden=false;
      area.append(list);
    }

    function keydown(event) {
      if (event.defaultPrevented || event.isComposing || event.target?.isContentEditable ||
          /^(INPUT|SELECT|TEXTAREA)$/.test(event.target?.tagName) ||
          document.body.classList.contains("settings-open") ||
          document.querySelector("#rulesOverlay:not([hidden]),#adminDialog:not([hidden]),dialog[open]") ||
          !options.length || Hotkeys.reserveModifier(event)) return;
      if (event.key==="Enter") return; // 只交给原来的「继续」处理
      if (event.key==="Escape") { event.preventDefault(); choose(null); return; }
      if (navigate(event,grid)) return;
      const player=displayPlayer(state.players[seat]);
      const visible=options.filter(o=>slot(o.type,player)===o.type && !o.dual);
      const opt=Hotkeys.actionByKey(visible,event.key,idOf(draft),event);
      const number=Hotkeys.targetIndexFromEvent(event);
      if (!opt && !number) return;
      event.preventDefault();
      if (event.repeat) return;
      if (opt) choose(opt);
      else target(state.players[number-1],options.find(o=>idOf(o)===idOf(draft)));
    }

    const changes=["bobozan:settingschange","bobozan:skillschange","bobozan:hotkeyschange"];
    document.addEventListener("keydown",keydown);
    changes.forEach(name=>document.addEventListener(name,refresh));
    refresh();
    return {
      revealStep(frame) {
        if (done || lastFrame===frame) return;
        lastFrame=frame;
        if (!frame) {
          positions=starting;
          refresh();
          return;
        }
        if (!cache.has(frame)) {
          let possible;
          if(frame.seats.every(p=>p.dead || p.skill || p.id===owner.id)) {
            // 全部亮招后结局已唯一确定，只读现有结果，不再模拟一遍。
            const actual=next();
            possible=new Set(actual && actual.players[seat]?.alive ?
              Engine.getLegalActions(actual,owner.id).map(idOf) : []);
          } else possible=possiblePositions(initial,seat,own,frame.seats,frame.batch);
          cache.set(frame,possible);
        }
        positions=cache.get(frame);
        refresh();
        reveal(grid);
      },
      stage(finished) {
        if (done===finished) return;
        done=finished;
        positions=starting;
        lastFrame=null;
        panel.classList.remove("watching");
        state=done?next():initial;
        refresh();
        reveal(grid);
      },
      close() {
        field.removeEventListener("click",touchTarget,true);
        field.removeEventListener("contextmenu",touchTarget,true);
        field.querySelectorAll(".plan-target").forEach(node=>node.classList.remove("plan-target"));
        document.removeEventListener("keydown",keydown);
        changes.forEach(name=>document.removeEventListener(name,refresh));
        panel.classList.remove("planning");
        area.replaceChildren();
        area.hidden=true;
        grid.replaceChildren();
        root.BoBoZanSkillTooltip?.hide();
        return draft;
      }
    };
  }

  function renderTouch(grid, layout, options, player, selected, button) {
    const planning = grid.closest(".choice-panel").classList.contains("planning");
    const pad = element("div","touch-pad " + layout);
    const header = element("div","touch-caption");
    const dual = options.find(o=>o.dual);
    const name = selected?.dual ? "双枪" : selected?.name;
    const needsSeat = selected?.needsTarget && !!dual;
    const caption = selected?.disabled ? "当前不可用，请换招" :
      selected ? name + " · " + (selected.cost ? selected.cost+" 攒" : "免费") +
        (needsSeat ? (selected.dual ? " · 再点取消" : selected.type==="qiang" && !dual.disabled ? " · 可选两人" : " · 点头像选人") : "") :
      player.flaw ? "破绽中 · 只能自爆或无行动" : "点选技能 · 长按查看说明";
    header.append(element("strong","",planning ? "预选" : "选招"),element("span","",caption));

    pad.append(header);
    const keys = element("div","touch-keys");
    function addGroup(index) {
      for (const id of touchGroups[index][1]) {
        const type = id==="buyFist" && player.hasFist ? "chargeFist" : id;
        const def = Engine.ACTIONS[type];
        const opt = options.find(o=>o.type===type && !o.dual) ||
          {type, name:def.name, cost:def.cost, disabled:true};
        keys.append(button(opt));
      }
    }
    const reserve = element("span","touch-reserve",planning ? "预选中" : "");
    if (layout==="fixed") {
      [0,1,3,2].forEach(addGroup);
      keys.append(reserve);
      pad.append(keys);
    } else {
      const tabs = element("div","touch-tabs");
      const footer = element("div","touch-footer");
      footer.append(element("span","touch-current",name ? "已选 · "+name : "尚未选择"),reserve);
      function switchTab(index) {
        grid.dataset.tab = String(index);
        keys.replaceChildren();
        addGroup(index);
        [...tabs.children].forEach((tab,i)=>tab.setAttribute("aria-pressed",String(i===index)));
      }
      touchGroups.forEach(([label],index)=>{
        const tab=element("button","touch-tab",label);
        tab.type="button";
        tab.onclick=()=>switchTab(index);
        tabs.append(tab);
      });
      switchTab(Number(grid.dataset.tab || 0));
      pad.append(keys,tabs,footer);
    }
    grid.append(pad);
  }

  function render(grid, options, player, selected, melee, pick) {
    // 两种耗攒方案仍供规则和 AI 使用，所有布局只展示一个枪位。
    const scroll = grid.scrollTop;
    const touch = touchLayout();
    if (!touch) options = options.filter(o=>!o.dual);
    const keyboard = !!touch || (Hotkeys.desktop() && Board.getSettings().skillLayout==="keyboard");
    if (selected || !options.some(o=>idOf(o)===grid.dataset.invalid && o.disabled)) delete grid.dataset.invalid;
    if (!selected && grid.dataset.invalid) selected=options.find(o=>idOf(o)===grid.dataset.invalid);
    if (Hotkeys.desktop() || touch) root.BoBoZanSkillTooltip?.hide();
    grid.replaceChildren();
    const groups = Skills.getGroups();
    const groupOf = new Map(groups.flatMap(group => group.types.map(type => [type, group.key])));
    groupOf.set("useTemporary", "exclusive");
    const temporary = options.find(opt => opt.type === "useTemporary");

    function button(opt, key) {
      const active = selected?.type === opt.type;
      const name = opt.dual ? "双枪" : touch && opt.type==="useTemporary" && !opt.storedType ? "背包" : opt.name;
      const emoji = Skills.getSkill(opt.storedType || opt.type).emoji;
      const amount = active ? selected.cost : opt.cost;
      const cost = amount ? amount + " 攒" : "免费";
      const btn = element("button", keyboard ? "play-key" : "action-card cat-" + opt.category);
      btn.type = "button";
      btn.disabled = !!opt.disabled;
      btn.dataset.action = opt.type + (opt.dual ? ":dual" : "");
      btn.classList.toggle("is-selected", active);
      btn.setAttribute("aria-pressed", String(active));
      btn.setAttribute("aria-label", [key, name, cost].filter(Boolean).join(" "));
      const icon = element("span", "skill-emoji", emoji);
      icon.setAttribute("aria-hidden", "true");
      Hotkeys.paint(btn, groupOf.get(opt.type), opt.storedType);
      if (touch) {
        btn.classList.add("touch-key");
        btn.append(element("span","play-key-name",name), icon);
      } else if (keyboard) {
        btn.append(element("kbd", "", key), icon, element("span", "play-key-name", name));
      } else {
        const top = element("span", "action-top");
        const title = element("span", "action-name");
        if (key) title.append(element("span", "action-key", key));
        title.append(icon, name);
        top.append(title, element("span", "action-cost", cost));
        btn.append(top, element("span", "action-brief", opt.brief), element("span", "action-desc", opt.desc));
      }
      btn.onclick = () => pick(touch && active ? null : opt);
      root.BoBoZanSkillTooltip?.attach(btn, opt);
      return btn;
    }

    if (touch) {
      renderTouch(grid,touch,options,player,selected,button);
    } else if (!keyboard) {
      if (!melee) Board.renderTemporarySlot(grid, player, temporary,
        selected?.type === "useTemporary", () => pick(temporary));
      for (const group of groups) {
        const cards = element("div", "action-row-cards");
        for (const opt of options) {
          if (groupOf.get(opt.type) === group.key) cards.append(button(opt, Hotkeys.keyFor(opt.type)));
        }
        if (!cards.childElementCount) continue;
        const row = element("div", "action-row");
        const label = element("div", "action-row-label", group.name);
        label.title = group.desc || "";
        row.append(label, cards);
        grid.append(row);
      }
    } else {
      const panel = element("div", "play-keyboard");
      const slots = new Map();
      const extra = [];
      for (const opt of options) {
        if (opt.type === (player.hasFist ? "buyFist" : "chargeFist")) continue;
        const key = Hotkeys.keyFor(opt.type);
        if (!key) extra.push(opt);
        else if (!slots.has(key)) slots.set(key, opt);
        else if (slots.get(key).disabled && !opt.disabled) {
          extra.push(slots.get(key));
          slots.set(key, opt);
        } else extra.push(opt);
      }
      if (!melee && !temporary) {
        const key = Hotkeys.keyFor("useTemporary");
        if (key && !slots.has(key)) slots.set(key, { type: "useTemporary", name: "临时槽", disabled: true });
      }
      for (const { keys } of Hotkeys.rows) {
        const row = element("div", "play-key-row");
        for (const key of keys) {
          const opt = slots.get(key);
          row.append(opt ? button(opt, key) : element("span", "play-key empty-key", key));
        }
        panel.append(row);
      }
      if (extra.length) {
        const row = element("div", "play-key-row extra-keys");
        extra.forEach(opt => row.append(button(opt, Hotkeys.keyFor(opt.type))));
        panel.append(row);
      }
      grid.append(panel);
    }
    const cursor=grid.querySelector("button.is-selected:disabled");
    if (cursor) cursor.classList.add("unavailable-cursor");
    grid.scrollTop = scroll;
  }

  function reveal(grid) {
    const selected = grid.querySelector("button.is-selected");
    if (!selected) return;
    const box = grid.getBoundingClientRect();
    const item = selected.getBoundingClientRect();
    if (item.top < box.top) grid.scrollTop += item.top - box.top - 4;
    else if (item.bottom > box.bottom) grid.scrollTop += item.bottom - box.bottom + 4;
  }

  // 按实际换行后的坐标导航。只搜索技能区，座位数字键另行处理。
  function navigate(event, grid) {
    if (!Hotkeys.desktop() || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return false;
    event.preventDefault();
    const all = [...grid.querySelectorAll("button")];
    const buttons = all.filter(btn=>!btn.disabled);
    const current = grid.querySelector("button.is-selected");
    if (!current) buttons[0]?.click();
    else {
      const rect = current.getBoundingClientRect();
      const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
      const sign = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
      const candidates = buttons.map(btn => {
        const box = btn.getBoundingClientRect();
        const x = box.left + box.width / 2 - rect.left - rect.width / 2;
        const y = box.top - rect.top;
        return { btn, x, y };
      });
      const ahead = candidates.filter(({ x, y }) => horizontal ? Math.abs(y) < 2 && sign * x > 0 : sign * y > 2);
      ahead.sort((a, b) => Math.abs(a.y) - Math.abs(b.y) || Math.abs(a.x) - Math.abs(b.x));
      let next = ahead[0]?.btn;
      if (!next && (horizontal || current.disabled)) {
        const index=all.indexOf(current);
        const ordered=sign>0 ? all.slice(index+1) : all.slice(0,index).reverse();
        next=ordered.find(btn=>!btn.disabled);
        if (!next && current.disabled) next=sign>0 ? buttons[0] : buttons.at(-1);
      }
      next?.click();
    }
    reveal(grid);
    return true;
  }

  root.BoBoZanPicker = { touchLayout, gunTargets, possiblePositions, watch, render, navigate, reveal, optionsFor, startPlan, restore };
})(window);
