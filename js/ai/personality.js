/*
 * 波波攒 · 人格占位（ver26.11.16）
 *
 * 五类人格（利己/利群/害人/墙头草/复仇者）已移除。
 * 这里只保留一个“默认”占位，等新的多维 0–100 性格设计完成后再替换。
 *
 * 保留的接口（兼容现有搜索/CFR/MCTS）：
 *   TYPES / KEYS / DEFAULT / normalize / get
 *   leader / secondLeader / lastAttacker / scoreOf
 *   pickTarget / adjustWeights / utility / evaluate
 *   rankingValue / rankingScore
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../engine.js"));
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.personality = factory(root.BoBoZan);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Engine) {
  "use strict";

  const TYPES = {
    default: { id: "default", name: "默认", desc: "占位人格：等多维性格设计完成后再替换。" }
  };
  const KEYS = ["default"];
  const DEFAULT = "default";

  function normalize(value) {
    // 旧字段/未知值统一回落到默认占位；未来可接受 0–100 特质向量
    return DEFAULT;
  }

  function get(state, playerId) {
    return DEFAULT;
  }

  function others(state, playerId) {
    return state.players.filter(function (p) {
      return p.alive && p.id !== playerId;
    });
  }

  function scoreOf(p) {
    return p.hp + p.zan * 0.3 + (p.infinity ? 4 : 0) - (p.flaw + p.pendingFlaw) * 2;
  }

  function leader(state, excludeId) {
    const list = others(state, excludeId);
    if (!list.length) return null;
    return list.slice().sort(function (a, b) { return scoreOf(b) - scoreOf(a); })[0];
  }

  function secondLeader(state, excludeId) {
    const list = others(state, excludeId).slice().sort(function (a, b) { return scoreOf(b) - scoreOf(a); });
    return list.length > 1 ? list[1] : (list[0] || null);
  }

  /* 最近 6 回合里，谁打过我（单体目标） */
  function lastAttacker(state, playerId) {
    const history = (state.history || []).slice(-6);
    for (let i = history.length - 1; i >= 0; i--) {
      const actions = history[i].actions || [];
      for (let j = 0; j < actions.length; j++) {
        const a = actions[j];
        if (!a || a.playerId === playerId) continue;
        if (a.target === playerId || (a.targets && a.targets.indexOf(playerId) >= 0)) {
          return a.playerId;
        }
      }
    }
    return null;
  }

  /*
   * 占位目标选择：能击杀的残血优先，否则打领先者。
   * 未来的多维性格会在这里按特质权重选择目标。
   */
  function pickTarget(type, state, playerId) {
    const enemies = others(state, playerId);
    if (!enemies.length) return null;

    const killable = enemies.filter(function (e) { return e.hp <= 2; });
    if (killable.length) {
      return killable.sort(function (a, b) { return a.hp - b.hp; })[0];
    }
    return leader(state, playerId) || enemies[0];
  }

  /* 占位：不做人格加权；未来由特质向量决定 */
  function adjustWeights(type, scored) {
    return scored;
  }

  /*
   * 名次感知（按“多玩家同行动AI设计.docx”）：
   *   g(r) = (n - r) / (n - 1) 线性；并列名次取占用位置的平均值。
   *   返回 [-1, 1]：冠军 +1，垫底 -1，并列取平均后的值。
   */
  function rankingValue(state, playerId) {
    if (!state) return -1;
    const ranking = (state.ranking && state.ranking.length)
      ? state.ranking
      : Engine.computeRanking(state);
    const mine = ranking.find(function (r) { return r.playerId === playerId; });
    if (!mine) return -1;
    const n = ranking.length;
    if (n <= 1) return 1;
    const tied = ranking.filter(function (r) { return r.rank === mine.rank; }).length;
    const avgPos = mine.rank + (tied - 1) / 2;
    const utility = (n - avgPos) / (n - 1);
    return utility * 2 - 1;
  }

  /* 0..1 版本，给 MCTS / CFR / 搜索的叶子评估 */
  function rankingScore(state, playerId) {
    return (rankingValue(state, playerId) + 1) / 2;
  }

  /* 原始局面价值（不是 0..1，给调试/比较用） */
  function utility(state, playerId) {
    const me = Engine.getPlayer(state, playerId);
    if (!me) return -999;

    if (state.phase === "gameover") {
      return rankingValue(state, playerId) * 100;
    }

    const top = leader(state, playerId);
    let v = scoreOf(me);
    if (top) v -= scoreOf(top) * 0.1;
    return v;
  }

  /* MCTS/CFR 用的 0..1 价值；非终局最高 0.9，保证“现在能赢”优先 */
  function evaluate(state, playerId) {
    const me = Engine.getPlayer(state, playerId);
    if (!me) return 0;
    if (state.phase === "gameover") {
      return rankingScore(state, playerId);
    }
    const winProb = 0.5 + 0.5 * Math.tanh(utility(state, playerId) / 8);
    return 0.1 + 0.8 * winProb;
  }

  return {
    TYPES: TYPES,
    KEYS: KEYS,
    DEFAULT: DEFAULT,
    normalize: normalize,
    get: get,
    leader: leader,
    secondLeader: secondLeader,
    lastAttacker: lastAttacker,
    pickTarget: pickTarget,
    adjustWeights: adjustWeights,
    utility: utility,
    evaluate: evaluate,
    rankingValue: rankingValue,
    rankingScore: rankingScore,
    scoreOf: scoreOf
  };
});
