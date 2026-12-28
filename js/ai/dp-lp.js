/* B2. One immutable value pack per ruleset per compute worker. */
(function(root,factory){
  if(typeof module==="object"&&module.exports){
    const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
    module.exports=factory(require("../engine"),require("./table"),require("./dp-core"),async(mode,meta,write)=>{
      const parts=require("./model-registry").valuePath(require("../server/model-catalog").current(),mode);
      const file=path.join(__dirname,"../../models",...parts,meta.file);
      for(const [name,sri] of Object.entries(meta.rules)){
        const bytes=await fs.promises.readFile(path.resolve(__dirname,"../..",name));
        if("sha256-"+crypto.createHash("sha256").update(bytes).digest("base64")!==sri)
          throw Error("规则源码与发布包不符");
      }
      if((await fs.promises.stat(file)).size!==meta.size) throw Error("价值表长度不符");
      const hash=crypto.createHash("sha256");
      for await(const chunk of fs.createReadStream(file,{highWaterMark:1024*1024})){
        hash.update(chunk);
        write(chunk);
      }
      if("sha256-"+hash.digest("base64")!==meta.sri) throw Error("价值表完整性校验失败");
    });
  }else{
    const ns=root.BoBoZanAI;
    ns.dpLP=factory(root.BoBoZan,ns.strategies.table,ns.dpCore,async(mode,meta,write)=>{
      if(!root.Request||!("integrity" in root.Request.prototype)) throw Error("浏览器无法校验价值表");
      for(const [name,integrity] of Object.entries(meta.rules)){
        const rule=await fetch(name,{integrity,cache:"no-cache"});
        if(!rule.ok)throw Error("无法核验规则源码");
        await rule.arrayBuffer();
      }
      const manifest=await fetch("models/catalog.json",{cache:"no-cache"});
      if(!manifest.ok)throw Error("无法读取价值表清单");
      const parts=ns.models.valuePath(await manifest.json(),mode);
      const response=await fetch(["models",...parts,meta.file].map(encodeURIComponent).join("/"),{integrity:meta.sri,cache:"no-cache"});
      if(!response.ok||!response.body) throw Error("价值表 HTTP "+response.status);
      const reader=response.body.getReader();
      try{
        while(true){
          const {value,done}=await reader.read();
          if(done) break;
          write(value);
        }
      }finally{reader.releaseLock();}
    });
  }
})(globalThis,function(E,T,core,read){
  "use strict";
  const pending=new Map();
  // Only the trusted Node seat workers exchange verified immutable data.
  // The lookup index and all mutable solver state stay private to each worker.
  let sharing;
  function enableSharing(publish){
    const incoming=new Map();
    sharing={publish,incoming};
    return pack=>{
      if(!Object.hasOwn(core.meta,pack.mode)||pack.sri!==core.meta[pack.mode].sri)
        throw Error("共享价值表版本不符");
      if(!pending.has(pack.mode))incoming.set(pack.mode,pack);
    };
  }
  function solver(mode,keys,layers){
    const {n,w,chain}=core.meta[mode];
    const idx=core.buildIndex(keys,n,w);
    for(let i=0;i<n;i++)if(idx.index(idx.key(i),i)!==-1)throw Error("重复状态");
    return core.runtime({mode,n,keys,layers,chain,...idx});
  }
  function checkGame(g){
    if(!Object.hasOwn(core.meta,g.ruleset)||E.RULES_VERSION!=="2026-12-14"||
       !Number.isInteger(g.maxRounds)||g.maxRounds<1||g.maxRounds>25||
       !Number.isInteger(g.round)||g.round<1||g.round>g.maxRounds||E.zanLimit(g)!==E.maxZan(g.ruleset))
      throw Error("DP-LP 需要当前规则、默认攒上限和 1～25 回合");
  }
  async function load(mode){
    const meta=core.meta[mode],{n,w}=meta;
    const shared=sharing?.incoming.get(mode);
    if(shared){
      sharing.incoming.delete(mode);
      return solver(mode,shared.keys,shared.layers);
    }
    const allocate=(Type,count)=>sharing?new Type(new SharedArrayBuffer(count*Type.BYTES_PER_ELEMENT)):new Type(count);
    const keys=allocate(Uint8Array,n*w),layers=[null];
    const parts=[new Uint8Array(4096),keys];
    for(let t=1;t<=25;t++){
      const v=allocate(Float64Array,n);
      layers.push(v);
      parts.push(new Uint8Array(v.buffer));
    }
    parts.push(new Uint8Array(32));
    let part=0,offset=0;
    await read(mode,meta,chunk=>{
      let pos=0;
      while(pos<chunk.length){
        const dest=parts[part];
        if(!dest) throw Error("价值表超长");
        const len=Math.min(dest.length-offset,chunk.length-pos);
        dest.set(chunk.subarray(pos,pos+len),offset);
        pos+=len;offset+=len;
        if(offset===dest.length){part++;offset=0;}
      }
    });
    if(part!==parts.length||new Uint8Array(new Uint16Array([1]).buffer)[0]!==1)
      throw Error("价值表截断或平台字节序不兼容");
    const db=solver(mode,keys,layers);
    sharing?.publish({mode,sri:meta.sri,keys,layers});
    return db;
  }
  function database(g){
    checkGame(g);
    const mode=g.ruleset;
    if(!pending.has(mode))pending.set(mode,load(mode).catch(e=>{
      pending.delete(mode);
      throw Error("DP-LP "+mode+" 价值表加载或校验失败："+e.message);
    }));
    return pending.get(mode);
  }
  const source=g=>"DP-LP · "+core.meta[g.ruleset].file;
  async function prepare(g){
    await database(g);
    return source(g);
  }
  async function plan(g,id,items){
    const alive=g.players.filter(p=>p.alive),me=alive.find(p=>p.id===id);
    if(g.phase!=="choosing"||alive.length!==2||!me)throw Error("DP-LP 仅用于两名存活玩家的选招阶段");
    const other=alive.find(p=>p!==me);
    const pair={...g,players:[me,other],history:[],lastRound:null,activatedFlaws:[]};
    const expected=core.actions(pair,0);
    if(expected.length!==items.length||expected.some((a,i)=>a.type!==items[i].action.type||
       a.target!==items[i].action.target||items[i].action.targets))
      throw Error("DP-LP 双人动作顺序或目标不一致");
    const db=await database(g);
    const inside=db.index(T.stateKey(pair,0))>=0;
    const probs=db.lookup(pair,true);
    return {probs,source:source(g),info:{remaining:g.maxRounds-g.round+1,inside,opponent:other.id}};
  }
  async function forProjection(g){
    const db=await database(g);
    return {lookup:db.lookup,index:key=>db.index(key),valueAt:(t,i)=>(1+db.layers[t][i])/2,source:source(g)};
  }
  const api={prepare,plan,forProjection};
  if(typeof module==="object"&&module.exports&&!require("node:worker_threads").isMainThread)
    api.enableSharing=enableSharing;
  return api;
});
