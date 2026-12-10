// 固定种子换边，比较默认双人策略与归档表或肉搏启发式。
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const Table = require("../js/ai/table.js");
const Engine = require("../js/engine.js");
const Search = require("../js/ai/search.js");
const Heuristic = require("../js/ai/heuristic.js");
const { evaluate } = require("../training/tabular_cfr_full.js");

const old = Table.createTable();
old.importEntries(JSON.parse(fs.readFileSync(path.join(__dirname,
  "../training/deprecated/cfr/v1-10d/cfr_strategy_full_H.json"), "utf8")));
let oldHits = 0;
function opponent(s,id,rng) {
  if (s.ruleset === "melee") return Heuristic.choose(s,id,rng);
  const move = old.choose(s,id,rng);
  if (move) {
    oldHits++;
    return move;
  }
  return (s.round > 20 ? Heuristic : Search).choose(s,id,rng);
}
for (const ruleset of ["standard","melee"]) {
  if (!Table.ensureLoaded(ruleset)) throw new Error("无法加载 " + ruleset);
  const state = Table.stateKey(Engine.createGame({ruleset}),0);
  const result = evaluate({ruleset,state,games:1000,seed:20261207},opponent);
  console.log(ruleset, result, ruleset === "standard" ? {oldHits} : "");
  for (const key of [[6,1,0,0,0,0,0,0,6,1,0,0,0,0,0,0],[6,0,0,0,0,1,1,1,6,0,0,0,0,1,1,1]]) {
    const hit = Table.lookup(Table.restore(key,ruleset),"p1");
    console.log(key.join(","), hit?.options.map((o,i) => o.type + "=" + hit.probs[i].toFixed(6)));
  }
}
