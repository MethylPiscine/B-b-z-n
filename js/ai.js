/*
 * 波波攒 · AI 入口
 *
 * 文件分工：
 *   js/ai/heuristic.js    策略 A：启发式权重（快、可解释）
 *   js/ai/search.js       策略 B：两层前瞻搜索（双人默认，较强）
 *   js/ai/multiplayer.js  策略 D：多人混战的快速策略（MCTS 的兜底）
 *   js/ai/mcts.js         策略 E：多人 MCTS（>4 人时默认）
 *   js/ai/cases.js        策略 C：案例库 / 监督学习入口
 *   js/ai/beliefs.js      贝叶斯人格信念（观察历史更新后验）
 *   js/ai/levelk.js       Level-k 嵌套推理
 *   js/ai/cfr.js          局部矩阵 CFR 近似纳什混合策略
 *   js/ai/weighted.js     纯权重随机策略（自博弈）
 *
 * 难度：
 *   easy   → 启发式随机
 *   normal → 启发式最优
 *   hard   → 双人搜索 / 3–4 人 CFR / >4 人 MCTS（默认）
 *   expert → 3 人以上强制 CFR
 *
 * 自动路由：
 *   2 人 → 双人搜索；3–4 人 → CFR；>4 人 → MCTS。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("./ai/heuristic.js"),
      require("./ai/search.js"),
      require("./ai/multiplayer.js"),
      require("./ai/mcts.js"),
      require("./ai/cases.js"),
      require("./ai/beliefs.js"),
      require("./ai/levelk.js"),
      require("./ai/cfr.js"),
      require("./ai/weighted.js"),
      require("./ai/table.js")
    );
  } else {
    const ns = root.BoBoZanAI || {};
    root.BoBoZanAI = factory(ns.heuristic, ns.search, ns.multiplayer, ns.mcts, ns.cases, ns.beliefs, ns.levelk, ns.cfr, ns.weighted, ns.table);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (heuristic, search, multiplayer, mcts, cases, beliefs, levelk, cfr, weighted, table) {
  "use strict";

  let level = "hard";

  function aliveCount(state) {
    return state.players.filter(function (p) { return p.alive; }).length;
  }

  function choose(state, aiId, rng) {
    if (level === "selfplay" && weighted) return weighted.choose(state, aiId, rng);
    if (level === "table" && table) {
      const trained = table.choose(state, aiId, rng);
      if (trained) return trained;
    }
    const n = aliveCount(state);
    if (level === "expert" && cfr && n >= 3) return cfr.choose(state, aiId, rng);
    if (n > 4 && mcts) return mcts.choose(state, aiId, rng);
    if (n >= 3 && n <= 4) {
      // 超长对局用快速多人策略兜底，避免 CFR/搜索在互刷局里拖慢
      if (state.round > 20 && multiplayer) return multiplayer.choose(state, aiId, rng);
      if ((level === "hard" || level === "table") && cfr) return cfr.choose(state, aiId, rng);
      if (mcts) return mcts.choose(state, aiId, rng);
      if (multiplayer) return multiplayer.choose(state, aiId, rng);
    }

    // 超长双人残局用启发式兜底，避免两层搜索在互刷局里拖慢
    if (n === 2 && state.round > 20 && heuristic) return heuristic.choose(state, aiId, rng);
    if ((level === "hard" || level === "table") && search) return search.choose(state, aiId, rng);
    if (level === "normal" && heuristic) return heuristic.best(state, aiId);
    if (heuristic) return heuristic.choose(state, aiId, rng);
    return { type: "noop" };
  }

  function best(state, aiId) {
    if (level === "selfplay" && weighted) return weighted.best(state, aiId);
    if (level === "table" && table) {
      const trained = table.best(state, aiId);
      if (trained) return trained;
    }
    const n = aliveCount(state);
    if (level === "expert" && cfr && n >= 3) return cfr.best(state, aiId);
    if (n > 4 && mcts) return mcts.best(state, aiId);
    if (n >= 3 && n <= 4) {
      if (state.round > 20 && multiplayer) return multiplayer.best(state, aiId);
      if ((level === "hard" || level === "table") && cfr) return cfr.best(state, aiId);
      if (mcts) return mcts.best(state, aiId);
      if (multiplayer) return multiplayer.best(state, aiId);
    }

    if (n === 2 && state.round > 20 && heuristic) return heuristic.best(state, aiId);
    if ((level === "hard" || level === "table") && search) return search.best(state, aiId);
    if (heuristic) return heuristic.best(state, aiId);
    return { type: "noop" };
  }

  function setLevel(next) {
    if (["easy", "normal", "hard", "expert", "selfplay", "table"].indexOf(next) >= 0) level = next;
  }

  function getLevel() {
    return level;
  }

  return {
    choose: choose,
    best: best,
    setLevel: setLevel,
    getLevel: getLevel,
    strategies: {
      heuristic: heuristic,
      search: search,
      multiplayer: multiplayer,
      mcts: mcts,
      cases: cases,
      beliefs: beliefs,
      levelk: levelk,
      cfr: cfr,
      weighted: weighted,
      table: table
    }
  };
});
