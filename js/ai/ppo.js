/* 固定发布的 5e-C-32-e01 / 96。只加载推理权重，不接受外部模型地址。 */
(function(root,factory) {
  if(typeof module==="object" && module.exports) {
    const fs=require("node:fs/promises"),path=require("node:path");
    module.exports=factory(require("../engine.js"),require("node:crypto").webcrypto,
      file=>fs.readFile(path.join(__dirname,"../../models",file)),require("./model-registry"),()=>require("../server/model-catalog").current());
  } else {
    root.BoBoZanAI.ppo96=factory(root.BoBoZan,root.crypto,async(file,hash)=>{
      const url="models/"+file.split("/").map(encodeURIComponent).join("/");
      const opts={cache:"no-cache"};
      // 普通局域网 HTTP 可能没有 SubtleCrypto，此时使用浏览器内置资源完整性校验。
      if(hash&&!root.crypto?.subtle) {
        if(!root.Request||!("integrity" in root.Request.prototype)) throw new Error("此浏览器无法校验模型，请使用 localhost 或 HTTPS");
        opts.integrity="sha256-"+root.btoa(String.fromCharCode(...hash.match(/../g).map(x=>parseInt(x,16))));
      }
      const response=await root.fetch(url,opts);
      if(!response.ok) throw new Error(file+" HTTP "+response.status);
      return new Uint8Array(await response.arrayBuffer());
    },root.BoBoZanAI.models);
  }
})(globalThis,function(E,crypto,read,models,current) {
  "use strict";
  const sha256="0ff177848f48baf73e728489b1d8e502752ded1a8b05358755c19abc565ff557";
  const types=E.ACTION_IDS;
  const width=112;
  const decode=bytes=>JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  const vector=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite);
  const matrix=(a,m,n)=>Array.isArray(a)&&a.length===m&&a.every(row=>vector(row,n));
  let loading;

  async function load() {
    const catalog=current?current():decode(await read("catalog.json"));
    const file=[...models.defaultPath(catalog,"standard","ppo96"),"policy-96.json"].join("/");
    const bytes=await read(file,sha256);
    if(bytes.byteLength!==213309) throw new Error("快照长度错误");
    if(crypto?.subtle) {
      const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
      if(Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("")!==sha256) throw new Error("快照 SHA-256 校验失败");
    }
    const model=decode(bytes);
    if(model.version!=="tri-v1/"+E.RULES_VERSION||model.step!==96||model.symmetryMode!=="C"||
        model.selfMirror!==.5||model.size!==width||types.length*4!==width||
        JSON.stringify(model.types)!==JSON.stringify(types)) throw new Error("快照版本、镜像方案或动作顺序不匹配");
    const [w,b,y,c]=model.weights;
    if(!matrix(w,64,38)||!vector(b,64)||!matrix(y,width+1,64)||!vector(c,width+1))
      throw new Error("网络权重维度或数值错误");
    return {w,b,y,c,source:file};
  }

  function ready() {
    if(!loading) loading=load().catch(error=>{
      loading=null;
      throw new Error("PPO 96 加载失败："+error.message,{cause:error});
    });
    return loading;
  }
  async function prepare() {
    const {source}=await ready();
    return {source,sha256,step:96};
  }

  function features(g,i) {
    const x=[g.round/g.maxRounds,(g.maxRounds-g.round)/g.maxRounds];
    for(let j=0;j<3;j++) {
      const p=g.players[(i+j)%3];
      x.push(+p.alive,p.hp/p.maxHp,p.zan/g.maxZan,+p.infinity,p.flaw,p.pendingFlaw,
        +p.hasFist,p.fistsReceived,+(p.chargedRound===g.round-1),
        types.indexOf(p.temporarySkill)+1,p.deathRound??0,p.deathTier??0);
    }
    if(!vector(x,38)) throw new Error("PPO 96 局面特征无效");
    return x;
  }
  function actionId(g,i,a) {
    const type=types.indexOf(a.type);
    if(type<0) throw new Error("未知策略动作");
    let bits=0;
    for(const id of a.targets||(a.target!=null?[a.target]:[])) {
      const j=g.players.findIndex(p=>p.id===id);
      if(j<0||i===j||!g.players[j].alive) throw new Error("PPO 目标无效");
      bits|=(j-i+3)%3;
    }
    return type*4+bits;
  }
  function dot(x,row,bias) {
    for(let j=0;j<row.length;j++) bias+=x[j]*row[j];
    return bias;
  }
  function forward({w,b,y,c},x,mask) {
    const h=b.map((bias,j)=>Math.tanh(dot(x,w[j],bias)));
    const p=mask.map((ok,k)=>ok?dot(h,y[k],c[k]):-Infinity);
    const max=Math.max(...p);
    let total=0;
    for(let j=0;j<width;j++) total+=(p[j]=Math.exp(p[j]-max));
    return {p:p.map(x=>x/total),value:dot(h,y[width],c[width])};
  }
  const mirror=k=>(k&~3)|[0,2,1,3][k&3];
  async function plan(g,id,items) {
    const i=g.players.findIndex(p=>p.id===id);
    if(g.ruleset!=="standard"||g.players.length!==3||g.maxRounds!==25||g.maxZan!==25||
      g.phase!=="choosing"||!g.players[i]?.alive) throw new Error("PPO 96 仅支持标准原始三人局、25 回合和 25 攒");
    // 阵亡者不压缩。原视角与镜像分别做掩码和 softmax，再将目标映射回来。
    const x=features(g,i),ids=items.map(item=>actionId(g,i,item.action));
    if(!ids.length||new Set(ids).size!==ids.length) throw new Error("PPO 动作编码为空或重复");
    const mask=Array(width).fill(false);
    for(const k of ids) mask[k]=true;
    const net=await ready();
    const a=forward(net,x,mask);
    const b=forward(net,[...x.slice(0,14),...x.slice(26),...x.slice(14,26)],mask.map((_,k)=>mask[mirror(k)]));
    return {probs:ids.map(k=>.5*a.p[k]+.5*b.p[mirror(k)]),
      info:{value:.5*a.value+.5*b.value,sha256,step:96},source:net.source};
  }
  return {prepare,plan};
});
