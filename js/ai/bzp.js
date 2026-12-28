/* BZP61LE1. Caller verifies the whole file against the release catalog.
   A row returned to game code must never alias the shared probability pool. */
(function(root,factory){
  if(typeof module==="object"&&module.exports)module.exports=factory(require("../engine"));
  else root.BoBoZanAI.bzp=factory(root.BoBoZan);
})(globalThis,function(E){
  "use strict";
  const limit=1024*1024*1024,H=4096;
  function check(ok,message){if(!ok)throw Error("BZP "+message);}
  function header(b,size,mode,id,file,sha,table){
    check(size<=limit&&size>=H&&b.length>=H&&new Uint8Array(new Uint16Array([1]).buffer)[0]===1,"长度或字节序错误");
    const view=new DataView(b.buffer,b.byteOffset,H),len=view.getUint32(40,true);
    check(view.getUint32(0)===0x425a5036&&view.getUint32(4)===0x314c4531&&len<=H-44,"文件头错误");
    const d=JSON.parse(new TextDecoder("utf8",{fatal:true}).decode(b.subarray(44,44+len)));
    const m=table.metadata(mode),width=mode==="standard"?18:16;
    check(d.version===3&&d.rulesVersion===m.rulesVersion&&d.ruleset===mode&&d.fields===m.fields+",remaining"&&
      d.maxRounds===m.maxRounds&&d.maxZan===m.maxZan&&d.width===width,"与规则不匹配");
    check(d.source===file&&d.sourceSha===sha&&(!d.algorithm||d.algorithm===(id==="cfr"?"CFR":"DP-LP")),"来源或算法不匹配");
    const {n,used,total,unique,maxRounds}=d;
    check([n,used,total,unique].every(x=>Number.isSafeInteger(x)&&x>0)&&n<=200000&&
      used<=total&&total<=120000000&&unique<=n*maxRounds,"数量超限");
    const align=x=>Math.ceil(x/8)*8,stride=width+1;
    const off=H+align(n*stride),start=off+align(n*maxRounds*4);
    check(size===start+used*8,"文件长度不匹配");
    return {n,used,total,unique,maxRounds,stride,width,off,start};
  }
  function open(b,mode,id,file,sha,table){
    const {n,used,total,unique,maxRounds,stride,width,off,start}=header(b,b.length,mode,id,file,sha,table);
    const offsets=new Uint32Array(b.buffer,b.byteOffset+off,n*maxRounds);
    const pool=new Float64Array(b.buffer,b.byteOffset+start,used);
    const slots=new Uint32Array(2**Math.ceil(Math.log2(2*n))),mask=slots.length-1;
    function find(a,p){
      let h=2166136261;
      for(let j=0;j<width;j++)h=Math.imul(h^a[p+j],16777619);
      let s=h&mask;
      for(let tries=0;slots[s];s=(s+1)&mask){
        check(++tries<4096,"索引冲突异常");
        const at=H+(slots[s]-1)*stride;
        let j=0;while(j<width&&b[at+j]===a[p+j])j++;
        if(j===width)break;
      }
      return s;
    }
    const lengths=new Map(),seen=new Uint8Array(Math.ceil(used/8));
    let columns=0,vectors=0;
    for(let i=0;i<n;i++){
      const at=H+i*stride,s=find(b,at),len=b[at+width];
      check(!slots[s]&&len,"状态重复或无动作");slots[s]=i+1;
      const key=Array.from(b.subarray(at,at+width));
      table.validateKey(key,mode);
      const sig=key.slice(1,8).concat(key[16]||0).join(",");
      if(!lengths.has(sig))lengths.set(sig,E.getLegalActions(table.restore(key,mode),"p1").length);
      check(lengths.get(sig)===len,"动作列数不匹配");
      columns+=len*maxRounds;
      for(let j=i;j<offsets.length;j+=n){
        const p=offsets[j];
        check(p+len<=used,"偏移越界");
        const bit=1<<(p&7);
        if(!(seen[p>>>3]&bit)){seen[p>>>3]|=bit;vectors++;}
        let sum=0;
        for(let k=p;k<p+len;k++){
          const v=pool[k];check(v>=0&&v<=1,"概率越界");sum+=v;
        }
        check(Math.abs(sum-1)<=0.00001,"概率总和错误");
      }
    }
    check(columns===total&&vectors===unique,"计数不匹配");
    return {size:offsets.length,get(key){
      const round=key[width];
      if(key.length!==width+1||!Number.isInteger(round)||round<1||round>maxRounds)return;
      const i=slots[find(key,0)]-1;if(i<0)return;
      const p=offsets[(round-1)*n+i],len=b[H+i*stride+width];
      const result=new Array(len);
      for(let j=0;j<len;j++)result[j]=pool[p+j];
      return result;
    }};
  }
  async function prefer(table,mode,id,file,row,read){
    const bin=row?.binary;
    if(!bin||!table.installBinary)return false;
    try{
      check(bin.file===file.replace(/\.json$/,".bzp")&&/^[a-f0-9]{64}$/.test(bin.sha256)&&
        Number.isSafeInteger(bin.size)&&bin.size>=H&&bin.size<=limit,"清单错误");
      const bytes=await read(bin);
      check(bytes.byteLength===bin.size,"长度错误");
      const rows=open(bytes,mode,id,file,row.sha256,table);
      table.installBinary(mode,rows,bin.file);
      return true;
    }catch(e){
      console.warn("[AI]",mode,id,"BZP 不可用，尝试 JSON",e.message);
      return false;
    }
  }
  async function browserRead(url,bin){
    const integrity="sha256-"+btoa(String.fromCharCode(...bin.sha256.match(/../g).map(x=>parseInt(x,16))));
    check(typeof Request!=="undefined"&&"integrity" in Request.prototype,"无法核对摘要");
    const response=await fetch(url,{cache:"no-cache",mode:"same-origin",redirect:"error",integrity});
    check(response.ok,"HTTP "+response.status);
    return new Uint8Array(await response.arrayBuffer());
  }
  return {limit,header,open,prefer,browserRead};
});
