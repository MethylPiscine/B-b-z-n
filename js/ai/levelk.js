/*
 * 波波攒 · Level-k 嵌套推理
 *
 * L0：按启发式权重随机出招（不看对手）。
 * L1：假设所有对手都是 L0，选择期望收益最高的回应。
 * L2：假设所有对手都是 L1，再选择最优回应。
 *
 * 只做“本回合 + 一层结算”的嵌套推理，避免组合爆炸；
 * 人数 > 4 时自动退回 L1。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../engine.js"),
      require("./multiplayer.js"),
      require("./personality.js")
    );
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.levelk = factory(
      root.BoBoZan, root.BoBoZanAI.multiplayer,
      root.BoBoZanAI.personality
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Engine, multiplayer, personality) {
  "use strict";

  const TOP = 5;
  const MAX_PLANS = 24;

  function aliveOthers(state, playerId) {
    return state.players.filter(function (p) {
      return p.alive && p.id !== playerId;
    });
  }

  function fastClone(state) {
    return {
      version: state.version,
      mode: state.mode,
      ruleset: state.ruleset,
      round: state.round,
      phase: state.phase,
      players: state.players.map(function (p) { return Object.assign({}, p); }),
      history: (state.history || []).slice(-8),
      lastRound: state.lastRound,
      winner: state.winner,
      ranking: (state.ranking || []).slice(),
      maxZan: state.maxZan,
      maxRounds: state.maxRounds
    };
  }

  function toActionFor(opt, actorId, state) {
    const target = multiplayer.pickTarget(state, actorId);
    const action = { type: opt.type };
    if (opt.needsTwoTargets) {
      const enemies = aliveOthers(state, actorId).slice().sort(function (a, b) {
        return a.hp - b.hp;
      });
      action.targets = enemies.slice(0, 2).map(function (p) { return p.id; });
    } else if (opt.needsTarget) {
      action.target = target ? target.id : null;
    }
    return action;
  }

  /* L0：启发式权重归一化 */
  function l0Distribution(state, playerId, topK) {
    const scored = multiplayer.scoreOptions(state, playerId).slice();
    scored.sort(function (a, b) { return b.w - a.w; });
    const picked = scored.slice(0, topK || TOP);
    const total = picked.reduce(function (s, item) { return s + item.w; }, 0) || 1;
    return picked.map(function (item) {
      return { opt: item.opt, prob: Math.max(0.001, item.w / total) };
    });
  }

  /* 枚举对手的 L0 联合动作（带概率），数量超限时只取每人的最高项 */
  function opponentPlans(state, aiId, perTop) {
    const opps = aliveOthers(state, aiId);
    if (!opps.length) return [];

    let dists = opps.map(function (opp) {
      return l0Distribution(state, opp.id, perTop || 2);
    });

    let count = dists.reduce(function (n, d) { return n * Math.max(1, d.length); }, 1);
    while (count > MAX_PLANS && dists.some(function (d) { return d.length > 1; })) {
      dists = dists.map(function (d) { return d.slice(0, 1); });
      count = dists.reduce(function (n, d) { return n * Math.max(1, d.length); }, 1);
    }

    const plans = [];
    function walk(index, prob, picks) {
      if (index === dists.length) {
        plans.push({ prob: prob, picks: picks.slice(), opps: opps });
        return;
      }
      dists[index].forEach(function (item) {
        picks.push(item);
        walk(index + 1, prob * item.prob, picks);
        picks.pop();
      });
    }
    walk(0, 1, []);
    return plans;
  }

  function simulate(state, aiId, myOpt, plan) {
    const actions = state.players.map(function (p) {
      if (!p.alive) return { type: "noop" };
      if (p.id === aiId) return toActionFor(myOpt, aiId, state);
      const idx = plan.opps.findIndex(function (o) { return o.id === p.id; });
      if (idx >= 0) return toActionFor(plan.picks[idx].opt, p.id, state);
      return { type: "noop" };
    });

    const sim = fastClone(state);
    try {
      Engine.resolveRound(sim, actions);
      if (sim.phase !== "gameover") Engine.beginRound(sim);
      return sim;
    } catch (error) {
      return null;
    }
  }

  function valueOf(state, aiId, myOpt, plan) {
    const sim = simulate(state, aiId, myOpt, plan);
    return sim ? personality.evaluate(sim, aiId) : 0;
  }

  /* 对一个固定的对手联合动作求每个候选的收益 */
  function scoresVsFixed(state, aiId, fixedPlan, topK) {
    const scored = multiplayer.scoreOptions(state, aiId).slice();
    scored.sort(function (a, b) { return b.w - a.w; });
    return scored.slice(0, topK || TOP).map(function (item) {
      return { opt: item.opt, value: valueOf(state, aiId, item.opt, fixedPlan) };
    });
  }

  /* L1：对 L0 对手分布求期望 */
  function level1Scores(state, aiId, opts) {
    opts = opts || {};
    const plans = opponentPlans(state, aiId, opts.perTop || 2);
    if (!plans.length) return [];
    const scored = multiplayer.scoreOptions(state, aiId).slice();
    scored.sort(function (a, b) { return b.w - a.w; });
    return scored.slice(0, opts.top || TOP).map(function (item) {
      let value = 0;
      plans.forEach(function (plan) {
        value += plan.prob * valueOf(state, aiId, item.opt, plan);
      });
      return { opt: item.opt, value: value };
    });
  }

  /*
   * L2：先算每个对手的 L1 最优动作（假设其余人仍是 L0），
   * 再把它当成确定的联合动作，求我的最优回应。
   */
  function level2Scores(state, aiId, opts) {
    opts = opts || {};
    const opps = aliveOthers(state, aiId);
    if (opps.length > 4) return level1Scores(state, aiId, opts);

    const picks = opps.map(function (opp) {
      // 对 opp 而言，其余人（包括我）都是 L0
      const others = state.players.filter(function (p) {
        return p.alive && p.id !== opp.id;
      });
      const dists = others.map(function (other) {
        return l0Distribution(state, other.id, 1); // 每人最高项，控制规模
      });
      const plans = [];
      function walk(index, prob, chosen) {
        if (index === dists.length) {
          plans.push({ prob: prob, picks: chosen.slice(), opps: others });
          return;
        }
        dists[index].forEach(function (item) {
          chosen.push(item);
          walk(index + 1, prob * item.prob, chosen);
          chosen.pop();
        });
      }
      walk(0, 1, []);

      const scored = multiplayer.scoreOptions(state, opp.id).slice();
      scored.sort(function (a, b) { return b.w - a.w; });
      let bestOpt = scored[0] ? scored[0].opt : { type: "noop" };
      let bestValue = -Infinity;
      scored.slice(0, opts.top || TOP).forEach(function (item) {
        let value = 0;
        plans.forEach(function (plan) {
          const sim = simulateFor(state, opp.id, item.opt, plan);
          value += plan.prob * (sim ? personality.evaluate(sim, opp.id) : 0);
        });
        if (value > bestValue) { bestValue = value; bestOpt = item.opt; }
      });
      return { opt: bestOpt };
    });

    return scoresVsFixed(state, aiId, {
      prob: 1,
      picks: picks,
      opps: opps
    }, opts.top || TOP);
  }

  /* 通用：让 actor 用自己的动作、其他人用 plan 里的动作 */
  function simulateFor(state, actorId, actorOpt, plan) {
    const actions = state.players.map(function (p) {
      if (!p.alive) return { type: "noop" };
      if (p.id === actorId) return toActionFor(actorOpt, actorId, state);
      const idx = plan.opps.findIndex(function (o) { return o.id === p.id; });
      if (idx >= 0) return toActionFor(plan.picks[idx].opt, p.id, state);
      return { type: "noop" };
    });
    const sim = fastClone(state);
    try {
      Engine.resolveRound(sim, actions);
      if (sim.phase !== "gameover") Engine.beginRound(sim);
      return sim;
    } catch (error) {
      return null;
    }
  }

  function scoreCandidates(state, aiId, level, opts) {
    return level === 2
      ? level2Scores(state, aiId, opts)
      : level1Scores(state, aiId, opts);
  }

  function best(state, aiId, level, opts) {
    const lvl = level || (aliveOthers(state, aiId).length <= 3 ? 2 : 1);
    const scored = scoreCandidates(state, aiId, lvl, opts);
    if (!scored.length) return { type: "noop" };
    let pick = scored[0];
    for (let i = 1; i < scored.length; i++) {
      if (scored[i].value > pick.value) pick = scored[i];
    }
    return toActionFor(pick.opt, aiId, state);
  }

  function choose(state, aiId, rng, opts) {
    rng = rng || Math.random;
    const lvl = (opts && opts.level) || (aliveOthers(state, aiId).length <= 3 ? 2 : 1);
    const scored = scoreCandidates(state, aiId, lvl, opts);
    if (!scored.length) return { type: "noop" };

    scored.sort(function (a, b) { return b.value - a.value; });
    const topValue = scored[0].value;
    const pool = scored.filter(function (s) { return topValue - s.value < 0.05; });
    const pick = pool[Math.floor(rng() * pool.length)] || scored[0];
    return toActionFor(pick.opt, aiId, state);
  }

  return {
    name: "levelk",
    l0Distribution: l0Distribution,
    opponentPlans: opponentPlans,
    level1Scores: level1Scores,
    level2Scores: level2Scores,
    scoreCandidates: scoreCandidates,
    best: best,
    choose: choose
  };
});
