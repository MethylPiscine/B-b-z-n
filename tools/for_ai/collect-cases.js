/*
 * 波波攒 · 案例采集器（策略蒸馏）
 *
 * 流程：
 *   1. 快速自对弈若干局，记录每个回合“选择阶段”的所有存活角色局面；
 *   2. 对残局/关键局面（≤3 人）用“高预算教师”重新标注最佳动作：
 *      终局规则(maximin/逼平) → 双人搜索 → CFR；
 *   3. 按特征向量去重、多数投票，写出 cases/cases.json；
 *      Node 端服务启动时会自动 load；浏览器端写 js/data/cases-data.js。
 *
 * 用法：
 *   node tools/for_ai/collect-cases.js -games 20 -players 3
 *   node tools/for_ai/collect-cases.js -games 200        # 积累几百上千条
 */
"use strict";

const path = require("node:path");
const fs = require("node:fs");
const Engine = require("../../js/engine.js");
const AI = require("../../js/ai.js");
const Cases = require("../../js/ai/cases.js");
const Search = require("../../js/ai/search.js");
const CFR = require("../../js/ai/cfr.js");
const Personality = require("../../js/ai/personality.js");

/* ---------------- 参数 ---------------- */
function argValue(name, fallback) {
  const prefix = name + "=";
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a.indexOf(prefix) === 0) return a.slice(prefix.length);
    if (a === name) {
      const next = process.argv[i + 1];
      if (next && next[0] !== "-") return next;
      return true;
    }
  }
  return fallback;
}

const GAMES = Number(argValue("-games", 12)) || 12;
const PLAYERS = Number(argValue("-players", 3)) || 3;
const RANDOM_START = !!argValue("-random", false);
const OUT = path.join(__dirname, "..", "..", "training", "cases.json");
const MAX_ROUNDS = 30;

/* ---------------- 快照 ---------------- */
function capture(state, aiId) {
  return {
    version: state.version,
    mode: state.mode,
    round: state.round,
    phase: "choosing",
    players: state.players.map(function (p) { return Object.assign({}, p); }),
    history: (state.history || []).slice(-8),
    lastRound: null,
    winner: null,
    ranking: [],
    maxRounds: state.maxRounds
  };
}

/* ---------------- 教师 ---------------- */
function teacherAction(state, aiId) {
  const n = state.players.filter(function (p) { return p.alive; }).length;
  if (n === 2) {
    try {
      const best = Search.best(state, aiId);
      return { action: best, src: "search" };
    } catch (error) { /* ignore */ }
  }
  try {
    const st = CFR.strategy(state, aiId, { iterations: 600, myTop: 6, oppTop: 2, maxPlans: 6 });
    if (st.actions && st.actions.length) {
      let bestIdx = 0;
      for (let i = 1; i < st.probs.length; i++) {
        if (st.probs[i] > st.probs[bestIdx]) bestIdx = i;
      }
      if (st.actions[bestIdx]) return { action: { type: st.actions[bestIdx].opt.type }, src: "cfr" };
    }
  } catch (error) { /* ignore */ }
  return null;
}

/* ---------------- 去重桶 ---------------- */
function bucket(vector) {
  return vector.join("|");
}

/* ---------------- 自对弈 ---------------- */
function randInt(a, b) {
  return a + Math.floor(Math.random() * (b - a + 1));
}

function runGame(nPlayers) {
  const players = [];
  for (let i = 0; i < nPlayers; i++) {
    const cfg = { id: "p" + (i + 1), name: "P" + (i + 1) };
    if (RANDOM_START) {
      cfg.hp = randInt(2, 8);
      cfg.zan = randInt(0, 10);
      cfg.flaw = Math.random() < 0.15 ? randInt(1, 2) : 0;
      if (Math.random() < 0.08) cfg.infinity = true;
      cfg.personality = Personality.KEYS[randInt(0, Personality.KEYS.length - 1)];
    }
    players.push(cfg);
  }
  const s = Engine.createGame({ players: players, maxRounds: MAX_ROUNDS });
  const recorded = [];
  let rounds = 0;
  while (s.phase !== "gameover" && rounds < MAX_ROUNDS) {
    const alive = s.players.filter(function (p) { return p.alive; });
    const moves = alive.map(function (p) { return AI.choose(s, p.id); });
    alive.forEach(function (p) {
      recorded.push({ state: capture(s, p.id), actor: p.id });
    });
    Engine.resolveRound(s, moves);
    if (s.phase !== "gameover") Engine.beginRound(s);
    rounds++;
  }
  return recorded;
}

/* ---------------- 主流程 ---------------- */
Cases.clear();
AI.setLevel("selfplay"); // 自博弈数据生成使用纯权重随机，保证多样性
const buckets = new Map();

for (let g = 0; g < GAMES; g++) {
  const recorded = runGame(PLAYERS);
  recorded.forEach(function (rec) {
    const n = rec.state.players.filter(function (p) { return p.alive; }).length;
    if (n > 3) return; // 只学残局/关键局面
    const teach = teacherAction(rec.state, rec.actor);
    if (!teach) return;
    const actorP = rec.state.players.find(function (p) { return p.id === rec.actor; });
    if (teach.action.type === "noop" && actorP && actorP.flaw === 0) return; // 非破绽的 noop 多半是噪声
    const vector = Cases.vectorOf(rec.state, rec.actor);
    if (!vector) return;
    const key = bucket(vector);
    if (!buckets.has(key)) {
      buckets.set(key, { vector: vector, counts: {}, votes: {} });
    }
    const entry = buckets.get(key);
    const type = teach.action.type;
    entry.counts[type] = (entry.counts[type] || 0) + 1;
    entry.votes[type] = entry.votes[type] || { src: teach.src, first: rec.state.round };
  });
}

const out = [];
buckets.forEach(function (entry) {
  let bestType = null;
  let bestCount = 0;
  Object.keys(entry.counts).forEach(function (t) {
    if (entry.counts[t] > bestCount) { bestCount = entry.counts[t]; bestType = t; }
  });
  if (!bestType) return;
  const total = Object.keys(entry.counts).reduce(function (s, t) { return s + entry.counts[t]; }, 0);
  if (bestCount / total < 0.6) return; // 冲突严重就不收
  out.push({
    vector: entry.vector,
    action: { type: bestType },
    note: "collect:" + (entry.votes[bestType] ? entry.votes[bestType].src : "?"),
    weight: bestCount
  });
});

out.sort(function (a, b) { return (b.weight || 0) - (a.weight || 0); });
const all = Cases.examples.concat(out);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(all, null, 2), "utf8");

/* 浏览器端数据（index.html 直接加载） */
const browserOut = path.join(__dirname, "..", "..", "training", "cases-data.js");
const wrapper =
  "/* auto-generated by tools/for_ai/collect-cases.js; do not edit by hand */\n" +
  "(function (root) {\n" +
  "  root.BoBoZanCaseData = " + JSON.stringify(out) + ";\n" +
  "})(typeof globalThis !== \"undefined\" ? globalThis : this);\n";
fs.writeFileSync(browserOut, wrapper, "utf8");

console.log("games=" + GAMES + " players=" + PLAYERS + " random=" + RANDOM_START);
console.log("专家示例: " + Cases.examples.length + "，采集: " + out.length + "，合计: " + all.length);
const byType = {};
out.forEach(function (c) { byType[c.action.type] = (byType[c.action.type] || 0) + 1; });
console.log("动作分布: " + JSON.stringify(byType));
console.log("输出: " + OUT);
console.log("浏览器: " + browserOut);
