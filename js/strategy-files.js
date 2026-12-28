/* 仅允许项目清单中的正式表，不接收浏览器偏好、路径或文件句柄。 */
(function(root) {
  "use strict";
  function locate(catalog,mode) {
    const models=typeof module==="object"&&module.exports?require("./ai/model-registry"):root.BoBoZanAI.models;
    const split=Object.keys(catalog.melee||{}).some(k=>models.parse(k)?.id==="dp-table");
    const id=mode==="standard"?"cfr":split?"dp-table":"dp-lp";
    const [,kind,selected]=models.defaultPath(catalog,mode,id);
    const rows=Object.entries(catalog.tables||{}).filter(([,v])=>
      v.mode===mode&&v.kind===kind&&v.name===selected);
    if(!kind||catalog.version!==1||rows.length!==1) throw Error("没有唯一的默认双人表");
    const [file,{name}]=rows[0];
    if(!/^[a-z0-9_(),.-]+\.json$/i.test(file))
      throw Error("策略表路径无效");
    return ["models",mode,kind,name,file];
  }
  if(typeof module==="object"&&module.exports) {module.exports=locate;return;}
  const table=root.BoBoZanAI.strategies.table;
  const pending=new Map();
  async function load(mode,report) {
    report("正在读取双人策略表…");
    const options={cache:"no-cache",mode:"same-origin",redirect:"error"};
    const catalog=await fetch("models/catalog.json",options);
    if(!catalog.ok) throw Error("无法读取模型清单");
    const c=await catalog.json(),parts=locate(c,mode);
    const file=parts.at(-1),row=c.tables[file],bzp=root.BoBoZanAI.bzp;
    const binary=bzp&&await bzp.prefer(table,mode,mode==="standard"?"cfr":"dp-table",file,row,
      bin=>bzp.browserRead([...parts.slice(0,-1),bin.file].map(encodeURIComponent).join("/"),bin));
    if(!binary)await loadJSON(parts,row,mode,report);
    document.dispatchEvent(new CustomEvent("bobozan:officialtable",{detail:{mode,ok:true}}));
    document.dispatchEvent(new Event("bobozan:tableloaded"));
  }
  async function loadJSON(parts,row,mode,report){
    if(row.jsonMissing)throw Error("BZP 不可用且缺少 JSON 副本");
    const options={cache:"no-cache",mode:"same-origin",redirect:"error"};
    if(row.sha256&&root.Request&&"integrity" in root.Request.prototype)
      options.integrity="sha256-"+btoa(String.fromCharCode(...row.sha256.match(/../g).map(x=>parseInt(x,16))));
    const response=await fetch(parts.map(encodeURIComponent).join("/"),options);
    if(!response.ok) throw Error("无法读取 "+parts.at(-1));
    const blob=Object.assign(await response.blob(),{name:parts.at(-1)});
    const header=await blob.slice(0,65536).text();
    if(!header.includes('"entries"')||!header.includes(table.metadata(mode).rulesVersion))
      throw Error("双人策略表版本不符或未下载完整，请检查 models");
    await table.importFile(blob,mode,f=>report("正在校验策略表 "+Math.floor(f*100)+"%"));
  }
  root.BoBoZanDuelTable=(mode,report=()=>{})=>{
    if(root.location.protocol==="file:") return Promise.resolve();
    if(!pending.has(mode)) pending.set(mode,load(mode,report).catch(e=>{
      pending.delete(mode);
      document.dispatchEvent(new CustomEvent("bobozan:officialtable",{detail:{mode,ok:false}}));
      throw e;
    }));
    return pending.get(mode);
  };
  root.BoBoZanDuelTable.locate=locate;
})(globalThis);
