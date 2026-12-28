/* 工作台 match-v1 使用 SHA-256 的前四字节。无 Web Crypto 的局域网页另用显式版本。 */
(function(root,factory) {
  if(typeof module==="object" && module.exports) module.exports=factory(require("node:crypto").webcrypto);
  else (root.BoBoZanAI ||= {}).seatRandom=factory(root.crypto);
})(globalThis,function(crypto) {
  "use strict";
  function uint32(value) {
    if(!Number.isInteger(value)||value<0||value>0xffffffff) throw new RangeError("种子或局号超出范围");
    return value;
  }

  async function derive(protocol,parts) {
    const key=JSON.stringify(parts);
    if(protocol==="local-v1") {
      let h=2166136261;
      for(let i=0;i<key.length;i++) h=Math.imul(h^key.charCodeAt(i),16777619);
      return h>>>0;
    }
    if(protocol!=="match-v1" || !crypto?.subtle) throw new Error("不支持该随机协议，无法精确复现");
    const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key));
    return new DataView(bytes).getUint32(0);
  }

  async function match(seed,index=0,protocol=crypto?.subtle?"match-v1":"local-v1") {
    if(typeof seed!=="string") uint32(seed);
    const gameSeed=await derive(protocol,[protocol,seed,uint32(index)]);
    return Object.freeze({protocol,gameSeed});
  }

  async function drawFor({protocol,gameSeed},round,seat,id) {
    let x=await derive(protocol,[uint32(gameSeed),round,seat,id]);
    return ()=>{
      x=(x+0x9e3779b9)>>>0;
      let z=Math.imul(x^(x>>>16),0x21f0aaad);
      z=Math.imul(z^(z>>>15),0x735a2d97);
      return ((z^(z>>>15))>>>0)/4294967296;
    };
  }
  return {match,drawFor};
});
