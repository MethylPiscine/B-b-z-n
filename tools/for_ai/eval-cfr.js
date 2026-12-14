// 固定种子换边，比较双人策略与当前引擎的内置基准。
"use strict";
const Table = require("../../js/ai/table.js");
const Engine = require("../../js/engine.js");
const Heuristic = require("../../js/ai/heuristic.js");
const { evaluate } = require("../../training/tabular_cfr_full.js");

function opponent(s,id,rng) {
  return Heuristic.choose(s,id,rng);
}
for (const ruleset of ["standard","melee"]) {
  if (!Table.ensureLoaded(ruleset)) throw new Error("无法加载 " + ruleset);
  const state = Table.stateKey(Engine.createGame({ruleset}),0);
  const result = evaluate({ruleset,state,games:1000,seed:20261207},opponent);
  console.log(ruleset, result);
  for (const key of [[6,1,0,0,0,0,0,0,6,1,0,0,0,0,0,0],[6,0,0,0,0,1,1,1,6,0,0,0,0,1,1,1]]) {
    const hit = Table.lookup(Table.restore(key,ruleset),"p1");
    console.log(key.join(","), hit?.options.map((o,i) => o.type + "=" + hit.probs[i].toFixed(6)));
  }
}
