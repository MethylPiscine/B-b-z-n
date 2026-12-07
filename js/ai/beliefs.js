/*
 * 波波攒 · 贝叶斯人格信念
 *
 * 观察对手的历史动作，用贝叶斯更新“对手是哪种人格”的后验概率。
 * 不偷看真实 personality；只用公开的 history。
 *
 * 证据模型（软似然）：
 *  - 打领先者      → 利群 / 害人
 *  - 打第二领先者  → 墙头草
 *  - 打最近攻击过自己的人 → 复仇者
 *  - 吸 / 偷招      → 墙头草
 *  - 自爆          → 害人
 *  - 长期攒 / 防御  → 利己 / 利群（弱证据）
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../engine.js"), require("./personality.js"));
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.beliefs = factory(root.BoBoZan, root.BoBoZanAI.personality);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Engine, personality) {
  "use strict";

  const KEYS = personality.KEYS;
  const PRIOR = {
    selfish: 0.30,
    collective: 0.20,
    spiteful: 0.20,
    opportunist: 0.15,
    vengeful: 0.15
  };
  const TEMPERATURE = 1.25; // 越大越“软”，避免一两回合就锁死
  const ATTACK_CATEGORIES = { attack: true, absorb: true };
  const DEFENSE_TYPES = { defense: true, reflect: true, dodge: true, gaofang: true, wave: true, xiwang: true };
  const SAVE_TYPES = { zan: true, zan10: true, zanInf: true };

  function targetIds(action) {
    if (!action) return [];
    if (action.targets && action.targets.length) return action.targets.slice();
    return action.target ? [action.target] : [];
  }

  function logPrior(type) {
    return Math.log(PRIOR[type] || 1 / KEYS.length);
  }

  /* 某个动作在“对手是 type”下的对数似然增量 */
  function logLikelihood(type, action, ctx) {
    if (!action) return 0;
    const ids = targetIds(action);
    const hitsLeader = ctx.leaderId && ids.indexOf(ctx.leaderId) >= 0;
    const hitsSecond = ctx.secondId && ids.indexOf(ctx.secondId) >= 0;
    const hitsAvenger = ctx.avengerId && ids.indexOf(ctx.avengerId) >= 0;

    let s = 0;
    const isAttack = ATTACK_CATEGORIES[action.type] ||
      action.category === "attack" ||
      ["dian", "dao", "qiang", "fireball", "haixiao", "chui", "sheshen", "nuke"].indexOf(action.type) >= 0;

    if (isAttack) {
      s += 0.15;
      if (type === "collective") {
        s += hitsLeader ? 1.25 : -0.35;
      } else if (type === "spiteful") {
        s += hitsLeader ? 1.45 : -0.15;
      } else if (type === "opportunist") {
        s += hitsSecond ? 1.05 : (hitsLeader ? 0.25 : -0.1);
      } else if (type === "vengeful") {
        s += hitsAvenger ? 1.5 : -0.2;
      } else if (type === "selfish") {
        s += (ctx.targetHp != null && ctx.targetHp <= 6) ? 0.35 : 0;
        s += hitsLeader ? -0.1 : 0.1;
      }
    } else if (action.type === "absorb") {
      if (type === "opportunist") s += 1.0;
      if (type === "selfish") s += 0.35;
      if (type === "collective") s += 0.15;
    } else if (action.type === "selfdestruct") {
      if (type === "spiteful") s += 1.25;
      if (type === "collective") s -= 0.3;
    } else if (DEFENSE_TYPES[action.type]) {
      if (type === "selfish") s += 0.2;
      if (type === "collective") s += 0.15;
      if (type === "spiteful") s -= 0.1;
    } else if (SAVE_TYPES[action.type]) {
      if (type === "collective") s += 0.18;
      if (type === "selfish") s += 0.08;
      if (type === "spiteful") s -= 0.05;
    } else if (action.type === "noop") {
      if (type === "collective") s += 0.1;
    }
    return s;
  }

  function softmax(scores) {
    const max = Math.max.apply(null, scores);
    const exps = scores.map(function (v) { return Math.exp((v - max) / TEMPERATURE); });
    const total = exps.reduce(function (a, b) { return a + b; }, 0) || 1;
    return exps.map(function (v) { return v / total; });
  }

  /*
   * 对 observerId 而言，每个存活对手的人格后验。
   * 返回 { [playerId]: { selfish, collective, ... } }
   */
  function beliefs(state, observerId, opts) {
    opts = opts || {};
    const windowSize = opts.window || 12;
    const history = (state.history || []).slice(-windowSize);
    const out = {};
    const leader = personality.leader(state, observerId);
    const second = personality.secondLeader(state, observerId);
    const enemies = state.players.filter(function (p) {
      return p.alive && p.id !== observerId;
    });

    enemies.forEach(function (target) {
      const avengerId = personality.lastAttacker(state, target.id);
      const logp = {};
      KEYS.forEach(function (t) { logp[t] = logPrior(t); });

      history.forEach(function (round) {
        const action = (round.actions || []).find(function (a) {
          return a.playerId === target.id;
        });
        if (!action) return;
        const firstTarget = targetIds(action)[0] || null;
        const victim = firstTarget ? Engine.getPlayer(state, firstTarget) : null;
        const ctx = {
          leaderId: leader ? leader.id : null,
          secondId: second ? second.id : null,
          avengerId: avengerId,
          targetHp: victim ? victim.hp : null
        };
        KEYS.forEach(function (t) { logp[t] += logLikelihood(t, action, ctx); });
      });

      const probs = softmax(KEYS.map(function (t) { return logp[t]; }));
      const dist = {};
      KEYS.forEach(function (t, i) { dist[t] = probs[i]; });
      out[target.id] = dist;
    });

    return out;
  }

  function posterior(state, observerId, targetId, opts) {
    const all = beliefs(state, observerId, opts);
    return all[targetId] || null;
  }

  function mostLikely(state, observerId, targetId, opts) {
    const dist = posterior(state, observerId, targetId, opts);
    if (!dist) return personality.DEFAULT;
    let best = KEYS[0];
    KEYS.forEach(function (t) {
      if (dist[t] > dist[best]) best = t;
    });
    return best;
  }

  function entropy(dist) {
    if (!dist) return 0;
    let h = 0;
    KEYS.forEach(function (t) {
      const p = dist[t] || 0;
      if (p > 0) h -= p * Math.log(p);
    });
    return h;
  }

  /*
   * 用后验把“某个对手的候选动作权重”混合起来：
   *   w = Σ_type P(type | history) · adjustWeights(type, scored)
   * 这样 AI 会根据观察到的行为预测对手的出招倾向。
   */
  function blendWeights(state, observerId, targetId, scored, opts) {
    const dist = posterior(state, observerId, targetId, opts);
    return blendWeightsWithDist(dist, scored, state, targetId);
  }

  /* 已算好后验时直接混合，避免重复扫描历史 */
  function blendWeightsWithDist(dist, scored, state, targetId) {
    if (!dist || !scored.length) return scored;

    const byType = {};
    KEYS.forEach(function (type) {
      const adjusted = personality.adjustWeights(type, scored, state, targetId);
      byType[type] = {};
      adjusted.forEach(function (item, i) {
        byType[type][i] = Math.max(0.01, item.w);
      });
    });

    return scored.map(function (item, i) {
      let w = 0;
      KEYS.forEach(function (type) {
        w += (dist[type] || 0) * byType[type][i];
      });
      return { opt: item.opt, w: Math.max(0.01, w) };
    });
  }

  return {
    KEYS: KEYS,
    PRIOR: PRIOR,
    beliefs: beliefs,
    posterior: posterior,
    mostLikely: mostLikely,
    entropy: entropy,
    blendWeights: blendWeights,
    blendWeightsWithDist: blendWeightsWithDist,
    logLikelihood: logLikelihood
  };
});
