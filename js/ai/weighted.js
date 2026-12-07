/*
 * 波波攒 · 纯权重随机策略（自博弈用）
 *
 * 目标：不取 top-k、不取最大、不做反协调；
 *      对所有合法技能按权重采样，给自博弈提供多样化数据。
 *
 * 权重来源：
 *   - 2 人：heuristic.scoreOptions
 *   - ≥3 人：multiplayer.scoreOptions
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../engine.js"), require("./heuristic.js"), require("./multiplayer.js"));
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.weighted = factory(root.BoBoZan, root.BoBoZanAI.heuristic, root.BoBoZanAI.multiplayer);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Engine, heuristic, multiplayer) {
  "use strict";

  function aliveOthers(state, aiId) {
    return state.players.filter(function (p) {
      return p.alive && p.id !== aiId;
    });
  }

  function scoredOptions(state, aiId) {
    const n = aliveOthers(state, aiId).length;
    const scored = n <= 1
      ? heuristic.scoreOptions(state, aiId)
      : multiplayer.scoreOptions(state, aiId);
    return scored.filter(function (item) { return item.w > 0; });
  }

  function targetWeight(target) {
    return 1 + Math.max(0, 6 - target.hp) * 0.6 + target.zan * 0.2 +
      (target.infinity ? 1 : 0);
  }

  function pickTargetWeighted(state, aiId, rng) {
    const enemies = aliveOthers(state, aiId);
    if (!enemies.length) return null;
    let total = 0;
    enemies.forEach(function (e) { total += targetWeight(e); });
    let roll = rng() * total;
    for (let i = 0; i < enemies.length; i++) {
      roll -= targetWeight(enemies[i]);
      if (roll <= 0) return enemies[i];
    }
    return enemies[enemies.length - 1];
  }

  function pickTwoTargets(state, aiId, rng) {
    const enemies = aliveOthers(state, aiId).slice();
    const out = [];
    while (out.length < 2 && enemies.length) {
      let total = 0;
      enemies.forEach(function (e) { total += targetWeight(e); });
      let roll = rng() * total;
      let idx = enemies.length - 1;
      for (let i = 0; i < enemies.length; i++) {
        roll -= targetWeight(enemies[i]);
        if (roll <= 0) { idx = i; break; }
      }
      out.push(enemies[idx].id);
      enemies.splice(idx, 1);
    }
    return out;
  }

  function toAction(opt, state, aiId, rng) {
    const action = { type: opt.type };
    if (opt.needsTwoTargets) {
      action.targets = pickTwoTargets(state, aiId, rng);
    } else if (opt.needsTarget) {
      const target = pickTargetWeighted(state, aiId, rng);
      action.target = target ? target.id : null;
    }
    return action;
  }

  function sample(scored, rng) {
    let total = 0;
    scored.forEach(function (item) { total += item.w; });
    if (total <= 0) return null;
    let roll = rng() * total;
    for (let i = 0; i < scored.length; i++) {
      roll -= scored[i].w;
      if (roll <= 0) return scored[i];
    }
    return scored[scored.length - 1];
  }

  function choose(state, aiId, rng) {
    rng = rng || Math.random;
    const scored = scoredOptions(state, aiId);
    if (!scored.length) return { type: "noop" };
    const item = sample(scored, rng);
    return toAction(item.opt, state, aiId, rng);
  }

  function best(state, aiId) {
    const scored = scoredOptions(state, aiId);
    if (!scored.length) return { type: "noop" };
    let pick = scored[0];
    scored.forEach(function (item) { if (item.w > pick.w) pick = item; });
    return toAction(pick.opt, state, aiId, function () { return 0.5; });
  }

  return {
    name: "weighted",
    scoredOptions: scoredOptions,
    choose: choose,
    best: best
  };
});
