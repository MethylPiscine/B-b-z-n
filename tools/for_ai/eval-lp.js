// Identical seed per seat pair. Force table coverage, never substitute a fallback.
const Table = require("../../js/ai/table.js");
const Engine = require("../../js/engine.js");
const {evaluate} = require("../../training/tabular_cfr_full.js");
const fs = require("node:fs");
const path = require("node:path");
const outputs = path.join(__dirname, "../../training/outputs");
const [cfrFile = path.join(outputs, "ver0.20/cfr_melee.json"),
       lpFile = path.join(outputs, "ver0.20/dp_lp_melee.json")] = process.argv.slice(2);
const cfr = Table.createTable();
cfr.importEntries(JSON.parse(fs.readFileSync(cfrFile, "utf8")), "melee");
Table.importEntries(JSON.parse(fs.readFileSync(lpFile, "utf8")), "melee");
const config = {ruleset:"melee",state:Table.stateKey(Engine.createGame({ruleset:"melee"}),0),
                seed:20261208,games:2000};
const score = evaluate(config,(s,id,rng)=>{
  const move = cfr.choose(s,id,rng);
  if (!move) throw Error("CFR missing");
  return move;
});
if (score.turns!==score.hits) throw Error("LP missing");
console.log("LP vs CFR",score);
