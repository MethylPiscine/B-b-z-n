/* 圆桌选招与结算。只读事件，既不重新判定技能，也不读取终局血量。 */
(function (root) {
  "use strict";
  const Engine = root.BoBoZan;
  const Skills = root.BoBoZanSkills;
  const Board = root.BoBoZanBoard;
  const paint = root.BoBoZanHotkeys.paint;
  const active = new WeakMap();
  const reduced = () => !!root.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const family = skill => Skills.getGroups().find(g => g.types.includes(skill))?.key || "exclusive";
  const name = skill => Skills.getSkill(skill).name || skill;
  const guards = new Set(["zan", "zan10", "zanInf"]);
  const invalid = { flaw: "破绽限制", cost: "攒不足", target: "目标无效", targets: "双目标无效", unavailable: "技能不可用" };
  function box(tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function svg(tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    return el;
  }
  function tint(node, skill, temporary) {
    paint(node, family(skill), temporary ? skill : null);
  }

  function toward(a,b,distance) {
    const length=Math.hypot(b.x-a.x,b.y-a.y)||1;
    return {x:a.x+(b.x-a.x)*distance/length,y:a.y+(b.y-a.y)*distance/length};
  }
  const xy=p=>p.x+","+p.y;
  function lane(layer,a,b,flash=false,draft=false) {
    if(!a || !b || a===b) return;
    const start=toward(a,b,a.radius+7), end=toward(b,a,b.radius+7);
    const d="M"+xy(start)+" L"+xy(end);
    const g=svg("g",{class:"siphon"+(flash?" flashing":"")+(draft?" draft":"")});
    tint(g,"absorb");
    g.append(svg("path",{d,class:"rim"}),svg("path",{d,class:"channel"}),
      svg("path",{d:"M-14 -9 L2 0 L-14 9 Z",class:"mouth",
        transform:"translate("+xy(end)+") rotate("+Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI+")"}));
    layer.prepend(g);
    return d;
  }

  // 转弯前保持原攻击弧线。吸目标时，转弯点接入目标与吸取者之间的直线。
  function bentAttack(a,b,original,via,track,field) {
    const dx=original.x-a.x, dy=original.y-a.y, len=Math.hypot(dx,dy)||1;
    const bend=Math.min(len*.32,field.clientHeight*.31)+track*18;
    const ctrl={x:(a.x+original.x)/2-dy/len*bend,y:(a.y+original.y)/2+dx/len*bend};
    const start=toward(a,ctrl,a.radius+6);
    const turn=toward(original,ctrl,original.radius+12);
    const join=via===original?toward(original,b,original.radius+10):turn;
    const end=toward(b,join,b.radius+6);
    const mid=via===original?join:{x:(turn.x+end.x)/2+(end.y-turn.y)*.16,y:(turn.y+end.y)/2-(end.x-turn.x)*.16};
    const head="M"+xy(start)+" Q"+xy(ctrl)+" "+xy(turn);
    const tail=via===original?" Q"+xy(toward(turn,join,Math.hypot(join.x-turn.x,join.y-turn.y)/2))+" "+xy(join)+" L"+xy(end):
      " Q"+xy(mid)+" "+xy(end);
    return {head,tail,end,mid,turn};
  }

  function transfers(field,layer,anchors,effects) {
    const drawn=new Set(),counts=new Map();
    for(const f of effects.flows) {
      const a=anchors.get(f.from), b=anchors.get(f.to);
      if(!a || !b || a===b) continue;
      const key=f.back?f.to+"/"+f.from:f.from+"/"+f.to;
      if(!drawn.has(key)) {
        lane(layer,f.back?b:a,f.back?a:b,f.flash);
        if(effects.mixed && ["coin","∞"].includes(f.glyph)) layer.firstElementChild.classList.add("split-lane");
      }
      drawn.add(key);
      if(f.flash) continue;
      const count=f.count||1;
      const n=counts.get(key)||0;
      counts.set(key,n+1);
      for(let j=0;j<count;j++) {
        const coin=f.glyph==="coin";
        const token=box("span","flying-piece"+(coin?" zan-icon":""),coin?"":f.glyph);
        const start=toward(a,b,a.radius+8), end=toward(b,a,b.radius+8);
        token.style.offsetPath='path("M'+xy(start)+' L'+xy(end)+'")';
        let delay=.045+Math.min(.19,n*.08), duration=.32;
        if(f.depth) {
          duration=.78/effects.depth;
          delay=.04+(f.depth-1)*duration;
        } else if(f.afterDeath) { delay=.72; duration=.21; }
        else if(f.store) { delay=.12; duration=.38; }
        else if(f.fist) { duration=.28; }
        else if(count>1) { delay+=.37*j/(count-1); duration=.33; }
        if(f.glyph==="✊") {
          delay*=effects.fistTime;
          duration*=effects.fistTime;
        }
        if(effects.mixed && (coin || f.glyph==="∞")) {
          delay=.57+delay*.47;
          duration*=.47;
        }
        token.style.setProperty("--start",delay);
        token.style.setProperty("--travel",duration);
        field.append(token);
      }
    }
    for(const id of effects.halos) {
      const a=anchors.get(id);
      const direction=a.y<field.clientHeight/2?1:-1;
      const y=a.y+direction*(a.radius+9), span=Math.min(104,field.clientHeight*.24)*direction;
      const d="M"+(a.x-14)+","+y+" c-55,"+span+" 83,"+span+" 28,0";
      const g=svg("g",{class:"route backlash"});
      tint(g,"sheshen");
      g.append(svg("path",{d,class:"route-line",pathLength:100}),
        svg("path",{d:"M-9 -6 L2 0 L-9 6 Z",class:"route-tip",
          transform:"translate("+(a.x+14)+","+y+") rotate("+(-direction*120)+")"}));
      layer.append(g);
    }
  }

  // 两端截到头像外沿，反向路径自动弯向另一侧。多发改到同一目标时分轨。
  function draw(field, anchors, routes, preview, effects) {
    field.querySelector(".motion-lines")?.remove();
    const layer = svg("svg", { class: "motion-lines", "aria-hidden": "true" });
    field.querySelectorAll(".flying-piece").forEach(el=>el.remove());
    if(effects) transfers(field,layer,anchors,effects);
    const counts = new Map(), movingLabels=[];
    for (const route of routes) {
      const a = anchors.get(route.from), b = anchors.get(route.to);
      if (!a || !b || a === b) continue;
      if(route.skill==="absorb") { lane(layer,b,a,false,preview); continue; }
      const dx = b.x-a.x, dy = b.y-a.y, length = Math.hypot(dx,dy);
      if (!length) continue;
      const pair = JSON.stringify([route.from,route.to]);
      const track = counts.get(pair) || 0;
      counts.set(pair,track+1);
      const bend = route.clash || route.kind==="return" ? 0 : Math.min(length*.32, field.clientHeight * .31) + track*23;
      const cx = (a.x+b.x)/2 - dy/length*bend, cy = (a.y+b.y)/2 + dx/length*bend;
      function edge(p) {
        const k = (p.radius+6)/Math.hypot(cx-p.x,cy-p.y);
        return [p.x+(cx-p.x)*k, p.y+(cy-p.y)*k];
      }
      const [x,y] = edge(a);
      let [u,v] = edge(b);
      const g = svg("g", { class: "route " + route.kind, "data-skill": route.skill });
      tint(g, route.skill, route.temporary);
      let d = route.kind==="return" ? "M"+x+","+y+" L"+u+","+v : "M"+x+","+y+" Q"+cx+","+cy+" "+u+","+v;
      let angle = Math.atan2(v-cy,u-cx)*180/Math.PI;
      if(route.clash) g.classList.add("clash",route.clash);
      if(route.clash==="mutual") {
        // 各画半段，箭头随进度在中点会合，不影响同一招的其他目标。
        const half="M"+x+","+y+" L"+cx+","+cy;
        const tip=svg("path",{class:"route-tip",d:"M-11,-5 L0,0 L-11,5 L-8,0 Z"});
        g.append(svg("path",{class:"route-line",d:half,pathLength:100}),tip);
        movingLabels.push(t=>{
          const k=Math.min(1,t/.22);
          tip.setAttribute("transform","translate("+(x+(cx-x)*k)+","+(y+(cy-y)*k)+") rotate("+angle+")");
        });
        if(route.mark) {
          const label=svg("text",{x:cx,y:cy,class:"route-label"});
          label.textContent=route.mark;
          g.append(label);
        }
        layer.append(g);
        continue;
      }
      let turn, firstSegment;
      if(route.via && route.original===route.to) {
        // 吸取者就是原目标，弹道与吸的通路完全重合。
        d=lane(layer,a,b);
        g.classList.add("rerouted");
        const end=toward(b,a,b.radius+7);
        u=end.x; v=end.y;
        turn={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
        firstSegment="M"+xy(toward(a,b,a.radius+7))+" L"+xy(turn);
        angle=Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;
      }
      if(route.via && anchors.has(route.original) && route.original!==route.to) {
        const original=anchors.get(route.original), via=anchors.get(route.via);
        lane(layer,via,b);
        const path=bentAttack(a,b,original,via,track,field);
        turn=path.turn;
        d=path.head+path.tail;
        u=path.end.x; v=path.end.y;
        angle=Math.atan2(v-path.mid.y,u-path.mid.x)*180/Math.PI;
        g.classList.add("rerouted");
        firstSegment=path.head;
      }
      g.append(svg("path", { d, class: "line-shadow" }),
        svg("path", { d, class: preview ? "route-draft" : "route-line", pathLength: 100 }),
        svg("path", { d: "M-11,-5 L1,0 L-11,5 L-8,0 Z", class: "route-tip",
          transform: "translate("+u+","+v+") rotate("+angle+") scale("+(route.kind==="declare" ? .8 : 1)+")" }));
      if (!preview && route.kind!=="declare" && !reduced()) {
        const pulse=svg("circle",{r:4.5,class:"route-pulse"});
        pulse.style.offsetPath='path("'+d+'")';
        g.append(pulse);
      }
      if (!preview && route.mark && (turn || routes.length <= 10 &&
          (field.clientWidth>600 || routes.length<=3 || route.kind==="return"))) {
        const label = svg("text", { x: turn ? (turn.x+u)/2 : (x+2*cx+u)/4, y: turn ? (turn.y+v)/2 : (y+2*cy+v)/4, class: "route-label" });
        label.textContent = route.mark;
        g.append(label);
      }
      if(firstSegment && route.skill==="dian" && route.kind==="hit" && !reduced()) {
        const line=g.querySelector(".route-line"), head=svg("path",{d:firstSegment});
        const label=g.querySelector(".route-label");
        if(line.getTotalLength && label && !field.classList.contains("still")) {
          label.classList.replace("route-label","turn-value");
          const total=line.getTotalLength(), at=head.getTotalLength();
          movingLabels.push(t=>{
            const distance=total*Math.min(.88,t/.55);
            const point=line.getPointAtLength(distance);
            label.setAttribute("x",point.x+9);
            label.setAttribute("y",point.y-9);
            label.textContent=distance<Math.min(at,total*.87)?"1":"12";
          });
        }
      }
      layer.append(g);
    }
    field.prepend(layer);
    return ratio=>movingLabels.forEach(move=>move(ratio));
  }

  function anchorsOf(field, players) {
    const anchors = new Map();
    field.querySelectorAll(".circle-avatar").forEach((icon,i) => {
      const node = icon.closest(".circle-node");
      anchors.set(players[i].id, {
        x: node.offsetLeft, y: node.offsetTop - node.offsetHeight/2 + icon.offsetTop + icon.offsetHeight/2,
        radius: icon.offsetWidth/2
      });
    });
    return anchors;
  }

  function preview(field, players, opts) {
    const seat = opts.activeSeat, player = players[seat], opt = opts.option;
    if (!player?.alive) return;
    const skill = opt.storedType || opt.type;
    const def = Engine.ACTIONS[skill];
    if (!def) return;
    const icons = [...field.querySelectorAll(".circle-avatar")];
    const avatar = icons[seat];
    tint(avatar, skill, opt.storedType);
    if (def.category === "defense" || guards.has(skill)) avatar.classList.add("draft-skill");
    avatar.dataset.skill = skill;
    let targets = opts.selectedTarget ? [opts.selectedTarget] : opts.selectedTargets || [];
    if (def.target === "all") targets = players.filter(p => p.alive && p !== player).map(p => p.id);
    if (skill === "selfdestruct") targets = Engine.neighborsOf({players},player.id).filter(id => players.find(p => p.id === id)?.alive);
    if (!targets.length) return;
    field.classList.add("with-draft");
    function drawPreview() {
      draw(field, anchorsOf(field,players), targets.map(to => ({from:player.id,to,skill,temporary:opt.storedType,kind:"preview"})), true);
    }
    drawPreview();
    if (root.ResizeObserver) {
      const observer=new ResizeObserver(drawPreview);
      observer.observe(field);
      active.set(field,()=>observer.disconnect());
    }
  }

  function declaration(e, reason) {
    if (reason) return invalid[reason] || invalid.unavailable;
    if (e.fromTemporary) return "背包清空 · 免费" + (e.aoeForm ? (e.aoeForm === "single" ? " · 单体" : " · 群体") : "");
    if (e.skill === "chargeFist") return e.readyBefore ? "续蓄" : "开始蓄力";
    if (e.skill === "punch") return "消耗一拳";
    if (e.skill === "buyFist") return "等待购拳";
    if (e.skill === "selfdestruct") return "等待引爆";
    if (e.skill === "absorb") return "锁定目标";
    if (guards.has(e.skill)) return "待结算";
    if (e.skill === "noop") return "本轮休息";
    if (e.aoeForm) return e.aoeForm === "single" ? "单体" : "群体";
    return "";
  }

  // 只编排引擎已经给出的结果。跨速度保存改道依据，实际到攻击轮才发射。
  function planEffects(tier, events, routes, seats, redirects, note) {
    const flows=[], bombs=[], bursts=[], halos=[], gains=[], spent=[], interruptions=[];
    const depths=new Map();
    const seat=id=>seats.find(p=>p.id===id);
    const flow=(from,to,glyph,details={})=>flows.push({from,to,glyph,...details});
    const redirectKey=e=>JSON.stringify([e.attackerId,e.skill,e.originalTargetId,e.targetId]);
    for (const e of events) {
      const {playerId:id, targetId:to, absorberId:receiver, skill}=e;
      switch (e.kind) {
        case "hit":
          if (tier==="fistWind") flow(e.viaId,to,skill==="chargeFist"?"💪":"👊",{damage:e.damage});
          if (tier==="selfdestruct" && e.attackerId===to) bursts.push(to);
          if (e.partial) {
            const winning=routes.find(r=>r.from===e.attackerId && r.to===to && r.skill===skill);
            const losing=routes.find(r=>r.from===to && r.to===e.attackerId && ["cancel","block"].includes(r.kind));
            if (winning && losing) {
              winning.clash="win"; losing.clash="lose";
              losing.mark="";
              note(e.attackerId,"部分抵消");
            }
          }
          break;
        case "interrupt": interruptions.push(id); break;
        case "transfer": {
          const depth=(depths.get(id)||0)+1;
          depths.set(to,depth);
          bombs.push({from:id,to,depth});
          flow(id,to,"💣",{depth});
          break;
        }
        case "silence":
          if (e.reason==="xiwang") {
            halos.push(id);
            note(id,"反噬 · 后置破绽 1 回合");
          }
          break;
        case "store":
          flow(to,receiver,Skills.getSkill(skill).emoji,{store:true});
          gains.push(receiver);
          break;
        case "retain": case "noStore":
          flow(to,receiver,"",{flash:true});
          if(e.kind==="noStore") note(receiver,e.reason==="reflectSpent"?"反弹已耗尽":"未夺取技能");
          break;
        case "redirect":
          redirects.set(redirectKey(e),e.viaId);
          note(to,"承接"+name(skill));
          break;
        case "fist":
          if(id!==e.sourceId) flow(e.sourceId,id,"✊",{fist:true});
          if(e.count>1) spent.push(id);
          if(e.returned) for(const other of events.filter(o=>o.kind==="fist" && o.sourceId===id && o.playerId!==id))
            flow(other.playerId,id,"✊",{back:true,afterDeath:true});
          break;
        case "infinity": case "gain":
          if(tier==="absorbZan") flow(e.sourceId,id,e.kind==="gain"?"coin":"∞",{count:e.amount||1});
          break;
      }
      if (e.redirected && e.kind!=="redirect") {
        const path=routes.find(r=>!r.via && r.from===e.attackerId && r.to===to && r.skill===skill);
        if(path) Object.assign(path,{via:redirects.get(redirectKey(e))||e.originalTargetId,original:e.originalTargetId});
      }
    }
    for(const r of routes) {
      if(r.kind!=="cancel" || r.clash) continue;
      const other=routes.find(o=>o.kind==="cancel" && !o.clash && o.skill===r.skill &&
        o.from===r.to && o.to===r.from);
      if(!other) continue;
      r.clash=other.clash="mutual";
      other.mark="";
    }
    // 已失去全部接收者的资源只演示回流，不在速度 12 提前给攒。
    for(const e of events) {
      if(tier!=="absorbZan" || e.kind!=="withdraw" || e.reason!=="absorberDead") continue;
      const owner=seat(e.targetId);
      if(!owner || owner.dead || owner.silenced || events.some(o=>o.kind==="split" && o.playerId===owner.id ||
        o.kind==="fist" && o.sourceId===owner.id && o.playerId!==owner.id)) continue;
      flow(e.absorberId,owner.id,e.skill==="buyFist"?"✊":e.skill==="zanInf"?"∞":"coin",{back:true});
      note(owner.id,"资源回流");
    }
    const mixed=events.some(e=>e.kind==="fist") && events.some(e=>e.kind==="split");
    // 每个资源来源只碎一次。回流的攒在下一档才实际到账。
    const broken=new Set(), collected=new Set(), restored=new Set();
    for(const e of events) {
      if(e.kind==="release" && e.reason==="silence" || e.kind==="split") broken.add(e.playerId);
      if(e.kind==="fist" && e.playerId!==e.sourceId) broken.add(e.sourceId);
      const own=e.sourceId===e.playerId && (e.kind==="gain" && e.gained>0 ||
        e.kind==="infinity" || e.kind==="fist" && e.count===1);
      if(own || e.kind==="charge" && e.ready) collected.add(e.playerId);
    }
    for(const f of flows) if(f.back) {
      broken.add(f.to);
      restored.add(f.to);
    }
    const fistTime=mixed ? .58 : flows.some(f=>f.afterDeath) ? .72 : 1;
    return {flows,bombs,bursts,halos,gains,spent,interruptions,mixed,fistTime,broken,collected,restored,depth:Math.max(1,...depths.values())};
  }

  // 每一帧保存独立的座位状态，允许回看任一判定轮，不从画面逆推数值。
  function framesFor(round, players, before = []) {
    const seats = players.map((p,i) => {
      const old=before.find(item=>item.id===p.id);
      return {...old,id:p.id,seat:i,name:p.name,dead:true,hp:0,zan:old?.zan ?? 0};
    });
    const by = new Map(seats.map(p => [p.id,p]));
    const reasons = new Map();
    const frames = [];
    const tiers = new Map(), redirects=new Map();
    for (const e of round.events) {
      if (e.speed == null && !(e.kind==="charge" && e.ready)) continue;
      if (!tiers.has(e.tier)) tiers.set(e.tier, []);
      tiers.get(e.tier).push(e);
    }
    for (const [tier, events] of tiers) {
      const routes = [], notes = new Map(), updates = [];
      function note(id, text) {
        if (!text || !by.has(id)) return;
        if (!notes.has(id)) notes.set(id,new Set());
        notes.get(id).add(text);
      }
      function route(from,to,skill,kind,mark) {
        const source = by.get(from);
        if (source && by.has(to) && from !== to)
          routes.push({from,to,skill,kind,mark,temporary:source.temporary && source.skill === skill});
      }
      for (const e of events) {
        const p = by.get(e.playerId);
        switch (e.kind) {
          case "invalid": reasons.set(e.playerId,e.reason); break;
          case "action": {
            const skill = e.skill;
            Object.assign(p,{skill, dead:false, hp:e.hp, zan:e.zanAfter, infinity:e.infinity,
              zanBefore:e.zanBefore, hasFist:e.hasFist, chargedRound:e.chargedRound,
              fistsReceived:e.skill === "punch" ? 1 : p.fistsReceived,
              temporarySkill:e.fromTemporary ? null : p.temporarySkill,
              temporary:e.fromTemporary, dual:e.targets.length === 2, guard:e.defense || (guards.has(skill) ? skill : null),
              targets:e.targets, aoe:e.aoeForm, cost:e.cost, flaw:e.flaw});
            note(p.id,declaration(e,reasons.get(p.id)));
            if (e.cost) note(p.id,"−"+e.cost+" 攒");
            if (e.infinity && Engine.ACTIONS[skill].cost && !e.fromTemporary) note(p.id,"∞ 免耗");
            break;
          }
          case "hit": case "block": case "miss": case "reflect": case "cancel": {
            if (e.kind === "cancel" && p) {
              p.cancelled = true;
              note(p.id,e.reason === "absorbed" ? "被吸走" : "未发动");
              if (p.guard === "reflect") updates.push(() => p.guard=null);
              break;
            }
            const partial = e.partial || (e.kind === "reflect" && e.remaining);
            const mark = { block:"抵挡", miss:"落空", cancel:"抵消", reflect:String(e.damage),
              hit:partial ? e.baseDamage+" → "+e.damage : String(e.damage) }[e.kind];
            if(tier!=="fistWind") route(e.attackerId,e.targetId,e.skill,e.kind,mark);
            if (e.kind === "reflect") {
              route(e.targetId,e.attackerId,"reflect","return","返 "+e.reflected);
              note(e.targetId,"反弹 "+e.reflected);
            }
            if ((e.kind === "block" || (e.kind === "cancel" && e.reason!=="mutual")) &&
                !events.some(other=>other.partial && other.attackerId===e.targetId && other.targetId===e.attackerId))
              note(e.targetId,mark);
            if (e.kind === "miss") note(e.attackerId,mark);
            if (partial) note(e.targetId,e.kind === "reflect" ? "自受 "+e.remaining : "部分抵消");
            break;
          }
          case "damage": case "death":
            if (e.kind === "death") updates.push(() => p.guard=null);
            note(p.id, e.damage === "Infinity" ? "∞ 伤害" : "−"+e.loss+" 血");
            if (e.overkill && e.overkill !== "Infinity") note(p.id,"溢伤 "+e.overkill);
            p.hpBefore=e.hpBefore;
            p.hp=e.hpAfter;
            p.dead=e.kind === "death";
            break;
          case "gain":
            p.zan=e.after;
            note(p.id,e.gained ? "+"+e.gained+" 攒" : "已满 +0");
            if (e.amount > e.gained && e.gained) note(p.id,"上限 "+e.cap);
            break;
          case "infinity": p.infinity=true; note(p.id,"获得 ∞ 攒"); break;
          case "pendingFlaw": p.pendingFlaw=e.after; note(p.id,"后置破绽 ×"+e.amount); break;
          case "silence": p.silenced=true; note(p.id,"沉默"); break;
          case "release":
            if (e.reason === "silence") { note(p.id,"破防"); updates.push(() => p.guard=null); }
            break;
          case "reflectSpent": note(p.id,"反弹耗尽"); updates.push(() => p.guard=null); break;
          case "fist": p.fistsReceived=e.count; p.hasFist=e.count===1; note(p.id,e.count > 1 ? "第二拳" : "获得一拳"); break;
          case "charge": if(e.ready) note(p.id,"蓄力成功"); break;
          case "interrupt": p.chargedRound=null; note(p.id,"蓄力中断"); break;
          case "store": by.get(e.absorberId).temporarySkill=e.skill; note(e.absorberId,"存入"+name(e.skill)); break;
          case "transfer": note(e.targetId,"接过自爆"); break;
          case "redirect": break; // 速度 8 标记，实际速度轮发射
          case "retain": note(e.targetId,"保留"+name(e.skill)); break;
          case "split": p.distributed=true; p.guard=null; note(p.id,"被吸走"); break;
        }
      }
      if (tier === "declare") {
        for (const p of seats) {
          if (p.dead) continue;
          const targets = p.aoe ? seats.filter(t => !t.dead && t!==p).map(t=>t.id) : p.targets;
          for (const id of targets) route(p.id,id,p.skill,"declare",p.skill === "absorb" ? "吸" : "");
        }
      }
      if(tier==="end") for(const p of seats) p.guard=null;
      const effects=planEffects(tier,events,routes,seats,redirects,note);
      if (!routes.length && !notes.size && tier !== "declare") continue;
      const snapshot = seats.map(p => ({...p,notes:[...(notes.get(p.id)||[])]}));
      for (const update of updates) update();
      for (const p of snapshot) p.afterGuard = by.get(p.id).guard;
      frames.push({tier,speed:events[0].speed,seats:snapshot,routes,effects,
        lines:round.log.filter(line=>line.tier===tier).map(line=>line.text)});
      for (const p of seats) delete p.hpBefore;
    }
    return frames;
  }

  // 声明的拆分只影响展示。同速攻击实际结算始终共享一个帧。
  function stepsFor(round, players, before = []) {
    const frames = framesFor(round,players,before);
    if (!frames.length || frames[0].tier !== "declare") return [];
    const first = frames.shift();
    const alive = first.seats.filter(p => !p.dead);
    const groups = [
      ["防御",alive.filter(p => Engine.ACTIONS[p.skill].category === "defense"),900],
      ["资源",alive.filter(p => guards.has(p.skill) || p.skill === "buyFist"),900],
      ["其他",alive.filter(p => ["absorb","chargeFist","selfdestruct","noop"].includes(p.skill)),800]
    ];
    const attacks = alive.filter(p => Engine.ACTIONS[p.skill].category === "attack");
    attacks.sort((a,b) => Engine.ACTIONS[a.skill].speed-Engine.ACTIONS[b.skill].speed || a.seat-b.seat);
    for (const p of attacks) groups.push([(p.seat+1)+"号 · "+skillTitle(p),[p],700]);
    const steps = [], shown=new Set();
    for (const [batch,[title,group,duration]] of groups.entries()) {
      if (!group.length) continue;
      const ids=new Set(group.map(p=>p.id));
      group.forEach(p=>shown.add(p.id));
      const seats=first.seats.map(p=>{
        if (p.dead) return p;
        if (shown.has(p.id)) return {...p, announcing:ids.has(p.id), notes:ids.has(p.id)?p.notes:[]};
        const old=before.find(o=>o.id===p.id);
        return {...p, notes:[], skill:null, guard:null, afterGuard:null, zan:p.zanBefore,
          temporarySkill:p.temporary?p.skill:p.temporarySkill, hasFist:old?.hasFist ?? (p.skill==="punch" || p.hasFist),
          chargedRound:old?.chargedRound ?? (p.readyBefore ? round.round-1 : null)};
      });
      const lines=round.log.filter(l=>{
        if (l.tier==="start") return !steps.length;
        return l.tier==="declare" && (ids.has(l.playerId) || (!steps.length && l.kind==="death"));
      }).map(l=>l.text);
      steps.push({...first,title:"声明 · "+title,batch,duration,seats,lines,routes:first.routes.filter(r=>ids.has(r.from))});
    }
    for (const frame of frames) {
      const tier=Engine.SPEED_TIERS.find(t=>t.key===frame.tier);
      // 多人群攻只拆路径展示。对撞、反弹与发起路径同批，所有状态更新仍在同一帧。
      const groups=new Map();
      for(const r of frame.routes) {
        const p=frame.seats.find(p=>p.id===r.from);
        if(p?.aoe==="group" && r.skill===p.skill) groups.set(p.id,p);
      }
      if(groups.size>1) {
        const before=steps.at(-1).seats.map(p=>({...p,notes:[],announcing:false,
          hpBefore:null,guard:p.afterGuard}));
        const shown=new Set();
        const batches=[];
        for(const p of groups.values()) {
          const routes=frame.routes.filter(r=>!shown.has(r) && r.from===p.id && r.skill===p.skill);
          for(const r of routes.slice()) {
            if(!r.clash && r.kind!=="reflect") continue;
            const other=frame.routes.find(o=>o.from===r.to && o.to===r.from &&
              (r.clash?o.clash:o.kind==="return") && !shown.has(o) && !routes.includes(o));
            if(other) routes.push(other);
          }
          if(!routes.length) continue;
          routes.forEach(r=>shown.add(r));
          batches.push({routes,label:(p.seat+1)+" 号 · "+skillTitle(p)});
        }
        const rest=frame.routes.filter(r=>!shown.has(r));
        if(rest.length) batches.push({routes:rest,label:"其他同速攻击"});
        if(batches.length>1) {
          const effects=planEffects(frame.tier,[],[],[],new Map(),()=>{});
          batches.forEach(({routes,label},i)=>steps.push({...frame,routes,seats:before,effects,
            title:frame.speed+" · "+label+" ("+(i+1)+"/"+batches.length+")",lines:[],duration:950,displayOnly:true}));
          steps.push({...frame,routes:[],title:frame.speed+" · 同速结算",duration:1200});
          continue;
        }
      }
      steps.push({...frame,title:frame.tier==="end"?"回合结束 · 蓄力":frame.speed+" · "+(tier?.name || frame.tier),duration:Math.max(1500,frame.effects.depth*620,frame.effects.mixed?3000:frame.effects.spent.length?2700:0,frame.tier==="absorbZan"?1850:0)});
    }
    return steps;
  }

  function skillTitle(p) {
    return (p.temporary?"背包 · ":"")+(p.dual?"双枪":name(p.skill));
  }

  function stop(bar) {
    const draft=active.get(bar)?.();
    active.delete(bar);
    bar.classList.remove("motion-complete");
    bar.hidden=true;
    return draft;
  }

  function clearPreview(field) {
    active.get(field)?.();
    active.delete(field);
  }

  function play(bar,round,players,me,{before=[],ruleset="standard",plan,autoContinue,replay}={}) {
    stop(bar);
    const screen=replay?.screen || bar.closest("#gameScreen");
    const field=screen.querySelector(".circle-board");
    const phase=replay?.phase || screen.querySelector(".game-stage-head .phase-pill");
    const controls=replay ? box("div","") : bar.querySelector(".motion-controls");
    const panel=screen.querySelector(".choice-panel");
    const log=replay?.log || screen.querySelector(".log-list");
    const logTag=replay?.logTag || screen.querySelector(".log-panel .panel-tag");
    const casters=new Set(round.events?.filter(e=>e.kind==="action" && e.skill==="sheshen").map(e=>e.playerId));
    const steps=replay?.steps || (round.events ? stepsFor(round,players,before) : []);
    bar.hidden=false;
    if (!steps.length) { phase.textContent="结算完成"; bar.classList.add("motion-complete"); return; }
    root.BoBoZanSkillTooltip?.hide();
    clearPreview(field);
    if (field.querySelectorAll(".circle-node").length!==players.length) {
      Board.render(field,players,{round:round.round,ruleset,mySeat:me});
    }
    field.querySelector(".motion-lines")?.remove();
    field.classList.remove("with-draft");
    const nodes=[...field.querySelectorAll(".circle-node")];
    const icons=nodes.map(n=>n.querySelector(".circle-avatar"));
    const settings=Board.getSettings();
    nodes.forEach((node,i)=>{
      node.classList.remove("is-turn","is-target");
      icons[i].classList.remove("draft-skill");
    });
    screen.classList.add("settling");
    if(!replay) {
      field.inert=panel.inert=true;
      screen.querySelector(".game-stage-title").textContent="第 "+round.round+" 回合";
      panel.querySelector("h2").textContent="回合结算";
      panel.querySelector(".choice-hint").textContent="结算结束后可继续出招";
      panel.querySelector(".panel-tag").textContent="播放中";
      panel.querySelector(".target-area").hidden=true;
    }
    let planning;
    if(plan && plan.seat!=null) {
      const declarations=new Map(round.events.filter(e=>e.kind==="action").map(e=>[e.playerId,e]));
      const prior=new Map(before.map(p=>[p.id,p]));
      const initial={ruleset,round:round.round,maxRounds:plan.maxRounds,maxZan:plan.maxZan,players:players.map(p=>{
        const old=prior.get(p.id), info=declarations.get(p.id);
        return {id:p.id,name:p.name,alive:!!info,zan:info?.zanBefore??0,hp:info?.hp??0,
          silenceThreshold:info?.silenceThreshold,flaw:info?.flaw??0,infinity:info?.infinity,
          fistsReceived:old?.fistsReceived??0,hasFist:old?.hasFist??info?.hasFist,
          chargedRound:old?.chargedRound??(info?.readyBefore?round.round-1:null),
          temporarySkill:old?.temporarySkill};
      })};
      planning=root.BoBoZanPicker.startPlan(panel,initial,plan.seat,plan.next,declarations.get(players[plan.seat]?.id));
      if(!planning) plan.watch?.();
    }
    const oldLog=log.querySelector(".empty-log");
    oldLog?.remove();
    const block=box("div","log-round");
    const heading=box("div","log-round-head","第 "+round.round+" 回合");
    block.append(heading);
    log.append(block);
    logTag.textContent="逐步结算";
    function updateLog(lines) {
      block.replaceChildren(heading,...lines.map(line=>box("div","log-line",line)));
      log.scrollTop=log.scrollHeight;
    }

    let index=0, speed=replay?.speed??1, paused=!!replay?.paused, complete=false, tick, resume, observer;
    let pace=1;
    const picker=box("select","motion-step");
    picker.setAttribute("aria-label","查看判定步骤");
    steps.forEach((step,i)=>picker.add(new Option(step.title,String(i))));
    const done=new Option("结算完成","done");
    done.disabled=true;
    picker.add(done);
    picker.onchange=()=>{ paused=true; show(Number(picker.value)); picker.blur(); };
    const button=(label,fn)=>{
      const btn=box("button","motion-button",label);
      btn.type="button";
      btn.onclick=event=>{
        if (event.detail) btn.blur();
        fn();
      };
      return btn;
    };
    const toggle=button("暂停",()=>{
      if (complete) { paused=false; show(0); }
      else if (paused) { paused=false; if (resume) resume(); else show(index); }
      else {
        paused=true;
        cancelAnimationFrame(tick);
        field.style.setProperty("--motion-state","paused");
        phase.textContent="已暂停";
        toggle.textContent="播放";
      }
    });
    const rate=button("1×",()=>{
      speed=speed===1 ? 2 : speed===2 ? .5 : 1;
      rate.textContent=speed+"×";
      if (!complete && !paused) show(index);
    });
    const skip=button("跳过",()=>finishRound());
    controls.replaceChildren(picker,toggle,rate,skip);
    controls.onkeydown=e=>{ if (e.key==="Enter") e.stopPropagation(); };
    const progress=box("div","motion-progress");
    field.append(progress);
    function clearStep() {
      cancelAnimationFrame(tick);
      resume=null;
      observer?.disconnect();
      field.querySelectorAll(".motion-lines,.motion-callout,.motion-token,.flying-piece,.seat-effect").forEach(el=>el.remove());
      icons.forEach(icon=>{
        delete icon.dataset.guard;
        delete icon.dataset.stored;
        icon.classList.remove("motion-hit");
        icon.closest(".circle-node").classList.remove("fist-overload","late-note","new-bag","backlash-seat","after-return","after-split");
      });
    }
    function finishRound() {
      clearStep();
      complete=true;
      planning?.stage(true);
      bar.classList.add("motion-complete");
      field.classList.remove("declaring");
      progress.style.width="100%";
      phase.textContent="结算完成";
      if(!replay) panel.querySelector(".panel-tag").textContent="已结算";
      toggle.textContent="重播";
      picker.value="done";
      nodes.forEach((node,i)=>Board.updateSeat(node,players[i],round.round,settings));
      updateLog(round.log.map(l=>l.text));
      logTag.textContent="结算完成";
      if(replay) return replay.finish();
      plan?.finished?.();
      if (Board.getSettings().continueMode==="auto") autoContinue?.();
    }
    function show(i) {
      clearStep();
      index=i;
      complete=false;
      planning?.stage(false);
      if(planning) planning.revealStep(steps.slice(0,i).findLast(s=>s.tier==="declare"));
      bar.classList.remove("motion-complete");
      const frame=steps[i], declare=frame.tier==="declare";
      pace=1;
      const duration=frame.duration/speed;
      const span=duration+250/speed;
      const still=paused || reduced();
      picker.value=String(i);
      field.classList.toggle("declaring",declare);
      field.classList.toggle("still",still);
      field.style.setProperty("--duration",duration+"ms");
      field.style.setProperty("--motion-state","running");
      toggle.textContent=paused?"播放":"暂停";
      if(!replay) panel.querySelector(".panel-tag").textContent=paused?"已暂停":"播放中";
      logTag.textContent=(i+1)+" / "+steps.length;
      const previousLines=steps.slice(0,i).flatMap(step=>step.lines);
      const fx=frame.effects;
      const prior=steps[i-1]?.seats;
      const fistTime=fx.fistTime;
      const hope=frame.speed<=7 && frame.seats.some(p=>p.guard==="xiwang");
      const breakingGuards=[];
      const visible=frame.seats.map((p,j)=>{
        const node=nodes[j], icon=icons[j];
        const view={...p,alive:!p.dead || p.hpBefore!=null,hp:p.hpBefore??p.hp,defense:null};
        const prev=prior?.[j];
        if (!declare && prev) {
          for(const key of ["zan","infinity","temporarySkill","hasFist","fistsReceived","chargedRound","pendingFlaw","silenced"])
            view[key]=prev[key];
        }
        if(still && fx.spent.includes(p.id)) {view.hasFist=false; view.fistsReceived=p.fistsReceived;}
        if(fx.interruptions.includes(p.id)) view.chargedRound=null;
        Board.updateSeat(node,view,round.round,settings);
        const ring=cls=>{const el=box("span","seat-effect "+cls);icon.append(el);return el;};
        if(hope && !casters.has(p.id)) ring("hope-halo"+(view.alive?"":" faded"));
        if(fx.halos.includes(p.id)) node.classList.add("backlash-seat");
        if(fx.gains.includes(p.id)) {ring("receive-ring"); node.classList.add("new-bag");}
        if(fx.spent.includes(p.id)) node.classList.add("fist-overload");
        const incoming=fx.flows.find(f=>f.to===p.id);
        if(incoming?.afterDeath && !fx.mixed) node.classList.add("after-return");
        if(fx.mixed && incoming && ["coin","∞"].includes(incoming.glyph)) node.classList.add("after-split");
        if(fx.flows.some(f=>f.to===p.id && !f.flash) || fx.halos.includes(p.id)) node.classList.add("late-note");
        const broken=fx.broken.has(p.id), restored=fx.restored.has(p.id);
        const collect=fx.collected.has(p.id);
        const resource=guards.has(p.skill), fist=p.skill==="buyFist", charge=p.skill==="chargeFist";
        const effect=(cls,start,length)=>{
          const el=ring("impact-fx "+cls);
          el.style.setProperty("--start",start);
          el.style.setProperty("--length",length);
          return el;
        };
        // 分批群攻按当前可见路径闪光，统一结算时才碎裂。
        const blocked=frame.routes.find(r=>r.to===p.id && !r.clash && ["reflect","block"].includes(r.kind));
        if(!still && p.guard && blocked)
          effect(blocked.kind==="reflect"?"guard-flare mirror":"guard-flare",blocked.via ? .53 : .30,.32);
        const pending=resource && p.guard && !p.distributed || fist && frame.tier!=="end" && frame.speed<=12 && !p.cancelled ||
          charge && p.chargedRound===round.round;
        const style=charge?"charge-ring":fist?"fist-ring":"resource-ring";
        if(!still && broken) {
          const start=frame.tier==="absorbZan" ? (fx.mixed && resource ? .57 : .04) : .56;
          if(p.guard && !resource) breakingGuards.push(icon);
          const burst=effect("ring-fragments"+(resource?" green":fist?" gold":""),start,.36);
          for(let k=0;k<12;k++) {
            const piece=box("i","");
            piece.style.setProperty("--turn",k*30+"deg");
            burst.append(piece);
          }
        }
        if(!still && (restored || collect)) {
          const start=incoming?.afterDeath ? .91*fistTime : restored ? (fx.mixed && resource ? .73 : .35) : .08;
          effect(style+(restored?" rebuild":"")+(collect?" intake":""),start,Math.min(.72,.94-start));
        } else if(!broken && !collect && pending && view.alive && !p.silenced) ring(style);
        if(fx.mixed && resource && broken) node.classList.add("after-split");
        if(fx.bursts.includes(p.id)) { ring("bomb-shell igniting"); ring("blast-ring"); }
        else if(frame.tier==="absorbSelf") {
          const incoming=fx.bombs.find(b=>b.to===p.id);
          if(incoming) ring("bomb-shell receiving").style.setProperty("--arrive",.04+.78*incoming.depth/fx.depth);
          else if(fx.bombs.some(b=>b.from===p.id)) ring("bomb-shell departing");
          else if(p.skill==="selfdestruct" && view.alive && !p.cancelled) ring("bomb-shell");
        } else if(p.skill==="selfdestruct" && frame.speed<Engine.ACTIONS.selfdestruct.speed && view.alive && !p.cancelled && !p.silenced) ring("bomb-shell");
        if (p.guard && view.alive) {
          tint(icon,p.skill,p.temporary);
          if (!guards.has(p.guard)) icon.dataset.guard=p.guard;
        }
        if (frame.tier!=="end" && p.skill && view.alive && !p.cancelled && (!p.silenced || p.hpBefore!=null) &&
            ((guards.has(p.skill) && !p.distributed) || ["chargeFist","buyFist","absorb"].includes(p.skill)) &&
            (declare || frame.speed<=(p.skill==="absorb" ? Engine.ACTIONS.buyFist.speed : Engine.ACTIONS[p.skill].speed))) {
          const token=box("span","motion-token",Skills.getSkill(p.skill).emoji || name(p.skill));
          tint(token,p.skill,false);
          icon.append(token);
        }
        if (p.hpBefore!=null) icon.classList.add("motion-hit");
        if (p.announcing || p.notes.length) {
          const note=box("span","motion-callout");
          if (p.announcing) {
            tint(note,p.skill,p.temporary);
            note.append(box("b","",Skills.getSkill(p.skill).emoji+" "+skillTitle(p)));
          }
          if (p.notes.length) {
            const primary=fx.halos.includes(p.id) ? "反噬 · 后置破绽 1 回合" :
              fx.bombs.some(b=>b.from===p.id && !fx.bombs.some(other=>other.to===p.id)) ? "自爆已转移" :
              p.notes.find(text=>text.includes("血") || text.includes("∞ 伤害")) || p.notes[0];
            const message=p.announcing ? p.notes.join(" · ") :
              p.notes.includes("破防") && primary!=="破防" ? primary+" · 破防" : primary;
            note.append(box("span","",message));
            note.title=p.notes.join(" · ");
          }
          node.append(note);
        }
        return view;
      });
      replay?.stage(i,visible);
      let moveLabels,progressRatio=0;
      function layout() {
        field.querySelectorAll(".motion-callout").forEach(note => {
          const seat=note.parentElement;
          note.style.marginTop="";
          const bottom=seat.offsetTop-seat.offsetHeight/2+note.offsetTop+note.offsetHeight;
          if (bottom>field.clientHeight-6) note.style.marginTop=(field.clientHeight-6-bottom)+"px";
        });
        moveLabels=draw(field,anchorsOf(field,players),frame.routes,false,frame.effects);
        moveLabels(progressRatio);
      }
      layout();
      if (root.ResizeObserver) {
        let w=field.clientWidth,h=field.clientHeight;
        observer=new ResizeObserver(()=>{
          if(w===field.clientWidth && h===field.clientHeight)return;
          w=field.clientWidth; h=field.clientHeight; layout();
        });
        observer.observe(field);
      }
      let landed=false, received=false, fistArrived=false, secondFistSettled=false, fistsDone=false;
      function land() {
        if (landed) return;
        landed=true;
        if(declare) planning?.revealStep(frame);
        frame.seats.forEach((p,j)=>{
          if (!p.afterGuard || p.dead) delete icons[j].dataset.guard;
          if (p.dead) icons[j].querySelector(".hope-halo")?.classList.add("faded");
          if (!frame.seats.some(s=>s.afterGuard==="xiwang")) icons[j].querySelector(".hope-halo")?.remove();
          if (p.dead || p.silenced || frame.speed>=12) icons[j].querySelector(".motion-token")?.remove();
          if (p.dead || p.silenced || frame.speed===13 && guards.has(p.skill) || frame.tier==="absorbZan" && p.skill==="buyFist")
            icons[j].querySelectorAll(".resource-ring,.charge-ring,.fist-ring").forEach(el=>el.remove());
          Board.updateSeat(nodes[j],{...p,defense:null,alive:!p.dead},round.round,settings);
        });
        updateLog([...previousLines,...frame.lines]);
        replay?.stage(i,frame.seats.map(p=>({...p,alive:!p.dead})));
      }
      updateLog(declare ? [...previousLines,...frame.lines] : previousLines);
      if (still) land();
      let elapsed=0,last;
      function update(now) {
        elapsed+=Math.max(0,now-last)*pace;
        last=now;
        const ratio=elapsed/duration;
        moveLabels(progressRatio=ratio);
        progress.style.width=(i+Math.min(1,ratio))/steps.length*100+"%";
        if (!landed) {
          if(ratio>=.56) while(breakingGuards.length) delete breakingGuards.pop().dataset.guard;
          if(!fistArrived && ratio>=.32*fistTime && fx.spent.length) {
            fistArrived=true;
            frame.seats.forEach((p,j)=>{
              if(!fx.spent.includes(p.id)) return;
              Object.assign(visible[j],{hasFist:false,fistsReceived:p.fistsReceived});
              Board.updateSeat(nodes[j],visible[j],round.round,settings);
            });
          }
          if(!received && ratio>=.64) {
            received=true;
            frame.seats.forEach((p,j)=>{
              if(!fx.gains.includes(p.id)) return;
              visible[j].temporarySkill=p.temporarySkill;
              Board.updateSeat(nodes[j],visible[j],round.round,settings);
            });
          }
          if(!secondFistSettled && ratio>=.7*fistTime && fx.spent.length) {
            secondFistSettled=true;
            frame.seats.forEach((p,j)=>{
              if(fx.spent.includes(p.id)) Board.updateSeat(nodes[j],{...p,alive:false},round.round,settings);
            });
          }
          if(!fistsDone && fx.mixed && ratio>=.55) {
            fistsDone=true;
            frame.seats.forEach((p,j)=>{
              if(p.hasFist && !visible[j].hasFist) Board.updateSeat(nodes[j],{...p,alive:true},round.round,settings);
            });
          }
          const t=Math.min(1,Math.max(0,fx.spent.length?(ratio/fistTime-.42)/.25:(ratio-.55)/.4));
          frame.seats.forEach((p,j)=>{
            if (p.hpBefore==null) return;
            const hp=Math.ceil(p.hpBefore+(p.hp-p.hpBefore)*t);
            if (hp===visible[j].hp) return;
            visible[j].hp=hp;
            replay?.health(j,hp);
            Board.updateSeat(nodes[j],visible[j],round.round,settings,true);
          });
          if (ratio >= (declare ? .5 : .95)) land();
        }
        if (elapsed<span) tick=requestAnimationFrame(update);
        else if (index+1<steps.length) show(index+1);
        else finishRound();
      }
      resume=()=>{
        last=performance.now();
        phase.textContent=frame.title;
        field.style.setProperty("--motion-state","running");
        toggle.textContent="暂停";
        if(!replay) panel.querySelector(".panel-tag").textContent="播放中";
        tick=requestAnimationFrame(update);
      };
      if (paused) {
        resume=null;
        phase.textContent="已暂停";
        progress.style.width=(i+1)/steps.length*100+"%";
      } else resume();
    }
    active.set(bar,()=>{
      clearStep();
      progress.remove();
      controls.replaceChildren();
      controls.onkeydown=null;
      if(!replay) field.inert=panel.inert=false;
      screen.classList.remove("settling");
      field.classList.remove("still","declaring");
      field.style.removeProperty("--motion-state");
      field.style.removeProperty("--duration");
      return planning?.close();
    });
    show(replay?.index??0);
    if(replay) return {
      toggle:()=>toggle.click(),
      rate(value) {
        const scale=value/speed;
        pace*=scale;
        speed=value;
        for(const animation of field.getAnimations?.({subtree:true}) || [])
          animation.playbackRate*=scale;
      }
    };
    const rect=field.getBoundingClientRect();
    if (rect.top<0 || rect.bottom>root.innerHeight) screen.querySelector(".game-stage-head").scrollIntoView?.({block:"start"});
  }
  root.BoBoZanMotion={play,stop,preview,clearPreview,framesFor,stepsFor};
})(window);
