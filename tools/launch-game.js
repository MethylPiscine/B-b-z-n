"use strict";
const net=require("node:net");
const {execFile}=require("node:child_process");
async function isGame(url) {
  try {
    const r=await fetch(url+"api/health",{signal:AbortSignal.timeout(1500),redirect:"error"});
    if(!r.ok||!r.headers.get("content-type")?.includes("application/json")) return false;
    const data=await r.json();
    return data.ok===true&&data.service==="bobozan";
  } catch {return false;}
}
function available(port){
  return new Promise(resolve=>{
    const s=net.createServer();
    s.once("error",()=>resolve(false));
    s.listen(port,"127.0.0.1",()=>s.close(()=>resolve(true)));
  });
}
function open(url){
  console.log("游戏首页 "+url);
  execFile("rundll32.exe",["url.dll,FileProtocolHandler",url],{windowsHide:true},error=>{
    if(error) {console.error("请在浏览器打开 "+url);process.exitCode=1;}
  });
}
async function launch(show=open,ports=process.env.PORT?[Number(process.env.PORT)]:[5173,5174]){
  if(!ports.every(p=>Number.isInteger(p)&&p>0&&p<=65535)) throw Error("PORT 端口无效");
  const urls=ports.map(p=>"http://127.0.0.1:"+p+"/");
  const found=(await Promise.all(urls.map(isGame))).indexOf(true);
  if(found>=0) {console.log("复用已启动的波波攒服务");show(urls[found]);return;}
  for(const [i,port] of ports.entries()){
    if(!await available(port)) continue;
    process.env.HOST="127.0.0.1";
    process.env.PORT=String(port);
    console.log("正在启动本机服务器，加载策略表需要一些时间，请保持窗口开启…");
    const server=await require("../server").startServer();
    show(urls[i]);
    return server;
  }
  throw Error("端口 "+ports.join("、")+" 已被占用或服务未就绪，请稍后重试。");
}
module.exports=launch;
if(require.main===module) launch().catch(e=>{console.error(e.message);process.exitCode=1;});
