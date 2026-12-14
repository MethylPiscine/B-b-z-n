/* 单机策略引用。只保存项目相对路径或浏览器授予的只读句柄。 */
(function () {
  "use strict";
  const board = window.BoBoZanBoard;
  const table = window.BoBoZanAI.strategies.table;
  const byId = id => document.getElementById(id);
  const keys = {standard:"cfrStandard", melee:"cfrMelee"};
  const labels = {standard:"标准模式", melee:"肉搏模式"};
  const names = {
    standard:["cfr_standard(1e3,1e5,7).json"],
    melee:["dp_lp_melee.json","cfr_melee(1e3,3e4,7).json"]
  };
  const project = /^https?:$/.test(location.protocol) &&
    ["localhost","127.0.0.1","[::1]"].includes(location.hostname);
  const picker = window.isSecureContext && typeof window.showOpenFilePicker === "function" &&
    !!window.indexedDB && !!window.crypto?.randomUUID;
  const play = document.querySelector('[data-mode="ai"]');
  const status = byId("cfrStatus");
  const release = byId("cfrRelease");
  const active = new Map(), messages = new Map(), handles = new Map();
  const failed = new Set();
  const reference = mode => board.getSettings()[keys[mode]];
  const identity = ref => ref?.id || ref;
  const filename = ref => typeof ref === "string" ? ref.split("/").pop() : ref?.name;
  let mode = board.getSettings().ruleset;
  let busy = false;

  async function storage(op, id, handle) {
    const db = await new Promise((resolve,reject) => {
      const open = indexedDB.open("bobozan-local-strategies",1);
      open.onupgradeneeded = () => open.result.createObjectStore("handles");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise((resolve,reject) => {
        const tx = db.transaction("handles",op==="get" ? "readonly" : "readwrite");
        const store = tx.objectStore("handles");
        const request = op==="put" ? store.put(handle,id) : store[op](id);
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }

  function remember(target,ref) {
    const previous = reference(target);
    const patch = {[keys[target]]:ref};
    board.saveSettings(patch);
    if (identity(reference(target)) !== identity(ref)) throw new Error("浏览器未允许保存设置");
    document.dispatchEvent(new CustomEvent("bobozan:strategyref",{detail:patch}));
    if (previous?.id && previous.id!==ref?.id) {
      handles.delete(previous.id);
      storage("delete",previous.id).catch(()=>{});
    }
  }

  function current(target) {
    return active.get(target)?.label || (table.isReady(target) ? "默认策略表" : "内置 AI（默认表未就绪）");
  }

  function display() {
    const ref = reference(mode);
    const meta = table.metadata(mode);
    byId("cfrVersion").textContent = labels[mode]+" · 规则 "+meta.rulesVersion+" · "+meta.maxRounds+" 回合 · 上限 "+meta.maxZan+" 攒";
    byId("cfrProject").hidden = !project;
    if (release.dataset.mode!==mode || (typeof ref==="string" && release.value!==ref && !busy)) {
      release.dataset.mode=mode;
      release.replaceChildren(...names[mode].map(name=>new Option(name,"training/outputs/releases/"+name)));
      if (typeof ref==="string") {
        if (!names[mode].includes(filename(ref))) release.add(new Option(filename(ref),ref));
        release.value=ref;
      }
    }
    byId("cfrRemember").hidden = !picker;
    byId("cfrRetry").hidden = byId("cfrForget").hidden = !ref;
    byId("cfrRetry").textContent = handles.has(ref?.id) ? "授权并读取" : "重新读取";
    if (!picker && !project) byId("cfrHelp").textContent = "此页面无法记住文件。可在电脑端用本地服务打开，或仅本次使用。";
    status.textContent = messages.get(mode) || "当前使用"+current(mode);
    if (ref && !busy) status.textContent += identity(active.get(mode)?.ref)===identity(ref)
      ? "。下次自动读取" : "。已记住 "+filename(ref);
    const previous=table.previousRules(mode);
    if (previous) status.textContent+="。⚠ 正在使用 "+previous+" 旧策略表。当前自爆先于拳风和出拳，旧表决策可能不适用，请在重训后更换。";
    const currentMode=board.getSettings().ruleset;
    if (!busy) byId("aiModeStatus").textContent = failed.has(currentMode)
      ? "策略表未恢复 · 请查看设置" : table.previousRules(currentMode) ? "旧策略表 · 自爆顺序已更新" : "和电脑单挑";
  }

  function loading(value) {
    busy=value;
    play.disabled=byId("ruleset").disabled=value;
    for (const ctrl of document.querySelectorAll("#cfrSettings button,#cfrRelease,[data-setting=ruleset]"))
      ctrl.disabled=value;
    display();
  }

  // 只检查大表开头已有的字段。完整校验、重复键检测及原子替换仍由共享加载器负责。
  async function inspect(file,target) {
    const text=await file.slice(0,65536).text();
    const match=/"entries"\s*:\s*\[/.exec(text);
    if (!match || !text.trimStart().startsWith("{")) return;
    let header;
    try { header=JSON.parse(text.slice(0,match.index)+'"entries":[]}'); }
    catch { return; }
    const expected=table.metadata(target);
    if (header.ruleset && header.ruleset!==target)
      throw new Error("文件属于"+(labels[header.ruleset] || "其他模式")+"，请切换对局规则");
    if (header.version!=null && ![2,3].includes(header.version)) throw new Error("文件格式 v"+header.version+"，需要 v2 或 v3");
    if (header.rulesVersion && !table.acceptsRules(header.rulesVersion))
      throw new Error("文件规则 "+header.rulesVersion+"，页面规则 "+expected.rulesVersion+"。请刷新当前项目的首页或选择匹配的表");
    if (header.version===3) {
      for (const [key,label] of [["maxRounds","回合上限"],["maxZan","攒上限"]]) {
        if (header[key]!=null && header[key]!==expected[key])
          throw new Error(label+"不符，文件为 "+header[key]+"，页面要求 "+expected[key]);
      }
    }
    if (header.fields && header.version!=null && header.fields!==expected.fields+(header.version===3?",remaining":""))
      throw new Error("状态字段不匹配，文件为 "+header.fields+"，本页需要 "+expected.fields+(header.version===3?",remaining":""));
  }

  async function openRef(ref,ask) {
    if (typeof ref==="string") {
      if (!project || !board.validStrategyRef(ref)) throw new Error("请在本地游戏服务中打开项目策略表");
      const response=await fetch(ref,{cache:"no-store",mode:"same-origin",redirect:"error"});
      if (!response.ok) throw new Error("项目策略表读取失败（HTTP "+response.status+"），请检查 releases 目录");
      return response.blob();
    }
    if (!picker) throw new Error("当前浏览器无法恢复本地文件，请重新选择");
    const handle=handles.get(ref.id) || await storage("get",ref.id);
    if (!handle || handle.name!==ref.name) throw new Error("此浏览器未关联该文件，请重新选择");
    const permission=ask ? await handle.requestPermission({mode:"read"}) : await handle.queryPermission({mode:"read"});
    if (permission!=="granted") {
      handles.set(ref.id,handle);
      throw new Error("需要文件读取权限，请点击「授权并读取」");
    }
    handles.delete(ref.id);
    return handle.getFile();
  }

  async function load(target,{ref,file,handle,ask=false,save=false}) {
    if (busy) return;
    loading(true);
    const title=file?.name || filename(ref);
    function report(message) {
      messages.set(target,message);
      if (target===mode) status.textContent=message;
      byId("aiModeStatus").textContent=message;
    }
    try {
      if (!/\.json$/i.test(title)) throw new Error("请选择 .json 文件");
      report("正在读取 "+title);
      file ??= await openRef(ref,ask);
      await inspect(file,target);
      let last=-1;
      const count=await table.importFile(file,target,fraction=>{
        const percent=Math.floor(fraction*100);
        if (percent!==last) report("校验中 "+percent+"% · "+title);
        last=percent;
      });
      const label=title+"（"+count.toLocaleString()+" 条状态）";
      failed.delete(target);
      active.set(target,{label,ref,preference:identity(reference(target))});
      messages.set(target,"已启用 "+label);
      if (save) {
        try {
          if (handle) await storage("put",ref.id,handle);
          remember(target,ref);
          active.get(target).preference=identity(ref);
        } catch {
          if (handle) storage("delete",ref.id).catch(()=>{});
          messages.set(target,"已启用 "+label+"，浏览器未能保存引用，仅本次生效");
        }
      }
    } catch (error) {
      if (ref && !save && !active.has(target)) failed.add(target);
      const reason=error.name==="NotFoundError" ? "文件已移动或删除，请重新选择" : error.message;
      messages.set(target,title+" 读取失败。"+reason+"。当前使用"+current(target));
    } finally {
      loading(false);
    }
  }

  function restore() {
    mode=board.getSettings().ruleset;
    const ref=reference(mode);
    if (!ref) failed.delete(mode);
    display();
    // 临时表在本页优先，保存温度等无关设置时不重新加载旧表。
    if (ref && active.get(mode)?.preference!==identity(ref)) load(mode,{ref});
  }

  byId("cfrOnce").onclick=()=>byId("cfrFile").click();
  byId("cfrFile").onchange=event=>{
    const file=event.target.files[0];
    event.target.value="";
    if (file) load(mode,{file});
  };
  byId("cfrRemember").onclick=async()=>{
    const target=mode;
    try {
      const [handle]=await window.showOpenFilePicker({multiple:false,types:[{description:"双人策略表",accept:{"application/json":[".json"]}}]});
      const file=await handle.getFile();
      await load(target,{file,handle,ref:{name:file.name,id:crypto.randomUUID()},save:true});
    } catch (error) {
      if (error.name!=="AbortError") status.textContent="无法打开文件，请使用「仅本次使用」。"+error.message;
    }
  };
  byId("cfrUseRelease").onclick=()=>load(mode,{ref:release.value,save:true});
  byId("cfrRetry").onclick=()=>load(mode,{ref:reference(mode),ask:true});
  byId("cfrForget").onclick=()=>{
    try {
      remember(mode,null);
      failed.delete(mode);
      messages.set(mode,"已忘记，下次打开使用默认策略。本页仍使用"+current(mode));
      display();
    } catch (error) { status.textContent=error.message; }
  };
  document.addEventListener("bobozan:strategypreview",({detail})=>{
    mode=detail.ruleset;
    display();
  });
  document.addEventListener("bobozan:tableloaded",()=>{if(!busy) display();});
  document.addEventListener("bobozan:settingschange",restore);
  window.BoBoZanSettings.ready.then(restore);
})();
