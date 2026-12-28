/* 服务端在房间进程调度，单机在 Worker 内调用。手动和自动按资源共享加载。 */
(function(root,factory){
  if(typeof module==="object"&&module.exports){
    const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
    const catalog=require("../server/model-catalog");
    module.exports=factory(require("./auto-select"),require("./router"),require("./model-registry"),
      catalog.current,require("./table-page").createTable,require("./bzp"),async(parts,bin)=>{
        const file=path.join(catalog.root,...parts);
        const stat=await fs.promises.lstat(file);
        if(!stat.isFile()||stat.size!==bin.size)throw Error("BZP 文件或长度无效");
        const bytes=await fs.promises.readFile(file);
        if(crypto.createHash("sha256").update(bytes).digest("hex")!==bin.sha256)throw Error("BZP 摘要不匹配");
        return bytes;
      },async(parts,hash)=>{
        const file=path.join(catalog.root,...parts);
        const blob=await fs.openAsBlob(file);
        const digest=crypto.createHash("sha256");
        for await(const chunk of blob.stream())digest.update(chunk);
        if(digest.digest("hex")!==hash)throw Error("策略表摘要不匹配");
        return blob;
      });
  }else{
    const A=root.BoBoZanAI;
    const options={cache:"no-cache",mode:"same-origin",redirect:"error"};
    async function read(parts,integrity){
      const url=["models",...parts].map(encodeURIComponent).join("/");
      const response=await fetch(url,{...options,integrity});
      if(!response.ok)throw Error("读取模型失败 HTTP "+response.status);
      return response;
    }
    A.automatic=factory(A.auto,A.router,A.models,
      async()=> (await read(["catalog.json"])).json(),
      ()=>{
        // 隔离同模式不同算法的数据，同一算法仍复用一张表。
        const previous=A.table;
        try{importScripts("js/ai/table-page.js?v=b64");return A.table;}
        finally{A.table=previous;}
      },A.bzp,(parts,bin)=>A.bzp.browserRead(["models",...parts].map(encodeURIComponent).join("/"),bin),
      async(parts,hash)=>{
        if(!root.Request||!("integrity" in root.Request.prototype))throw Error("浏览器不能校验双人表");
        const sri="sha256-"+btoa(String.fromCharCode(...hash.match(/../g).map(x=>parseInt(x,16))));
        return (await read(parts,sri)).blob();
      });
  }
})(globalThis,function(Auto,R,M,current,createTable,B,readBinary,read){
  "use strict";
  const tables=new Map();
  function remember(mode,id,table){
    tables.set(mode+"/"+id,Promise.resolve(table));
  }
  async function load(c,mode,id,table=createTable()){
    const entry=c.registry?.[mode]?.[id]??(id==="dp-table"?c.registry?.[mode]?.["dp-lp"]:null);
    const file=entry?.table;
    if(!file||!c.tables?.[file])throw Error(mode+" 缺少 "+id+" 默认双人表");
    if(!/^[a-z0-9_(),.-]+\.json$/i.test(file))throw Error("策略表文件名无效");
    const base=M.defaultPath(c,mode,entry.id),row=c.tables[file];
    if(await B.prefer(table,mode,id,file,row,bin=>readBinary([...base,bin.file],bin)))return table;
    if(row.jsonMissing)throw Error("BZP 不可用且缺少 JSON 副本");
    try{
      const blob=await read([...base,file],row.sha256);
      await table.importFile(Object.assign(blob,{name:file}),mode);
    }catch(e){
      throw Error((row.binary?"BZP 不可用，":"")+"双人策略表 "+file+" 读取或校验失败，请检查模型文件。"+e.message);
    }
    return table;
  }
  function tableFor(c,mode,id){
    const key=mode+"/"+id;
    if(!tables.has(key))tables.set(key,load(c,mode,id).catch(e=>{
      tables.delete(key);
      throw e;
    }));
    return tables.get(key);
  }
  function tableId(mode,id){
    return id==="table"?(mode==="standard"?"cfr":"dp-table"):id;
  }
  async function prepareTables(g,seats,{active=false,legacy}={}){
    const mode=g.ruleset,loaded=new Map();
    for(const [i,c] of seats.entries()){
      if(!c||!R.isTable(c.duel)||active&&(!g.players[i].alive||R.resolve(g,c).policy!=="table"))continue;
      if(c.duel==="table"&&legacy)continue;
      const id=tableId(mode,c.duel),key=mode+"/"+id;
      if(!loaded.has(id))loaded.set(id,await (tables.get(key)??tableFor(await current(),mode,id)));
    }
    return c=>c.duel==="table"&&legacy?legacy:loaded.get(tableId(mode,c.duel));
  }
  function create(prepare,decide){
    async function selectAuto(g,phase,cancelled=()=>false){
      let catalog;
      try{catalog=await current();}
      catch(e){catalog={warnings:["无法读取清单 "+e.message]};}
      return Auto.select(g,catalog,{phase,cancelled,prepare:async(resource,config)=>{
        if(M.algorithms[resource].type==="table")return tableFor(catalog,g.ruleset,resource);
        return prepare(g,g.players.map((_,i)=>i===0?config:null),cancelled);
      }});
    }
    // 仅为指定的自动席位批量出招。其余位置传 null，保留原始座位和随机流。
    async function decideAuto(g,temperatures,match,cancelled=()=>false){
      if(!Array.isArray(temperatures)||temperatures.length!==g.players.length)
        throw Error("需要完整的自动座位列表");
      const selection=await selectAuto(g,Auto.phaseOf(g),cancelled);
      const seats=Array.from(temperatures,t=>t===null?null:Auto.configFor(selection.id,selection.phase,t));
      if(cancelled())throw Error("已取消自动选择");
      const table=await tables.get(g.ruleset+"/"+selection.id);
      if(cancelled())throw Error("已取消自动选择");
      const rows=table?await R.decideRound(g,seats,match,{table}):await decide(g,seats,match,cancelled);
      return {selection,rows};
    }
    return {selectAuto,decideAuto};
  }
  async function preload(c,mode,id,table){
    const loaded=await load(c,mode,id,table);
    remember(mode,id,loaded);
    return loaded.source(mode);
  }
  return {create,remember,prepareTables,preload};
});
