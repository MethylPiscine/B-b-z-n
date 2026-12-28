/* 双人查表与搜索，多人按公开局面模拟。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./ai/table.js"), require("./ai/multiplayer.js"),
      require("./ai/search.js"), require("./ai/heuristic.js"),
      require("./ai/cases.js"), require("./ai/weighted.js"));
    module.exports.router = require("./ai/router.js");
  } else {
    const ns = root.BoBoZanAI;
    root.BoBoZanAI = factory(ns.table, ns.multiplayer, ns.search, ns.heuristic);
  }
})(globalThis, function (table, multiplayer, search, heuristic, cases, weighted) {
  "use strict";
  let level = "hard";

  function fallback(state) {
    if (level==="selfplay" && weighted) return weighted;
    if (state.players.filter(p=>p.alive).length>=3) return multiplayer;
    return state.round>20 || ["easy","normal"].includes(level) ? heuristic : search;
  }

  function choose(state,id,rng,gameSeed) {
    if (level==="table") {
      const trained = strategies.table.choose(state,id,rng);
      if (trained) return trained;
    }
    const policy = fallback(state);
    if (policy===multiplayer) return policy.choose(state,id,rng,gameSeed);
    return level==="normal" && policy===heuristic && state.round<=20
      ? policy.best(state,id) : policy.choose(state,id,rng);
  }

  function best(state,id) {
    if (level==="table") {
      const trained = strategies.table.best(state,id);
      if (trained) return trained;
    }
    return fallback(state).best(state,id);
  }

  function inspect(state,id,temp) {
    if (level!=="table") return {strategy:level,rows:[],reason:"当前未启用查表策略"};
    const report = {};
    const dist = strategies.table.distribution(state,id,temp,report);
    if (dist) {
      const total = dist.raw.reduce((a,b)=>a+b,0);
      return {...report,strategy:"table",rows:dist.options.map((opt,i)=>({
        opt,base:dist.raw[i]/total,prob:dist.probs[i]/dist.total
      }))};
    }
    const policy = fallback(state);
    if (policy===heuristic) {
      const scores = heuristic.scoreOptions(state,id);
      const total = scores.reduce((n,v)=>n+v.w,0);
      return {...report,strategy:policy.name,rows:scores.map(({opt,w})=>({opt,prob:w/total}))};
    }
    return {...report,strategy:policy.name,rows:policy.distribution(state,id)};
  }

  function setLevel(next) {
    if (["easy","normal","hard","table"].includes(next) || (weighted && next==="selfplay")) level=next;
  }

  const strategies = {table,multiplayer,search,heuristic};
  if (weighted) Object.assign(strategies,{cases,weighted});
  return {choose,best,inspect,setLevel,getLevel:()=>level,strategies};
});
