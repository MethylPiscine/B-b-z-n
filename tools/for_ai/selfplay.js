/*
 * 波波攒 · 自我对局评测
 *
 * 用法：
 *   node tools/for_ai/selfplay.js 100
 *   node tools/for_ai/selfplay.js 200 search heuristic
 *
 * 参数：
 *   第 1 个：局数（默认 50）
 *   第 2 个：A 方策略（search / heuristic，默认 search）
 *   第 3 个：B 方策略（search / heuristic，默认 heuristic）
 *
 * 这个脚本只读引擎和 AI 策略，用来评估改动是否真的变强。
 */
"use strict";

const Engine = require("../../js/engine.js");
const heuristic = require("../../js/ai/heuristic.js");
const search = require("../../js/ai/search.js");
const weighted = require("../../js/ai/weighted.js");

const strategies = { heuristic: heuristic, search: search, weighted: weighted };

const games = Math.max(1, parseInt(process.argv[2], 10) || 50);
const nameA = strategies[process.argv[3]] ? process.argv[3] : "search";
const nameB = strategies[process.argv[4]] ? process.argv[4] : "heuristic";

const strategyA = strategies[nameA];
const strategyB = strategies[nameB];

let winsA = 0;
let winsB = 0;
let draws = 0;
let totalRounds = 0;
let capped = 0;

const MAX_ROUNDS = Engine.MAX_ROUNDS;

for (let g = 0; g < games; g++) {
  const state = Engine.createGame({
    players: [
      { id: "a", name: "A" },
      { id: "b", name: "B" }
    ]
  });

  let rounds = 0;
  while (state.phase !== "gameover" && rounds < MAX_ROUNDS) {
    const moveA = strategyA.choose(state, "a");
    const moveB = strategyB.choose(state, "b");
    Engine.resolveRound(state, [moveA, moveB]);
    if (state.phase !== "gameover") Engine.beginRound(state);
    rounds++;
  }

  totalRounds += rounds;
  if (rounds >= MAX_ROUNDS) capped++;
  if (state.winner === "a") winsA++;
  else if (state.winner === "b") winsB++;
  else draws++;
}

console.log("");
console.log("  自我对局评测");
console.log("  A = " + nameA + "，B = " + nameB + "，共 " + games + " 局");
console.log("  A 胜: " + winsA + "    B 胜: " + winsB + "    平局: " + draws);
console.log("  A 胜率: " + ((winsA / games) * 100).toFixed(1) + "%");
console.log("  平均回合: " + (totalRounds / games).toFixed(1) +
  (capped ? "（有 " + capped + " 局达到 " + MAX_ROUNDS + " 回合上限）" : ""));
console.log("");
