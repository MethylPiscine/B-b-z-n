/*
 * 波波攒 · AI 策略 B：前瞻搜索（expectimax，两层）
 *
 * 与一层的区别：会连算“本回合 + 下一回合”，因此能评估：
 *  - 十攒/无限攒的破绽代价；
 *  - 先手击杀后，对手下一回合还能不能翻；
 *  - 防御/攒资源是否值得。
 *
 * 搜索方式：
 *  1. 根节点遍历我方全部合法动作，递归层按启发式权重取前 K 个（默认 6 个）；
 *  2. 对手候选按权重归一化为概率；
 *  3. 对每个 (我方, 对手) 组合创建独立模拟分支并调用真实引擎 resolveRound；
 *  4. 若未结束，beginRound 后递归下一层；叶子节点用静态价值函数评估。
 *
 * 这是“搜索 + 启发式评估”，不是完整博弈树；适合当前浏览器端算力。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../engine.js"), require("./heuristic.js"));
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.search = factory(root.BoBoZan, root.BoBoZanAI.heuristic);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Engine, heuristic) {
  "use strict";

  const TOP = 6;      // 每层每方取前几个候选
  const DEPTH = 2;    // 向前看几回合
  const RECENT_ROUNDS = 6;
  const LAMBDA = 0.2;  // 根节点混合比例：20% 最坏情况 + 80% 期望值

  function toAction(opt, opponents) {
    const action = { type: opt.type };
    if (opt.needsTwoTargets) {
      action.targets = opponents.slice(0, 2).map(function (p) { return p.id; });
    } else if (opt.needsTarget) {
      action.target = opponents.length ? opponents[0].id : null;
    }
    return action;
  }

  function topOptions(state, playerId, k) {
    return heuristic.scoreOptions(state, playerId)
      .sort(function (a, b) { return b.w - a.w; })
      .slice(0, k);
  }

  /* 统计对手最近几回合的动作类型 */
  function recentTypeCounts(state, playerId, windowSize) {
    const counts = {};
    let total = 0;
    const history = state.history || [];
    history.slice(-windowSize).forEach(function (round) {
      const action = (round.actions || []).find(function (a) {
        return a.playerId === playerId;
      });
      if (!action) return;
      counts[action.type] = (counts[action.type] || 0) + 1;
      total++;
    });
    return { counts: counts, total: total };
  }

  /*
   * 对手模型：启发式先验 + 对手最近动作的经验分布。
   * 这样 AI 会“观察”玩家：如果玩家连续吸/攒而并不进攻，
   * 就不会一直按“对手随时会枪我”的假设空防。
   */
  function opponentOptions(state, oppId, k) {
    const prior = heuristic.scoreOptions(state, oppId);
    if (!prior.length) return [];

    const recent = recentTypeCounts(state, oppId, RECENT_ROUNDS);
    // 样本越少越依赖先验：1 局 0.3，2 局 0.5，3 局以上最高 0.7
    const strength = recent.total === 0
      ? 0
      : Math.min(0.7, 0.3 + (recent.total - 1) * 0.2);
    const priorTotal = prior.reduce(function (s, item) { return s + item.w; }, 0) || 1;

    return prior.map(function (item) {
      const count = recent.counts[item.opt.type] || 0;
      const empirical = recent.total ? count / recent.total : 0;
      const w = item.w * (1 - strength) + priorTotal * empirical * strength;
      return { opt: item.opt, w: Math.max(0.01, w) };
    }).sort(function (a, b) { return b.w - a.w; }).slice(0, k);
  }

  /* 静态价值函数：从 aiId 视角给局面打分（越高越有利） */
  function evaluate(state, aiId) {
    if (!state) return -1000;
    const me = Engine.getPlayer(state, aiId);
    if (!me) return -1000;

    const opponents = state.players.filter(function (p) {
      return p.alive && p.id !== aiId;
    });
    const opp = opponents[0] || null;

    if (state.phase === "gameover") {
      const ranking = state.ranking.length ? state.ranking : Engine.computeRanking(state);
      const rank = ranking.find(row => row.playerId === aiId).rank;
      const ties = ranking.filter(row => row.rank === rank).length;
      const position = rank + (ties - 1) / 2;
      return 1000 * (1 - 2 * (position - 1) / Math.max(1, ranking.length - 1));
    }

    let v = 0;
    v += me.hp - (opp ? opp.hp : 0);                    // 血量差
    v += (me.zan - (opp ? opp.zan : 0)) * 0.35;          // 资源差
    if (me.infinity) v += 6;                             // 无限攒
    if (opp && opp.infinity) v -= 6;
    // 破绽按层数计价，避免搜索为了资源忽略多回合破绽
    v -= (me.flaw + me.pendingFlaw) * 3;
    if (opp) v += (opp.flaw + opp.pendingFlaw) * 3;
    return v;
  }

  // 引擎原地更新玩家的标量字段，向 history 追加新记录。
  // 旧回合只读，排名与激活记录由引擎整批替换。正式存档仍使用完整状态。
  function simulationState(state) {
    return {
      ...state,
      players: state.players.map(p => ({ ...p })),
      history: state.history.slice(-RECENT_ROUNDS),
      lastRound: null
    };
  }

  /* 把一组动作落到克隆局上，返回下一回合（未结束）或结束局 */
  function simulate(state, aiId, oppId, myOpt, oppOpt) {
    const me = Engine.getPlayer(state, aiId);
    const opponents = state.players.filter(function (p) {
      return p.alive && p.id !== aiId;
    });
    const actions = state.players.map(function (p) {
      if (p.id === aiId) return toAction(myOpt, opponents);
      if (p.id === oppId) return toAction(oppOpt, [me]);
      return { type: "noop" };
    });

    const sim = simulationState(state);
    try {
      Engine.resolveRound(sim, actions);
      if (sim.phase !== "gameover") Engine.beginRound(sim);
      return sim;
    } catch (error) {
      return null;
    }
  }

  /* 递归期望值：返回当前局面的最优期望价值 */
  function expectimax(state, aiId, depth, k) {
    if (!state || state.phase === "gameover" || depth <= 0) {
      return evaluate(state, aiId);
    }

    const me = Engine.getPlayer(state, aiId);
    const opponents = state.players.filter(function (p) {
      return p.alive && p.id !== aiId;
    });
    const opp = opponents[0] || null;
    if (!me || !opp) return evaluate(state, aiId);

    const myOptions = topOptions(state, aiId, k);
    const oppOptions = opponentOptions(state, opp.id, k);
    const total = oppOptions.reduce(function (s, o) { return s + o.w; }, 0) || 1;

    let best = -Infinity;
    myOptions.forEach(function (myOpt) {
      let expected = 0;
      oppOptions.forEach(function (oppOpt) {
        const sim = simulate(state, aiId, opp.id, myOpt.opt, oppOpt.opt);
        const value = sim
          ? (sim.phase === "gameover" ? evaluate(sim, aiId) : expectimax(sim, aiId, depth - 1, k))
          : 0;
        expected += value * (oppOpt.w / total);
      });
      if (expected > best) best = expected;
    });
    // 每向前一层折现，优先“现在赢”而不是“下一回合再赢”
    return best === -Infinity ? evaluate(state, aiId) : best * 0.8;
  }

  /* 根节点：返回每个候选动作的期望价值 */
  function scoreCandidates(state, aiId, depth, k) {
    depth = depth || DEPTH;
    k = k || TOP;

    const me = Engine.getPlayer(state, aiId);
    const opponents = state.players.filter(function (p) {
      return p.alive && p.id !== aiId;
    });
    const opp = opponents[0] || null;
    if (!me || !opp) return [];

    // 根候选放开全部合法技能；递归层仍用 top-k 控制规模
    const myOptions = heuristic.scoreOptions(state, aiId);
    const oppOptions = opponentOptions(state, opp.id, k);
    const total = oppOptions.reduce(function (s, o) { return s + o.w; }, 0) || 1;
    // 最坏情况用“对手所有合法操作”，而不是只看前 k 个
    const allOppOptions = heuristic.scoreOptions(state, opp.id);

    return myOptions.map(function (myOpt) {
      let expected = 0;
      oppOptions.forEach(function (oppOpt) {
        const sim = simulate(state, aiId, opp.id, myOpt.opt, oppOpt.opt);
        const value = sim
          ? (sim.phase === "gameover" ? evaluate(sim, aiId) : expectimax(sim, aiId, depth - 1, k))
          : 0;
        expected += value * (oppOpt.w / total);
      });

      // 最坏情况：假设对手专门挑最克制我这一手的操作
      let worst = Infinity;
      allOppOptions.forEach(function (oppItem) {
        const sim = simulate(state, aiId, opp.id, myOpt.opt, oppItem.opt);
        const value = sim
          ? (sim.phase === "gameover" ? evaluate(sim, aiId) : expectimax(sim, aiId, depth - 1, k))
          : 0;
        if (value < worst) worst = value;
      });
      if (!isFinite(worst)) worst = expected;

      const blended = expected >= 800 ? expected : expected * (1 - LAMBDA) + worst * LAMBDA;
      return {
        opt: myOpt.opt,
        value: blended,
        expected: expected,
        worst: worst
      };
    });
  }

  /* 确定性的最优解（调试/测试用） */
  function best(state, aiId, opts) {
    opts = opts || {};
    const scored = scoreCandidates(state, aiId, opts.depth || DEPTH, opts.top || TOP);
    if (!scored.length) return { type: "noop" };

    const opponents = state.players.filter(function (p) {
      return p.alive && p.id !== aiId;
    });
    let pick = scored[0];
    for (let i = 1; i < scored.length; i++) {
      if (scored[i].value > pick.value) pick = scored[i];
    }
    return toAction(pick.opt, opponents);
  }

  /* 对局用：在接近最优的几个候选中随机，降低可预测性 */
  function candidates(state,aiId) {
    const scored = scoreCandidates(state, aiId, DEPTH, TOP);
    if (!scored.length) return null;

    scored.sort(function (a, b) { return b.value - a.value; });
    const top = scored[0];
    const safe = scored.filter(function (s) { return s.value > -100; });
    const pool=safe.slice(0, 3);
    const weights=pool.map((_,i)=>3-i);
    return {scored,top,pool,weights,explore:top.value<900 && pool.length>1};
  }

  function distribution(state,id) {
    const plan=candidates(state,id);
    if(!plan) return [];
    const {scored,top,pool,weights,explore}=plan;
    const sum=weights.reduce((a,b)=>a+b,0);
    return scored.map(item=>({opt:item.opt,prob:(item===top?(explore ? .85:1):0)+
      (explore ? .15*(weights[pool.indexOf(item)]||0)/sum:0)}));
  }

  function choose(state, aiId, rng) {
    rng = rng || Math.random;
    const plan=candidates(state,aiId);
    if(!plan) return {type:"noop"};
    const {top,pool,weights,explore}=plan;
    let pick = top;

    // 终局必胜不探索；其余情况 15% 概率在 top3 安全动作中加权随机，
    // 避免“必定出某一手”而被对手读死。
    if (explore && rng() < 0.15) {
      const total = weights.reduce(function (a, b) { return a + b; }, 0);
      let roll = rng() * total;
      for (let i = 0; i < pool.length; i++) {
        roll -= weights[i];
        if (roll <= 0) { pick = pool[i]; break; }
      }
    }

    const opponents = state.players.filter(function (p) {
      return p.alive && p.id !== aiId;
    });
    return toAction(pick.opt, opponents);
  }

  return {
    name: "search",
    distribution, choose: choose,
    best: best,
    scoreCandidates: scoreCandidates,
    evaluate: evaluate
  };
});
