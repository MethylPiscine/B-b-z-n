(function(){
  "use strict";
  const Local=window.BoBoZanLocal,R=window.BoBoZanAI.router;
  const el=id=>document.getElementById("multi"+id);
  const dialog=el("Setup"),count=el("Count"),rule=el("Rule"),form=el("Form"),msg=el("Message");
  const Plan=window.BoBoZanAI.seatPlan;
  let key,native;
  const offline=location.protocol==="file:";
  let draft,start,revision=0;
  const fresh=()=>Plan.fresh(document.getElementById("cfrTemperature").valueAsNumber||1);
  function preview(){
    const players=Array.from({length:+count.value},(_,i)=>({id:"p"+(i+1),name:i?"电脑 "+(i+1):"你",isAI:i>0}));
    return window.BoBoZan.createGame({ruleset:rule.value,mode:native?"ai":"aiMulti",players});
  }
  function draw(){
    revision++;
    const g=preview(),list=el("Seats"),bad=[];
    list.replaceChildren();
    for(let i=1;i<g.players.length;i++) {
      const c=draft[i]??=fresh();
      const row=document.createElement("section"),title=document.createElement("b");
      title.textContent=g.players[i].name;
      row.append(title);
      const add=(text,input)=>{
        const label=document.createElement("label");
        label.append(text,input);
        input.setAttribute("aria-label",(i+1)+" 号 "+text);
        row.append(label);
      };
      for(const phase of ["multi","duel"]) {
        if(native&&phase==="multi")continue;
        const input=document.createElement("select");
        const options=["auto",...R.options(g,phase).filter(id=>
          id!=="dp-table"&&(id!=="cfr"||g.ruleset==="melee"))];
        for(const id of options) {
          const needsServer=offline&&(id==="ppo96"||R.isTable(id)||id==="dp-lp"||R.isD(id));
          const label=id==="same"&&R.isD(c.multi)?"与多人一致（DP-LP）":id==="table"?"双人查表 · "+(g.ruleset==="melee"?"DP-LP":"CFR"):Local.names[id];
          const option=new Option(label+(needsServer?" · 需服务":""),id);
          option.disabled=needsServer;
          input.add(option);
          if(needsServer&&id===c[phase]) bad.push(i+1);
        }
        if(!options.includes(c[phase])) {
          input.add(new Option("不可用 · "+(Local.names[c[phase]]||c[phase]),c[phase]));
          bad.push(i+1);
        }
        input.value=c[phase];
        input.onchange=()=>{
          c[phase]=input.value;
          draw();
          list.children[i-1].querySelectorAll("select")[phase==="multi"||native?0:1].focus({preventScroll:true});
        };
        add(phase==="multi"?"多人策略":"双人策略",input);
      }
      if(c.duel==="auto"||R.isTable(c.duel)){
        const input=document.createElement("input");
        Object.assign(input,{type:"number",min:1,max:3,step:"any",required:true,value:c.temperature});
        input.oninput=()=>{if(input.checkValidity()) c.temperature=input.valueAsNumber;};
        add("温度",input);
      }
      list.append(row);
    }
    el("Note").textContent="自动选择按目录排序。温度仅影响查表。"+
      (native?"":"PPO 96 仅限标准三人局。D 系列跟随时使用 DP-LP。");
    if(offline) {
      const link=document.createElement("a");
      link.href="http://localhost:5173/";
      link.textContent="打开本机游戏首页";
      link.style.textDecoration="underline";
      el("Note").replaceChildren("直接打开文件可用 Hard 和联合搜索，计算时页面可能短暂停顿。使用 D 系列、DP-LP、PPO 96 或双人查表请",link,"。若端口不同，请使用服务器窗口显示的地址。");
    }
    msg.textContent=bad.length?[...new Set(bad)].join("、")+" 号策略不适用，请重新选择。":"";
    el("Start").disabled=!!bad.length;
  }
  Local.open=(callback,duelOnly=false)=>{
    native=duelOnly;
    key=native?"bobozan.localDuel.v1":"bobozan.localSeats.v1";
    count.replaceChildren();
    for(let i=native?2:3;i<=(native?2:8);i++)count.add(new Option(i+" 人",i));
    count.parentElement.hidden=native;
    el("Title").textContent=native?"人机对战·双人模式":"人机对战·多人模式";
    el("Intro").textContent=native?"你坐 1 号位。选择电脑的双人策略。":"你坐 1 号位。剩两人时，每席按自己的双人策略出招。";
    start=callback;
    rule.value=document.getElementById("ruleset").value;
    count.value=native?"2":"3";
    draft=[null];
    try {
      const saved=JSON.parse(localStorage.getItem(key));
      if(saved&&["standard","melee"].includes(saved.ruleset)&&Array.isArray(saved.seats)&&
        (native?saved.seats.length===2:saved.seats.length>=3&&saved.seats.length<=8)) {
        draft=saved.seats.map((c,i)=>i?Plan.preference(c):null);
        if(native&&draft[1].duel==="same")draft[1].duel=draft[1].multi==="joint"?"joint":"hard";
        count.value=draft.length;
        rule.value=saved.ruleset;
      }
    } catch { /* 浏览器禁用存储或旧数据损坏 */ }
    for(const field of [count,rule,el("Reset")]) field.disabled=false;
    draw();
    dialog.showModal();
    dialog.scrollTop=0;
  };
  rule.onchange=count.onchange=draw;
  el("Reset").onclick=()=>{draft=[null];draw();};
  el("Back").onclick=()=>dialog.close();
  dialog.onclose=()=>{revision++;};
  form.onsubmit=async event=>{
    event.preventDefault();
    const g=preview(),seats=draft.slice(0,+count.value),token=++revision;
    el("Start").disabled=true;
    msg.textContent="正在检查策略…";
    try {
      for(const field of form.querySelectorAll("select,input,#multiReset")) field.disabled=true;
      const results=[];
      const resolved=await Plan.lock(g,seats,async(state,phase)=>{
        const result=await Local.selectAuto(state,phase);
        results.push(result);
        return result;
      },()=>!dialog.open||token!==revision);
      await Local.prepare(g,resolved);
      if(!dialog.open||token!==revision) return;
      const config={ruleset:rule.value,seats};
      try {localStorage.setItem(key,JSON.stringify(config));} catch {}
      window.BoBoZanModelStatus?.record(g,resolved,results);
      start({...config,seats:resolved});
      dialog.close();
    } catch(e) {
      if(token===revision){
        msg.textContent="无法开始对局 · "+e.message;
        window.BoBoZanModelStatus?.failed(g.ruleset,e.message);
      }
    } finally {
      if(token===revision) {
        for(const field of form.querySelectorAll("select,input,#multiReset,#multiStart")) field.disabled=false;
      }
    }
  };
})();
