/*
 * 波波攒 · 多人 MCTS（蒙特卡洛树搜索）
 *
 * 设计：
 *  - 根节点只展开“我”的候选动作（含不同目标）；
 *  - 每个迭代：选一个根动作 → 用“启发式加权随机”模拟本回合所有玩家 →
 *    再按同样策略 rollout 若干回合 → 用胜负/局面价值回传；
 *  - UCB1 在选择根动作时平衡“胜率”和“探索”。
 *
 * 这不是完整的联合动作博弈树，而是“根动作 MCTS + 随机对手模型”，
 * 在浏览器/Node 现有算力下能处理 8 人局。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../engine.js"), require("./heuristic.js"), require("./multiplayer.js"), require("./personality.js"), require("./beliefs.js"));
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.mcts = factory(root.BoBoZan, root.BoBoZanAI.heuristic, root.BoBoZanAI.multiplayer, root.BoBoZanAI.personality, root.BoBoZanAI.beliefs);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Engine, heuristic, multiplayer, personality, beliefs) {
  "use strict";

  function alivePlayers(state) {
    return state.players.filter(function (p) { return p.alive; });
  }

  function othersOf(state, aiId) {
    return state.players.filter(function (p) { return p.alive && p.id !== aiId; });
  }

  function moveFromOption(state, playerId, opt, rng) {
    const action = { type: opt.type };
    if (opt.needsTwoTargets) {
      const enemies = othersOf(state, playerId).sort(function (a, b) { return a.hp - b.hp; });
      action.targets = enemies.slice(0, 2).map(function (p) { return p.id; });
    } else if (opt.needsTarget) {
      const type = personality.get(state, playerId);
      const target = personality.pickTarget(type, state, playerId);
      action.target = target ? target.id : null;
    }
    return action;
  }

  /* 按多人启发式权重随机出一个动作，作为 rollout 策略。
   * 对“对手”用贝叶斯人格后验混合权重；自己的动作保持真实人格。 */
  function sampleMove(state, playerId, rng, beliefMap, observerId) {
    const type = personality.get(state, playerId);
    let scored = personality.adjustWeights(type, multiplayer.scoreOptions(state, playerId), state, playerId);
    if (beliefs && beliefMap && playerId !== observerId && beliefMap[playerId]) {
      scored = beliefs.blendWeightsWithDist(beliefMap[playerId], scored, state, playerId);
    }
    if (!scored.length) return { type: "noop" };
    let total = 0;
    scored.forEach(function (item) { total += item.w; });
    let roll = rng() * total;
    let chosen = scored[scored.length - 1];
    for (let i = 0; i < scored.length; i++) {
      roll -= scored[i].w;
      if (roll <= 0) { chosen = scored[i]; break; }
    }
    return moveFromOption(state, playerId, chosen.opt, rng);
  }

  /* 根动作：每种操作 × 不同目标，最多 18 个 */
  function rootCandidates(state, aiId) {
    const legal = Engine.getLegalActions(state, aiId);
    const weights = new Map();
    multiplayer.scoreOptions(state, aiId).forEach(function (s) {
      weights.set(s.opt.type + (s.opt.dual ? ":dual" : ""), s.w);
    });
    legal.sort(function (a, b) {
      const wa = weights.get(a.type + (a.dual ? ":dual" : "")) || 0;
      const wb = weights.get(b.type + (b.dual ? ":dual" : "")) || 0;
      return wb - wa;
    });

    const enemies = othersOf(state, aiId);
    const out = [];
    const seen = new Set();

    function push(type, target, targets, dual) {
      const action = { type: type };
      if (target) action.target = target;
      if (targets && targets.length) action.targets = targets.slice();
      const key = type + "|" + (target || "") + "|" + (targets ? targets.join(",") : "") + "|" + (dual ? "d" : "");
      if (seen.has(key)) return;
      seen.add(key);
      out.push(action);
    }

    legal.forEach(function (opt) {
      if (opt.needsTwoTargets) {
        const combos = [];
        for (let i = 0; i < enemies.length; i++) {
          for (let j = i + 1; j < enemies.length; j++) {
            combos.push([enemies[i], enemies[j]]);
          }
        }
        combos.sort(function (a, b) { return (a[0].hp + a[1].hp) - (b[0].hp + b[1].hp); });
        combos.slice(0, 4).forEach(function (pair) {
          push(opt.type, null, pair.map(function (p) { return p.id; }), true);
        });
      } else if (opt.needsTarget) {
        if (state.players.filter(function (p) { return p.alive; }).length <= 4) {
          enemies.forEach(function (e) { push(opt.type, e.id, null, false); });
        } else {
          const target = multiplayer.pickTarget(state, aiId);
          push(opt.type, target ? target.id : null, null, false);
        }
      } else {
        push(opt.type, null, null, false);
      }
    });

    return out;
  }

  function applyRound(state, aiId, myAction, rng, beliefMap) {
    const sim = Engine.cloneState(state);
    const actions = sim.players.map(function (p) {
      if (!p.alive) return { type: "noop" };
      if (p.id === aiId) return myAction;
      return sampleMove(sim, p.id, rng, beliefMap, aiId);
    });
    try {
      Engine.resolveRound(sim, actions);
      if (sim.phase !== "gameover") Engine.beginRound(sim);
      return sim;
    } catch (error) {
      return null;
    }
  }

  function evaluation(state, aiId) {
    return personality.evaluate(state, aiId);
  }

  function iterationsFor(state) {
    const n = alivePlayers(state).length;
    return n <= 4 ? 60 : 40;
  }

  function depthFor(state) {
    const n = alivePlayers(state).length;
    return n <= 4 ? 4 : 3;
  }

  function runSearch(state, aiId, rng) {
    const actions = rootCandidates(state, aiId);
    if (!actions.length) return null;
    if (actions.length === 1) return { action: actions[0], stats: [{ visits: 1, value: 1 }] };

    const stats = actions.map(function () { return { visits: 0, value: 0 }; });
    const iterations = iterationsFor(state);
    const depth = depthFor(state);
    const beliefMap = beliefs ? beliefs.beliefs(state, aiId) : null;
    let totalVisits = 0;

    for (let iter = 0; iter < iterations; iter++) {
      // 选根动作：未访问优先，其余 UCB1
      let pick = -1;
      for (let i = 0; i < actions.length; i++) {
        if (stats[i].visits === 0) { pick = i; break; }
      }
      if (pick < 0) {
        let bestUcb = -Infinity;
        for (let i = 0; i < actions.length; i++) {
          const mean = stats[i].value / stats[i].visits;
          const ucb = mean + 1.3 * Math.sqrt(Math.log(totalVisits + 1) / stats[i].visits);
          if (ucb > bestUcb) { bestUcb = ucb; pick = i; }
        }
      }

      let sim = applyRound(state, aiId, actions[pick], rng, beliefMap);
      if (sim) {
        for (let d = 1; d < depth; d++) {
          if (sim.phase === "gameover") break;
          const nextActions = sim.players.map(function (p) {
            if (!p.alive) return { type: "noop" };
            return sampleMove(sim, p.id, rng, beliefMap, aiId);
          });
          try {
            Engine.resolveRound(sim, nextActions);
            if (sim.phase !== "gameover") Engine.beginRound(sim);
          } catch (error) {
            break;
          }
        }
      }

      const value = sim ? evaluation(sim, aiId) : 0;
      stats[pick].visits++;
      stats[pick].value += value;
      totalVisits++;
    }

    return { action: actions, stats: stats };
  }

  function best(state, aiId) {
    const result = runSearch(state, aiId, Math.random);
    if (!result) return { type: "noop" };
    if (!Array.isArray(result.action)) return result.action;

    let bestIndex = 0;
    let bestRate = -1;
    for (let i = 0; i < result.action.length; i++) {
      const s = result.stats[i];
      const rate = s.visits ? s.value / s.visits : 0;
      if (rate > bestRate || (rate === bestRate && s.visits > result.stats[bestIndex].visits)) {
        bestRate = rate;
        bestIndex = i;
      }
    }
    return result.action[bestIndex];
  }

  function choose(state, aiId, rng) {
    rng = rng || Math.random;
    const result = runSearch(state, aiId, rng);
    if (!result) return { type: "noop" };
    if (!Array.isArray(result.action)) return result.action;

    const ranked = result.action.map(function (action, i) {
      const s = result.stats[i];
      return { action: action, rate: s.visits ? s.value / s.visits : 0, visits: s.visits };
    }).sort(function (a, b) {
      return (b.rate - a.rate) || (b.visits - a.visits);
    });

    // 和最优接近时随机一下，避免完全可预测
    const top = ranked[0];
    const near = ranked.filter(function (r) { return top.rate - r.rate < 0.08; });
    const pool = near.length ? near : [top];
    return pool[Math.floor(rng() * pool.length)].action;
  }

  return {
    name: "mcts",
    choose: choose,
    best: best,
    rootCandidates: rootCandidates,
    sampleMove: sampleMove,
    evaluation: evaluation
  };
});
