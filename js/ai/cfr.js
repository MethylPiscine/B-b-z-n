/*
 * 波波攒 · CFR（反事实遗憾最小化）近似纳什混合策略
 *
 * 完整整局 CFR 状态太大；这里把“本回合”抽成一个局部矩阵博弈：
 *   - 行：我的前 K 个候选动作；
 *   - 列：对手的联合候选（每人按贝叶斯人格后验加权取前 M 个）；
 *   - 收益：真实引擎结算一回合后的局面价值。
 *
 * 在这个矩阵上用 CFR 求零和近似纳什，得到混合策略，
 * 再按概率采样出招，避免被对手读死。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../engine.js"),
      require("./multiplayer.js"),
      require("./personality.js"),
      require("./beliefs.js")
    );
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.cfr = factory(
      root.BoBoZan, root.BoBoZanAI.multiplayer, root.BoBoZanAI.personality,
      root.BoBoZanAI.beliefs
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Engine, multiplayer, personality, beliefs) {
  "use strict";

  const MY_TOP = 5;
  const OPP_TOP = 2;
  const MAX_PLANS = 16;
  const ITERATIONS = 400;

  /* 快速克隆：只保留最近 8 回合历史（评估只需要最近攻击者），
   * 避免 JSON 深拷贝整局历史成为 4 人局 CFR 的瓶颈。 */
  function fastClone(state) {
    return {
      version: state.version,
      ruleset: state.ruleset,
      mode: state.mode,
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

  function aliveOthers(state, playerId) {
    return state.players.filter(function (p) {
      return p.alive && p.id !== playerId;
    });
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

  function candidateOptions(state, aiId, topK) {
    const scored = multiplayer.scoreOptions(state, aiId).slice();
    scored.sort(function (a, b) { return b.w - a.w; });
    // 默认放开全部合法技能；只有显式传入 topK 才裁剪
    return topK ? scored.slice(0, topK) : scored;
  }

  /* 对手联合候选：用人格后验混合权重，取每人前 M 个 */
  function opponentPlans(state, aiId, perTop, limit) {
    const opps = aliveOthers(state, aiId);
    if (!opps.length) return [];

    let dists = opps.map(function (opp) {
      let scored = multiplayer.scoreOptions(state, opp.id);
      scored = beliefs.blendWeights(state, aiId, opp.id, scored);
      scored.sort(function (a, b) { return b.w - a.w; });
      const picked = scored.slice(0, perTop || OPP_TOP);
      const total = picked.reduce(function (s, item) { return s + item.w; }, 0) || 1;
      return picked.map(function (item) {
        return { opt: item.opt, prob: Math.max(0.001, item.w / total) };
      });
    });

    let count = dists.reduce(function (n, d) { return n * Math.max(1, d.length); }, 1);
    while (count > MAX_PLANS && dists.some(function (d) { return d.length > 1; })) {
      dists = dists.map(function (d) { return d.slice(0, 1); });
      count = dists.reduce(function (n, d) { return n * Math.max(1, d.length); }, 1);
    }

    let plans = [];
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
    if (limit && plans.length > limit) {
      plans.sort(function (a, b) { return b.prob - a.prob; });
      plans = plans.slice(0, limit);
    }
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

  function buildMatrix(state, aiId, opts) {
    opts = opts || {};
    const oppCount = aliveOthers(state, aiId).length;
    const myTop = opts.myTop || 0;
    const maxPlans = opts.maxPlans || (oppCount >= 3 ? 4 : MAX_PLANS);
    const myOptions = candidateOptions(state, aiId, myTop);
    const plans = opponentPlans(state, aiId, opts.oppTop || OPP_TOP, maxPlans);
    if (!myOptions.length || !plans.length) {
      return { myOptions: myOptions, plans: plans, matrix: [] };
    }

    const matrix = myOptions.map(function (item) {
      return plans.map(function (plan) {
        const sim = simulate(state, aiId, item.opt, plan);
        return sim ? personality.evaluate(sim, aiId) : 0;
      });
    });
    return { myOptions: myOptions, plans: plans, matrix: matrix };
  }

  function regretMatching(regrets) {
    let sum = 0;
    const positive = regrets.map(function (r) {
      const v = Math.max(0, r);
      sum += v;
      return v;
    });
    if (sum <= 1e-12) {
      return regrets.map(function () { return 1 / regrets.length; });
    }
    return positive.map(function (v) { return v / sum; });
  }

  /*
   * 零和矩阵 CFR：行最大化、列最小化。
   * 返回行玩家的平均策略。
   */
  function solveMatrix(matrix, iterations) {
    const rows = matrix.length;
    if (!rows) return [];
    const cols = matrix[0].length;
    if (!cols) return matrix.map(function () { return 1; });

    const T = iterations || ITERATIONS;
    const rowRegret = new Array(rows).fill(0);
    const colRegret = new Array(cols).fill(0);
    const rowSum = new Array(rows).fill(0);

    for (let t = 0; t < T; t++) {
      const rowStrat = regretMatching(rowRegret);
      const colStrat = regretMatching(colRegret);

      const rowPayoffs = new Array(rows).fill(0);
      for (let i = 0; i < rows; i++) {
        let v = 0;
        for (let j = 0; j < cols; j++) v += colStrat[j] * matrix[i][j];
        rowPayoffs[i] = v;
      }
      let rowValue = 0;
      for (let i = 0; i < rows; i++) rowValue += rowStrat[i] * rowPayoffs[i];

      const colPayoffs = new Array(cols).fill(0);
      for (let j = 0; j < cols; j++) {
        let v = 0;
        for (let i = 0; i < rows; i++) v += rowStrat[i] * matrix[i][j];
        colPayoffs[j] = v;
      }
      let colValue = 0;
      for (let j = 0; j < cols; j++) colValue += colStrat[j] * colPayoffs[j];

      for (let i = 0; i < rows; i++) {
        rowRegret[i] += rowPayoffs[i] - rowValue;
        rowSum[i] += rowStrat[i];
      }
      for (let j = 0; j < cols; j++) {
        colRegret[j] += colValue - colPayoffs[j];
      }
    }

    const total = rowSum.reduce(function (a, b) { return a + b; }, 0) || 1;
    return rowSum.map(function (v) { return v / total; });
  }

  function strategy(state, aiId, opts) {
    opts = opts || {};
    const built = buildMatrix(state, aiId, opts);
    if (!built.myOptions.length) return { actions: [], probs: [], matrix: [] };

    const probs = built.matrix.length
      ? solveMatrix(built.matrix, opts.iterations || ITERATIONS)
      : built.myOptions.map(function () { return 1 / built.myOptions.length; });

    return {
      actions: built.myOptions,
      probs: probs,
      matrix: built.matrix,
      plans: built.plans
    };
  }

  function sample(probs, rng) {
    let roll = rng();
    for (let i = 0; i < probs.length; i++) {
      roll -= probs[i];
      if (roll <= 0) return i;
    }
    return probs.length - 1;
  }

  function choose(state, aiId, rng, opts) {
    rng = rng || Math.random;
    const result = strategy(state, aiId, opts);
    if (!result.actions.length) return { type: "noop" };
    const idx = sample(result.probs, rng);
    return toActionFor(result.actions[idx].opt, aiId, state);
  }

  function best(state, aiId, opts) {
    const result = strategy(state, aiId, opts);
    if (!result.actions.length) return { type: "noop" };
    let bestIdx = 0;
    for (let i = 1; i < result.probs.length; i++) {
      if (result.probs[i] > result.probs[bestIdx]) bestIdx = i;
    }
    return toActionFor(result.actions[bestIdx].opt, aiId, state);
  }

  return {
    name: "cfr",
    solveMatrix: solveMatrix,
    buildMatrix: buildMatrix,
    strategy: strategy,
    choose: choose,
    best: best,
    regretMatching: regretMatching
  };
});
