/* 测试对局只管理选招、控制权和回合起点。伤害、行动合法性仍由公共规则决定。 */
(function(root, factory) {
  if(typeof module==="object" && module.exports)
    module.exports=factory(require("./engine.js"),require("./game-files.js"));
  else root.BoBoZanTestSession=factory(root.BoBoZan,root.BoBoZanFiles);
})(globalThis,function(E,F) {
  "use strict";
  const copy=x=>JSON.parse(JSON.stringify(x));
  const ai=()=>({source:"ai",locked:false});
  // 每席每回合独立采样，其他人改用手动或多抽一次不会挪动本席的随机序列。
  function randomFor(seed,round,id) {
    const key=JSON.stringify([String(seed),round,id]);
    let x=2166136261;
    for(let i=0;i<key.length;i++) x=Math.imul(x^key.charCodeAt(i),16777619);
    // Mulberry32
    return ()=>{
      x=(x+0x6d2b79f5)|0;
      let z=Math.imul(x^(x>>>15),1|x);
      z^=z+Math.imul(z^(z>>>7),61|z);
      return ((z^(z>>>14))>>>0)/4294967296;
    };
  }
  return class TestSession {
    static newSeed() {
      const pair=globalThis.crypto.getRandomValues(new Uint32Array(2));
      return Array.from(pair,n=>n.toString(36)).join("-");
    }
    // 管理员可在分支中改策略。只恢复指定回合的配置，不带回已提交的行动。
    static restoreAI(pos,data,round) {
      const index=round-data.initialRound;
      const configs=data.roundAI?.[index];
      if(data.setup?.randomProtocol) {
        if(!["match-v1","local-v1"].includes(data.setup.randomProtocol)) throw Error("未知随机协议");
        pos.randomProtocol=data.setup.randomProtocol;
      }
      if(configs===undefined) return pos;
      if(!Array.isArray(configs)||configs.length!==pos.controls.length) throw Error("逐席策略数量无效");
      pos.controls.forEach((c,i)=>{
        if(configs[i]==null) delete c.ai;
        else c.ai=copy(configs[i]);
      });
      return F.readPosition(pos);
    }
    static takeover(input,round,options={},official=[]) {
      const {data,setup,extract}=F.replayPositions(input,official);
      const selected=TestSession.restoreAI(extract(round,options),data,round);
      const session=new TestSession(selected);
      const initial=setup || extract(data.initialRound);
      if(!setup) initial.players=data.initialPlayers;
      session.setup=F.readPosition(initial);
      session.usedAdmin ||= data.usedAdmin;
      if(session.setup.challenge?.goal) session.setup.challenge.practice=true;
      const count=round-data.initialRound;
      session.state.history=data.history.slice(0,count);
      session.snapshots=data.snapshots.slice(0,count);

      // 还原管理员编辑前的比较基准。回退点只读取当轮选招前状态。
      function baseline(pos,changes) {
        const players=copy(pos.players);
        for(const change of changes) {
          const player=players.find(p=>p.id===change.playerId);
          if(Object.hasOwn(player,change.field)) player[change.field]=change.before;
        }
        return players;
      }
      session.baseline=baseline(selected,data.snapshots[count]?.changes ?? data.currentChanges);
      session.checkpoints=session.snapshots.map(snap=>{
        const pos=TestSession.restoreAI(extract(snap.round,{view:selected.view}),data,snap.round);
        if(pos.view==="admin" || pos.players[selected.seat].alive) pos.seat=selected.seat;
        return {seed:pos.seed??session.seed,seat:pos.seat,view:pos.view,developer:pos.developer,
          usedAdmin:session.usedAdmin,baseline:baseline(pos,snap.changes),controls:pos.controls};
      });
      return session;
    }
    constructor(input) {
      this.setup=F.readPosition(input);
      this.seed=this.setup.seed??TestSession.newSeed();
      this.state=F.toState(this.setup);
      this.controls=copy(this.setup.controls);
      this.developer=this.setup.developer;
      this.seat=this.setup.seat;
      this.view=this.setup.view;
      this.usedAdmin=this.admin;
      this.baseline=copy(this.state.players);
      this.snapshots=[];
      this.checkpoints=[];
      this.presets=this.controls.map(c=>copy(c.preset??null));
    }
    get practice() {
      const c=this.setup.challenge;
      return !!(this.usedAdmin || c?.practice || (c?.goal && c.goal.seat!==this.seat));
    }
    report() {
      return F.challengeReport(this.setup.challenge,this.state,this.snapshots,this.practice);
    }
    get admin() {return this.view==="admin";}
    get current() {return this.state.players[this.seat];}
    choosing() {
      if(this.state.phase!=="choosing") throw new Error("当前不在选招阶段");
    }
    setView(view,seat=this.seat) {
      this.choosing();
      if(!["admin","play"].includes(view) || !this.state.players[seat]) throw new Error("视角或席位无效");
      if(!this.admin && seat!==this.seat) throw new Error("请先切换到管理员视角");
      if(view==="play" && !this.state.players[seat].alive) throw new Error("请选择存活成员");
      this.view=view;
      this.seat=seat;
      if(this.admin) this.usedAdmin=true;
    }
    // 当回合预设始终优先。游玩视角的本人手动选招，其余没有预设的成员交给 AI。
    decision(i) {
      if(!this.state.players[i].alive) return null;
      const c=this.controls[i];
      return c.preset || ((this.admin ? c.default==="ai" : i!==this.seat) ? ai() : null);
    }
    get ready() {
      return this.state.phase==="choosing" && this.state.players.every((p,i)=>!p.alive || this.decision(i));
    }
    submit(action) {
      this.choosing();
      const c=this.controls[this.seat];
      if(c.preset?.locked) throw new Error("本回合行动已锁定");
      if(!action && !this.admin) throw new Error("只有管理员可以托管");
      const preset=action ? {source:"manual",locked:false,action:copy(action)} : ai();
      F.checkPreset(this.state,this.current,preset);
      c.preset=preset;
    }
    delegateAll() {
      this.choosing();
      if(!this.admin) throw new Error("请先切换到管理员视角");
      this.controls.forEach((c,i)=>{
        if(this.state.players[i].alive && !c.preset?.locked) c.preset=ai();
      });
    }
    position() {
      this.choosing();
      return F.position(this.state,{controls:this.controls,developer:this.developer,
        seat:this.seat,view:this.admin || !this.current.alive?"admin":"play",
        seed:this.seed,challenge:this.setup.challenge?.goal?
          {...this.setup.challenge,practice:true}:this.setup.challenge});
    }
    apply(input) {
      this.choosing();
      if(!this.admin) throw new Error("请先切换到管理员视角");
      const d=F.readPosition(input),s=this.state;
      if(d.view!=="admin" || d.players.length!==s.players.length ||
        ["round","ruleset","maxRounds","maxZan"].some(k=>s[k]!==d[k]) ||
        d.players.some((p,i)=>p.id!==s.players[i].id)) throw new Error("对局中不能更改规则、回合或席位结构");
      this.controls.forEach((c,i)=>{
        if(c.preset?.locked && JSON.stringify(c.preset)!==JSON.stringify(d.controls[i].preset))
          throw new Error((i+1)+" 号行动已锁定");
      });
      s.players=d.players;
      s.activatedFlaws=d.activatedFlaws;
      // 局面编辑器明确设置的预设可以带回分支，实战中已确认的选择不带回。
      d.controls.forEach((c,i)=>{
        if(JSON.stringify(c.preset)!==JSON.stringify(this.controls[i].preset)) {
          this.presets[i]=copy(c.preset??null);
        } else if(this.presets[i] && !this.presets[i].locked) {
          // 手动覆盖后又编辑了状态，旧预设可能已不能使用，回退时应让该席重新选择。
          try {F.checkPreset(d,d.players[i],this.presets[i]);}
          catch {this.presets[i]=null;}
        }
      });
      this.controls=d.controls;
      this.developer=d.developer;
      this.seat=d.seat;
    }
    settle(choose) {
      this.choosing();
      if(!this.ready) throw new Error("仍有成员未决定行动");
      const s=this.state, choices=s.players.map((p,i)=>this.decision(i));
      choices.forEach((d,i)=>F.checkPreset(s,s.players[i],d));
      // 各 AI 只收到公开状态的独立副本，手动选择与其他 AI 的结果都留在局外。
      const actions=choices.map((d,i)=>{
        if(!d) return null;
        if(d.source==="manual") return copy(d.action);
        const id=s.players[i].id;
        const action=choose(E.cloneState(s),id,this.controls[i].ai?.temperature,randomFor(this.seed,s.round,id));
        F.checkPreset(s,s.players[i],{...d,action,source:"manual"});
        return action;
      });
      const result=E.cloneState(s);
      E.resolveRound(result,actions);
      const snap=F.snapshot(result,s.players,this.baseline,choices.map(d=>d?.source));
      this.checkpoints.push({
        seed:this.seed,seat:this.seat,view:this.view,developer:this.developer,usedAdmin:this.usedAdmin,
        baseline:copy(this.baseline),controls:copy(this.controls.map((c,i)=>({...c,preset:this.presets[i]})))
      });
      this.snapshots.push(snap);
      this.state=result;
      return snap;
    }
    next() {
      if(this.state.phase!=="resolved") throw new Error("当前无法推进回合");
      E.beginRound(this.state);
      this.baseline=copy(this.state.players);
      for(const c of this.controls) c.preset=null;
      this.presets.fill(null);
    }
    fork(round,seed) {
      const branch=new TestSession(this.setup);
      if(round==null) {
        branch.seed=seed??this.seed;
        return branch;
      }
      const index=this.snapshots.findIndex(s=>s.round===round);
      if(index<0) throw new Error("只能回到已结算回合");
      const snap=this.snapshots[index],point=copy(this.checkpoints[index]);
      Object.assign(branch,point,{seed:seed??point.seed});
      branch.presets=point.controls.map(c=>copy(c.preset));
      // 保留此前真实历史供 AI 与复盘读取，直接恢复扣费前状态，不重复激活破绽。
      Object.assign(branch.state,{round,players:copy(snap.before),activatedFlaws:copy(snap.activatedFlaws),
        history:copy(this.state.history.slice(0,index))});
      branch.snapshots=copy(this.snapshots.slice(0,index));
      branch.checkpoints=copy(this.checkpoints.slice(0,index));
      return branch;
    }
    match() {
      const data=F.match(this.state,this.setup.players,this.snapshots,{
        baseline:this.baseline,usedAdmin:this.usedAdmin,setup:this.setup
      });
      if(data.setup.challenge?.goal && this.practice) data.setup.challenge.practice=true;
      data.seed=this.seed;
      data.roundSeeds=this.checkpoints.map(c=>c.seed);
      const rounds=this.checkpoints.map(c=>c.controls);
      if(this.state.phase==="choosing") rounds.push(this.controls);
      if(rounds.some(cs=>cs.some(c=>c.ai))||this.setup.controls.some(c=>c.ai))
        data.roundAI=rounds.map(cs=>cs.map(c=>copy(c.ai??null)));
      return data;
    }
  };
});
