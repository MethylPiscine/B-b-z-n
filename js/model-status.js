/* 首页仅请求清单与文件头。模型是否成功加载，以本机工作线程实际结果为准。 */
(function(){
  "use strict";
  const E=window.BoBoZan,A=window.BoBoZanAI,M=A.models,Auto=A.auto;
  const el=id=>document.getElementById(id),dialog=el("modelReport"),button=el("modelStatus");
  const modes={standard:"标准",melee:"肉搏"};
  const names={...window.BoBoZanLocal.names,"dp-lp":"DP-LP 现场求解"};
  const name=id=>names[id]||id;
  const runtime=new Map(),recent=new Map();
  let lastMode,mode="standard",catalog=null,problem="",checking=false,probes=new Map();
  function node(tag,text,cls){
    const n=document.createElement(tag);
    if(text!=null)n.textContent=text;
    if(cls)n.className=cls;
    return n;
  }
  function table(labels){
    const t=node("table"),head=t.createTHead().insertRow();
    for(const label of labels)head.append(node("th",label));
    t.createTBody();
    return t;
  }
  function addRow(t,values){
    const row=t.tBodies[0].insertRow();
    for(const v of values)row.append(node("td",v));
    return row;
  }
  function pathFor(c,m,id,entry){
    if(id==="dp-lp")return [...M.valuePath(c,m),entry.file];
    return [...M.defaultPath(c,m,id),entry.file||entry.table];
  }
  async function inspect(c,m,id,entry){
    const key=m+"/"+id;
    try{
      const parts=pathFor(c,m,id,entry);
      if(!parts.at(-1)||!/^[-a-z0-9_(),.]+$/i.test(parts.at(-1)))return [key,"缺少默认文件"];
      const binary=c.tables?.[entry.table]?.binary;
      if(binary&&binary.file===parts.at(-1).replace(/\.json$/,".bzp")){
        const url=["models",...parts.slice(0,-1),binary.file].map(encodeURIComponent).join("/");
        try{
          const r=await fetch(url,{method:"HEAD",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)});
          if(r.ok&&r.headers.get("content-length")!=="0")return [key,"BZP 可访问"];
        }catch{}
      }
      const url=["models",...parts].map(encodeURIComponent).join("/");
      const r=await fetch(url,{method:"HEAD",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)});
      if(!r.ok)return [key,r.status===405?"未核实":"HTTP "+r.status];
      if(r.headers.get("content-length")==="0")return [key,"空文件"];
      return [key,binary?"JSON 可访问":"文件可访问"];
    }catch(e){return [key,e.name==="TimeoutError"?"检查超时":"无法核实"];}
  }
  function inventory(m){
    const items=catalog?.registry?.[m]||{},rows=[];
    for(const [id,spec] of Object.entries(M.algorithms)){
      const entry=items[id];
      if(id==="ppo96"&&m==="melee"||id==="dp-table"&&m==="standard"&&!entry)continue;
      const parsed=M.parse(entry?.folder);
      const resource=spec.requires||id;
      const source=items[resource],key=m+"/"+resource;
      const observed=runtime.get(key);
      let status,issue=false;
      if(spec.type==="builtin")status="内置";
      else if(!source?.file&&!source?.table||resource==="dp-lp"&&!source?.file){
        status=resource==="dp-lp"?"缺少价值表":"缺少默认成果";issue=true;
      }else{
        status=observed||probes.get(key)||"已登记";
        issue=/^(HTTP |空文件|缺少|加载失败)/.test(status);
        if(spec.requires)status=issue?"价值表不可用":"共享 DP-LP";
      }
      if(!parsed&&spec.type!=="builtin"){status="未登记";issue=true;}
      rows.push({id,resource,priority:parsed?.priority??null,players:parsed?.players,status,issue,
        detail:!spec.requires&&entry&&(entry.selected||(entry.flat&&entry.file))});
    }
    return rows.sort((a,b)=>(b.priority??-1)-(a.priority??-1));
  }
  function snapshot(m){
    if(!catalog)return null;
    const registry={...catalog.registry[m]};
    for(const row of inventory(m))if(row.issue)delete registry[row.id];
    return {...catalog,registry:{[m]:registry}};
  }
  function routes(m,n,c){
    const state=E.createGame({ruleset:m,players:Array.from({length:n},()=>({}))});
    const chain=phase=>Auto.rank(state,c,phase).candidates.map(x=>x.id);
    return {multi:n===2?[]:chain("multi"),duel:chain("duel")};
  }
  function groups(m){
    const result=[],c=snapshot(m);
    for(let n=2;n<=8;n++){
      const r=routes(m,n,c),key=JSON.stringify(r),last=result.at(-1);
      if(last?.key===key)last.end=n;
      else result.push({...r,key,start:n,end:n});
    }
    return result;
  }
  function render(){
    const box=el("modelDetails"),rows=inventory(mode);
    const warnings=Array.isArray(catalog?.warnings)?catalog.warnings:[];
    const issues=M.modes.filter(m=>inventory(m).some(x=>x.issue));
    const empty=M.modes.every(m=>!Object.keys(catalog?.registry?.[m]||{}).length);
    const warn=problem||issues.length||warnings.length;
    button.dataset.state=checking?"pending":warn?"warning":"ok";
    el("modelSummary").textContent=checking?"正在检查":problem||empty?"仅 Hard 保底":issues.length?
      "部分策略不可用":warnings.length?"目录有提示":"查看自动策略";
    el("modelRefresh").disabled=checking;
    for(const tab of dialog.querySelectorAll("[data-mode]"))tab.setAttribute("aria-pressed",String(tab.dataset.mode===mode));
    box.replaceChildren();
    if(checking){box.append(node("p","正在检查策略目录与文件…"));return;}
    if(problem)box.append(node("p",problem+" 自动选择将使用内置 Hard。","issue"));
    else if(empty)box.append(node("p","没有发现策略目录，自动选择将使用内置 Hard。","issue"));
    else if(issues.length)box.append(node("p",issues.map(m=>modes[m]).join("、")+"模式有策略未通过检查。预览已跳过相关项，开局时会再次尝试。","issue"));
    const columns=node("div",null,"model-columns"),left=node("div"),right=node("div");
    columns.append(left,right);box.append(columns);
    const summary=table(["开局人数","多人阶段","双人阶段"]);
    left.append(node("h3","自动选择预览"),summary);
    for(const r of groups(mode)){
      const count=(r.start===r.end?r.start:r.start+"～"+r.end)+" 人";
      addRow(summary,[count,name(r.multi[0])||"—",name(r.duel[0])]);
      const d=node("details",null,"model-route");
      d.append(node("summary",count+" · 回退顺序"));
      for(const [label,chain] of [["多人",r.multi],["双人",r.duel]]){
        if(chain.length)d.append(node("p",label+"　"+chain.map(name).join(" → ")));
      }
      left.append(d);
    }
    left.append(node("p","按默认规则预览，开局时校验模型。手动指定和“与多人一致”按各座位设置执行。"));
    if(recent.has(mode)){
      left.append(node("h3","最近一次单机开局"));
      for(const text of recent.get(mode))left.append(node("p",text));
    }
    const assets=table(["优先级","策略","状态"]);
    right.append(node("h3","策略目录"),assets);
    for(const r of rows){
      const range=r.players?[...new Set(r.players)].join("～")+" 人":"";
      const tr=addRow(assets,[r.priority==null?"—":String(r.priority).padStart(2,"0"),name(r.id),r.status]);
      tr.cells[2].className=r.issue?"issue":r.status==="文件可访问"||r.status==="内置"?"available":"";
      if(range||r.detail)tr.cells[1].append(node("small",range||r.detail));
    }
    right.append(node("p","09 优先，00 最后。无编号不参与排序，Hard 始终可保底。"));
    if(warnings.length){
      const d=node("details",null,"model-route");
      d.append(node("summary","目录提示（"+warnings.length+"）"));
      for(const w of warnings)d.append(node("p",w,"issue"));
      box.append(d);
    }
  }
  async function check(){
    if(checking)return;
    checking=true;render();
    catalog=null;problem="";probes.clear();
    try{
      if(location.protocol==="file:"||!window.Worker){problem="需要通过支持工作线程的浏览器打开本地游戏服务。";return;}
      const res=await fetch("models/catalog.json",{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)});
      if(!res.ok)throw Error();
      const c=await res.json();
      if(c?.version!==1||!c.registry||!M.modes.every(m=>c.registry[m]&&typeof c.registry[m]==="object"))throw Error();
      const pending=[];
      for(const m of M.modes)for(const [id,entry] of Object.entries(c.registry[m])){
        if(Object.hasOwn(M.algorithms,id)&&M.parse(entry?.folder)?.id===id&&(entry.file||entry.table))
          pending.push(inspect(c,m,id,entry));
      }
      probes=new Map(await Promise.all(pending));
      catalog=c;
      runtime.clear();
    }catch{problem="无法读取策略清单。";}
    finally{checking=false;render();}
  }
  button.onclick=()=>{
    mode=lastMode||(el("ruleset").value==="melee"?"melee":"standard");
    render();dialog.showModal();dialog.scrollTop=0;
  };
  el("modelClose").onclick=()=>dialog.close();
  el("modelRefresh").onclick=check;
  for(const tab of dialog.querySelectorAll("[data-mode]"))tab.onclick=()=>{mode=tab.dataset.mode;render();};
  function record(g,seats,results){
    const m=g.ruleset,lines=[];
    lastMode=m;
    for(const result of results){
      const seen=new Set();
      for(const row of result.attempts){
        if(seen.has(row.resource))continue;
        seen.add(row.resource);
        runtime.set(m+"/"+row.resource,"加载失败");
        lines.push((result.phase==="multi"?"多人":"双人")+" · "+name(row.resource)+" 加载失败，改用 "+name(result.id)+"。");
      }
    }
    for(const [i,c] of seats.entries())if(c){
      const asset=id=>id==="table"?(m==="standard"?"cfr":"dp-table"):id;
      for(const id of [c.multi,asset(c.duel)]){
        if(!["hard","joint","same"].includes(id))runtime.set(m+"/"+(A.router.isD(id)?"dp-lp":id),"上次加载成功");
      }
      const pair=c.duel==="same"?(A.router.isD(c.multi)?"dp-lp":c.multi):asset(c.duel);
      lines.push((i+1)+" 号　"+(seats.length>2?name(c.multi)+" → ":"")+name(pair));
    }
    recent.set(m,lines);render();
  }
  function failed(m,message){
    lastMode=m;
    recent.set(m,["开局未完成 · "+message]);
    render();
  }
  window.BoBoZanModelStatus={record,failed};
  window.BoBoZanSettings.ready.then(check);
})();
