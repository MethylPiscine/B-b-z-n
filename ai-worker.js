"use strict";
importScripts("js/engine.js","js/ai/heuristic.js","js/ai/multiplayer.js","js/ai/search.js",
  "js/ai/table-page.js?v=b64","js/ai.js","js/ai/bzp.js?v=b64","js/ai/actions.js","js/ai/seat-random.js",
  "js/ai/joint-search.js","js/ai/model-registry.js?v=b541","js/ai/ppo.js?v=b541","js/ai/dp-core.js","js/ai/dp-lp.js?v=b541","js/ai/d-series.js?v=b52","js/ai/router.js?v=b543",
  "js/ai/auto-select.js?v=b542","js/ai/auto-runtime.js?v=b64");
const automatic=self.BoBoZanAI.automatic.create(self.BoBoZanAI.router.prepare,
  (g,seats,match)=>self.BoBoZanAI.router.decideRound(g,seats,match));
self.onmessage=async({data:{id,state,seats,match,detail,auto}})=>{
  const router=self.BoBoZanAI.router;
  try {
    if(auto){
      const rows=match?await automatic.decideAuto(state,seats,match):await automatic.selectAuto(state,auto.phase);
      return self.postMessage({id,rows});
    }
    const tableFor=await self.BoBoZanAI.automatic.prepareTables(state,seats,{active:!!match});
    const rows=match ? await router.decideRound(state,seats,match,{detail,tableFor}) : await router.prepare(state,seats);
    self.postMessage({id,rows:match?rows:null});
  } catch(e) {self.postMessage({id,error:e.message});}
};
