"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {getEnvironmentData,setEnvironmentData}=require("node:worker_threads");
const M=require("../ai/model-registry"),{meta}=require("../ai/dp-core");
const root=path.resolve(__dirname,"../../models"),key="bobozan.models.v1";
const ppoHash="0ff177848f48baf73e728489b1d8e502752ded1a8b05358755c19abc565ff557";
const list=dir=>fs.readdirSync(dir,{withFileTypes:true});
function directories(dir){
  if(!fs.existsSync(dir))return [];
  if(!fs.lstatSync(dir).isDirectory())throw Error("模型目录无效");
  return list(dir).filter(d=>d.isDirectory()).map(d=>d.name).sort();
}
function digest(file,check,inner){
  if(!fs.lstatSync(file).isFile())throw Error("只允许普通文件");
  const hash=crypto.createHash("sha256"),buf=Buffer.allocUnsafe(1024*1024);
  const fd=fs.openSync(file,"r");
  try{
    let n,first=true;
    while((n=fs.readSync(fd,buf,0,buf.length,null))){
      if(first)check?.(buf.subarray(0,n));
      inner?.update(buf.subarray(first?40:0,n));
      first=false;
      hash.update(buf.subarray(0,n));
    }
    if(first)throw Error("空模型文件");
    return hash.digest("hex");
  }finally{fs.closeSync(fd);}
}
function inspectJSON(dir,mode,kind,name,algorithm,pins){
  const files=list(dir).filter(d=>d.name.endsWith(".json")).map(d=>d.name);
  const file=files[0];
  if(files.length!==1||!/^[a-z0-9_(),.-]+\.json$/i.test(file))throw Error("每份双人表需要唯一的 JSON 文件");
  const sha256=digest(path.join(dir,file),chunk=>{
    const text=chunk.toString("utf8"),at=text.search(/"entries"\s*:/);
    if(at<0)throw Error("无策略表头");
    const h=JSON.parse(text.slice(0,at)+'"entries":[]}');
    if(h.ruleset!==mode||h.rulesVersion!=="2026-12-14"||(h.algorithm||"CFR")!==algorithm||
       h.maxRounds!==25||h.maxZan!==(mode==="standard"?25:6))throw Error("双人策略表与目录或规则不匹配");
  });
  if(pins[file]&&pins[file].sha256!==sha256)throw Error("发布表摘要不符 "+file);
  return [file,{mode,kind,name,sha256}];
}
// Keep the JSON filename as the stable identity, even for a binary-only installation.
function inspectTable(dir,mode,kind,name,algorithm,pins,strict,warnings){
  const names=list(dir).map(d=>d.name);
  let pair;
  const json=names.filter(n=>n.endsWith(".json"));
  if(json.length){
    try{pair=inspectJSON(dir,mode,kind,name,algorithm,pins);}
    catch(e){
      if(strict||json.length!==1||!pins[json[0]]?.binary)throw e;
      warnings.push(mode+"/"+kind+" JSON 校验失败，仅尝试已登记的 BZP");
    }
  }
  if(!pair){
    const files=names.filter(n=>n.endsWith(".bzp"));
    const file=files[0]?.replace(/\.bzp$/,".json"),pin=pins[file];
    if(strict||files.length!==1||!pin?.binary||pin.mode!==mode||
       (json.length&&json[0]!==file)||M.parse(pin.kind)?.id!==M.parse(kind)?.id)
      throw Error("缺少已登记的双人策略表");
    pair=[file,{mode,kind,name,sha256:pin.sha256,jsonMissing:true}];
  }
  const [file,row]=pair,binary=file.replace(/\.json$/,".bzp"),pin=pins[file]?.binary;
  if(!names.includes(binary)){
    if(pin)warnings.push(mode+"/"+kind+" 缺少 BZP，改用 JSON");
    return pair;
  }
  try{
    const B=require("../ai/bzp"),target=path.join(dir,binary),size=fs.lstatSync(target).size;
    if(!strict&&(!pin||pin.file!==binary||pin.size!==size))throw Error("未登记或大小不符");
    const inner=crypto.createHash("sha256");
    let expected;
    const sha256=digest(target,chunk=>{
      B.header(chunk,size,mode,algorithm==="CFR"?"cfr":"dp-table",file,row.sha256,require("../ai/table"));
      expected=chunk.toString("hex",8,40);
    },strict?inner:null);
    if(strict?inner.digest("hex")!==expected:pin.sha256!==sha256)throw Error("摘要不符");
    row.binary={file:binary,size,sha256};
  }catch(e){
    if(strict||row.jsonMissing)throw e;
    warnings.push(mode+"/"+kind+" BZP "+(e.code||e.message)+"，改用 JSON");
  }
  return pair;
}
function build(dir=root,{strict=true,pins={}}={}){
  const c={version:1,standard:{},melee:{},tables:{},registry:{},warnings:[]};
  function issue(message){
    if(strict)throw Error(message);
    c.warnings.push(message);
  }
  for(const mode of M.modes){
    const base=path.join(dir,mode),registry=c.registry[mode]={};
    let folders;
    try{
      if(fs.existsSync(dir)&&!fs.lstatSync(dir).isDirectory())throw Error("模型根目录无效");
      folders=directories(base);
    }catch(e){issue(mode+" "+(e.code||e.message));continue;}
    if(!folders.length)c.warnings.push(mode+" 未发现算法目录");
    const groups=new Map(),priorities=new Map();
    for(const folder of folders){
      const row=M.parse(folder);
      if(!row){issue(mode+"/"+folder+" 未注册或命名无效");continue;}
      if(!groups.has(row.id))groups.set(row.id,[]);
      groups.get(row.id).push(row);
    }
    for(const [id,rows] of groups){
      if(rows.length!==1){issue(mode+" 重复算法目录 "+id);continue;}
      const row=rows[0],kind=row.folder,folder=path.join(base,kind);
      const {type,requires}=M.algorithms[id];
      if(row.priority!==null){
        if(priorities.has(row.priority))c.warnings.push(mode+" 优先级重复 "+priorities.get(row.priority)+" / "+kind);
        priorities.set(row.priority,kind);
      }
      try{
        const names=directories(folder),defaults=names.filter(n=>n.startsWith("_"));
        if(defaults.length>1)throw Error("多个默认成果");
        if(names.some(n=>!(n.startsWith("_")?M.validDefault(n):M.validName(n))))throw Error("成果目录名无效");
        const selected=defaults[0]??null,entries=[];
        const entry={...row,type,selected};
        if(requires)entry.requires=requires;
        if(type==="values"){
          const spec=meta[mode],flat=list(folder).some(d=>d.name===spec.file);
          if(flat&&names.some(n=>fs.existsSync(path.join(folder,n,spec.file))))throw Error("新旧价值表目录混用");
          const legacyTable=selected&&list(path.join(folder,selected)).some(d=>d.name.endsWith(".json"))&&
            !fs.existsSync(path.join(folder,selected,spec.file));
          if(flat||legacyTable)entry.flat=true;
          if(flat||(selected&&!legacyTable)){
            const file=path.join(folder,flat?"":selected,spec.file);
            if(fs.lstatSync(file).size!==spec.size||"sha256-"+Buffer.from(digest(file),"hex").toString("base64")!==spec.sri)
              throw Error("价值表长度或摘要不符");
            entry.file=spec.file;
          }
        }
        if(["weights","values","table"].includes(type)&&!selected&&!entry.flat&&!(mode==="melee"&&id==="ppo96"))
          c.warnings.push(mode+"/"+kind+" 未指定默认成果");
        if(type==="weights"&&selected){
          if(mode!=="standard"||digest(path.join(folder,selected,"policy-96.json"))!==ppoHash)
            throw Error("仅接受标准 PPO 96 冻结成果");
          entry.file="policy-96.json";
        }
        if(type==="table"||entry.flat){
          for(const name of names){
            if(!strict&&name!==selected)continue;
            const sub=path.join(folder,name);
            if(entry.flat&&!list(sub).some(d=>d.name.endsWith(".json")))continue;
            const pair=inspectTable(sub,mode,kind,name,id==="cfr"?"CFR":"DP-LP",pins,strict,c.warnings);
            if(c.tables[pair[0]]||entries.some(e=>e[0]===pair[0]))throw Error("重复策略表文件名");
            entries.push(pair);
            if(selected===name)entry.table=pair[0];
          }
        }
        Object.assign(c.tables,Object.fromEntries(entries));
        registry[id]=entry;
        c[mode][kind]=names;
      }catch(e){issue(mode+"/"+kind+" "+(e.code||e.message));}
    }
  }
  return c;
}
// 服务器、联机工作线程和 HTTP 使用同一次扫描结果。离线工具仍可使用发布清单。
function startCatalog(){
  let pins={};
  try{pins=JSON.parse(fs.readFileSync(path.join(root,"catalog.json"),"utf8")).tables||{};}
  catch(e){if(e.code!=="ENOENT")console.warn("[AI] 无法读取静态清单",e.message);}
  const catalog=build(root,{strict:false,pins});
  setEnvironmentData(key,catalog);
  return catalog;
}
function current(){
  return getEnvironmentData(key)??JSON.parse(fs.readFileSync(path.join(root,"catalog.json"),"utf8"));
}
module.exports={build,startCatalog,current,root};
