/*
 * 波波攒 · 多人（≥3 人）AI 策略
 *
 * 与双人 AI 的区别：
 *  - 每个电脑要考虑所有存活玩家，而不是唯一的对手；
 *  - 攻击对象挑“我能打死的最小残血”，否则挑“攒最多/威胁最大”的；
 *  - 防御对象按“全场攒最多的人”评估；
 *  - 搜索只做一层（本回合），对手动作按启发式权重枚举（人越多候选越小），
 *    避免组合爆炸。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../engine.js"), require("./heuristic.js"), require("./personality.js"));
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.multiplayer = factory(root.BoBoZan, root.BoBoZanAI.heuristic, root.BoBoZanAI.personality);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Engine, heuristic, personality) {
  "use strict";

  const TOP = 4;     // 自己的候选数
  const OPP_TOP = 2; // 每个对手的候选数（多人时缩小以控制规模）

  function others(state, aiId) {
    return state.players.filter(function (p) {
      return p.alive && p.id !== aiId;
    });
  }

  /* 本回合我对单个敌人能打出的最大伤害（按群体/单体形式折算） */
  function maxDamage(state, aiId) {
    const enemies = others(state, aiId);
    const enemyCount = enemies.length;
    let best = 0;
    Engine.getLegalActions(state, aiId).forEach(function (opt) {
      const def = Engine.ACTIONS[opt.type];
      if (!def || def.category !== "attack") return;
      if (opt.type === "dian") best = Math.max(best, 1);
      else if (opt.type === "dao") best = Math.max(best, 2);
      else if (opt.type === "qiang") best = Math.max(best, 6);
      else if (opt.type === "fireball") best = Math.max(best, 12);
      else if (opt.type === "haixiao") best = Math.max(best, enemyCount >= 2 ? 6 : 12);
      else if (opt.type === "chui") best = Math.max(best, enemyCount >= 2 ? 15 : 21);
      else if (opt.type === "sheshen") best = Math.max(best, enemyCount >= 2 ? 18 : 24);
      else if (opt.type === "nuke") best = Math.max(best, enemyCount >= 2 ? 27 : 36);
      else if (opt.type === "punch") best = Math.max(best, 18);
      else if (opt.type === "taunt") best = Math.max(best, 6);
    });
    return best;
  }

  /* 攻击主目标：能打死的优先打最小的；否则打攒最多的；否则打血最少的。
   * 有联盟时先避开盟友；只有背叛时机到了才允许打盟友。 */
  function pickTarget(state, aiId) {
    const enemies = others(state, aiId);
    if (!enemies.length) return null;
    const dmg = maxDamage(state, aiId);
    const killable = enemies.filter(function (e) { return e.hp <= dmg; });
    let target = null;
    if (killable.length) {
      killable.sort(function (a, b) { return a.hp - b.hp; });
      target = killable[0];
    } else {
      enemies.sort(function (a, b) {
        return (b.zan - a.zan) || (a.hp - b.hp);
      });
      target = enemies[0];
    }
    return target;
  }

  /* 威胁最大的对手（攒最多），防御按它评估 */
  function biggestThreat(state, aiId) {
    const enemies = others(state, aiId);
    if (!enemies.length) return null;
    enemies.sort(function (a, b) {
      return (b.zan - a.zan) || (b.infinity - a.infinity) || (b.hp - a.hp);
    });
    return enemies[0];
  }

  function toActionFor(opt, actorId, state) {
    const target = pickTarget(state, actorId);
    const action = { type: opt.type };
    if (opt.needsTwoTargets) {
      const enemies = others(state, actorId);
      enemies.sort(function (a, b) { return a.hp - b.hp; });
      action.targets = enemies.slice(0, 2).map(function (p) { return p.id; });
    } else if (opt.needsTarget) {
      action.target = target ? target.id : null;
    }
    return action;
  }

  /* 局面价值：从 aiId 视角（自由混战） */
  function evaluate(state, aiId) {
    const me = Engine.getPlayer(state, aiId);
    if (!me) return -1000;
    const enemies = others(state, aiId);

    if (state.phase === "gameover") {
      // 名次感知：赢 1000，平局约 800，越晚死亡 / 名次越高分越高
      return personality.rankingValue(state, aiId) * 1000;
    }

    let v = 0;
    v += me.hp + me.zan * 0.3;
    if (me.infinity) v += 5;
    v -= (me.flaw + me.pendingFlaw) * 3;

    enemies.forEach(function (enemy) {
      v -= enemy.hp * 0.25;
    });
    const threat = biggestThreat(state, aiId);
    if (threat) v -= threat.zan * 0.2;

    const deadCount = state.players.length - state.players.filter(function (p) {
      return p.alive;
    }).length;
    v += deadCount * 8; // 别人死了等于你的胜利更近一步
    return v;
  }

  function scoreOptions(state, aiId) {
    const me = Engine.getPlayer(state, aiId);
    const options = Engine.getLegalActions(state, aiId);
    const enemies = others(state, aiId);
    if (!me || !enemies.length) {
      return options.map(function (opt) { return { opt: opt, w: 1 }; });
    }

    const target = pickTarget(state, aiId);
    const threat = biggestThreat(state, aiId);
    const inFlaw = me.flaw > 0;
    const lowHp = me.hp <= 2;
    const meZan = me.zan;

    function canKill(type) {
      if (!target) return false;
      if (type === "dian") return target.hp <= 1;
      if (type === "dao") return target.hp <= 2;
      if (type === "qiang") return target.hp <= 6;
      if (type === "fireball") return target.hp <= 12;
      const count = enemies.length;
      if (type === "haixiao") return target.hp <= (count >= 2 ? 6 : 12);
      if (type === "chui") return target.hp <= (count >= 2 ? 15 : 21);
      if (type === "sheshen") return target.hp <= (count >= 2 ? 18 : 24);
      if (type === "nuke") return target.hp <= (count >= 2 ? 27 : 36);
      if (type === "punch") return target.hp <= 18;
      if (type === "taunt") return target.hp <= 6;
      return false;
    }

    return options.map(function (opt) {
      let w = 2;
      const type = opt.type;

      if (inFlaw) {
        if (type === "noop") w = 24 + (meZan >= 5 ? 8 : 0);
        else if (type === "selfdestruct") {
          const canFinish = enemies.some(function (e) { return e.hp <= 3; });
          w = canFinish ? 6 : 0.05;
        }
        return { opt: opt, w: w };
      }

      // 攻击权重审计：伤害为主、击杀加成、费用惩罚；不再让海啸虚高
      function atk(dmg, cost, kill, dual) {
        return Math.max(1, 8 + dmg * 1.2 + (kill ? 40 : 0) - cost * 1.5 + (dual ? 4 : 0));
      }
      switch (type) {
        case "dian": w = atk(1, opt.cost, canKill("dian"), !!opt.dual); break;
        case "dao": w = atk(2, opt.cost, canKill("dao"), !!opt.dual); break;
        case "qiang": w = atk(6, opt.cost, canKill("qiang"), !!opt.dual); break;
        case "fireball": w = atk(12, opt.cost, canKill("fireball"), !!opt.dual); break;
        case "haixiao": w = atk(enemies.length >= 2 ? 6 : 12, opt.cost, canKill("haixiao"), !!opt.dual); break;
        case "chui": w = atk(enemies.length >= 2 ? 15 : 21, opt.cost, canKill("chui"), !!opt.dual); break;
        case "sheshen": w = atk(enemies.length >= 2 ? 18 : 24, opt.cost, canKill("sheshen"), !!opt.dual); break;
        case "nuke": w = atk(enemies.length >= 2 ? 27 : 36, opt.cost, canKill("nuke"), !!opt.dual); break;
        case "punch": w = atk(18, opt.cost, canKill("punch"), false) + 5; break;
        case "taunt": w = atk(6, opt.cost, canKill("taunt"), false) + (threat && threat.zan > 0 ? 2 : 0); break;

        case "zan":
          w = meZan <= 1 ? 30 : (meZan <= 3 ? 16 : 6);
          if (threat && threat.zan >= 3) w += 6;
          break;
        case "zan10":
          w = (meZan <= 2 && me.hp > 3) ? 10 : 1;
          break;
        case "zanInf":
          w = (meZan <= 3 && me.hp > 3) ? 4 : 0.6;
          break;
        case "buyFist":
          w = meZan >= 1 && me.hp > 2 ? 15 : 1.5;
          break;
        case "chargeFist":
          w = 19;
          break;

        case "defense":
          w = threat ? (threat.zan >= 2 ? 16 : (threat.zan === 1 ? 8 : 1.5)) : 1.5;
          if (threat && threat.zan >= 3) w *= 0.45;
          if (meZan === 0 && threat && threat.zan >= 1) w *= 0.7;
          if (lowHp) w += 4;
          break;
        case "reflect":
          w = threat ? (threat.zan >= 2 ? 11 : (threat.zan === 1 ? 6 : 1)) : 1;
          if (lowHp) w += 3;
          break;
        case "dodge":
          w = threat ? (threat.zan >= 6 ? 22 : threat.zan >= 4 ? 18 : threat.zan >= 2 ? 13 : (threat.zan === 1 ? 6 : 1)) : 1;
          if (lowHp) w += 5;
          break;
        case "gaofang":
          w = threat && threat.zan >= 4 ? 14 : 1;
          break;
        case "wave":
          w = threat && threat.zan === 1 ? 8 : 1.5;
          break;
        case "xiwang":
          w = threat && threat.zan >= 5 ? 10 : 1;
          break;

        case "absorb":
          // 吸最有可能十攒/无限攒的威胁对象
          w = threat ? (threat.zan === 0 ? 3.5 : (threat.zan >= 2 ? 6 : 2)) : 2;
          break;

        case "selfdestruct":
          w = enemies.some(function (e) { return e.hp <= 3; }) ? 6 : 0.2;
          break;
        case "noop":
          w = 0.4;
          break;
        default:
          w = 3;
      }
      return { opt: opt, w: Math.max(0.05, w) };
    });
  }

  /* 一层搜索：本回合枚举对手动作，加权求期望 */
  function scoreCandidates(state, aiId, k) {
    k = k || TOP;
    const myOptions = scoreOptions(state, aiId);
    if (!myOptions.length) return [];

    const myCands = myOptions.slice().sort(function (a, b) { return b.w - a.w; });
    const opponents = others(state, aiId);
    if (!opponents.length) return [];

    // 每个对手的前 OPP_TOP 个候选及其权重
    const oppDist = opponents.map(function (opp) {
      const scored = scoreOptions(state, opp.id)
        .sort(function (a, b) { return b.w - a.w; })
        .slice(0, OPP_TOP);
      const total = scored.reduce(function (s, o) { return s + o.w; }, 0) || 1;
      return scored.map(function (item) {
        return { opt: item.opt, prob: item.w / total };
      });
    });

    function comboValue(myOpt, picks) {
      const sim = Engine.cloneState(state);
      const actions = state.players.map(function (p) {
        if (p.id === aiId) return toActionFor(myOpt.opt, aiId, state);
        const idx = opponents.findIndex(function (o) { return o.id === p.id; });
        if (idx >= 0) return toActionFor(picks[idx].opt, p.id, state);
        return { type: "noop" };
      });
      try {
        Engine.resolveRound(sim, actions);
        if (sim.phase !== "gameover") Engine.beginRound(sim);
        return evaluate(sim, aiId);
      } catch (error) {
        return 0;
      }
    }

    // 递归枚举各对手的动作组合
    function walk(myOpt, index, prob, picks) {
      if (index === oppDist.length) {
        return prob * comboValue(myOpt, picks);
      }
      let sum = 0;
      oppDist[index].forEach(function (item) {
        picks.push(item);
        sum += walk(myOpt, index + 1, prob * item.prob, picks);
        picks.pop();
      });
      return sum;
    }

    return myCands.map(function (myOpt) {
      return { opt: myOpt.opt, value: walk(myOpt, 0, 1, []) };
    });
  }

  function best(state, aiId) {
    const scored = scoreCandidates(state, aiId, TOP);
    if (!scored.length) return { type: "noop" };
    let pick = scored[0];
    for (let i = 1; i < scored.length; i++) {
      if (scored[i].value > pick.value) pick = scored[i];
    }
    return toActionFor(pick.opt, aiId, state);
  }

  function choose(state, aiId, rng) {
    rng = rng || Math.random;
    const scored = scoreCandidates(state, aiId, TOP);
    if (!scored.length) return { type: "noop" };
    scored.sort(function (a, b) { return b.value - a.value; });

    const top = scored[0];
    let pick = top;
    if (top.value < 900 && scored.length > 1 && rng() < 0.15) {
      const pool = scored.slice(0, 3).filter(function (s) { return s.value > -100; });
      if (pool.length > 1) {
        pick = pool[Math.floor(rng() * pool.length)];
      }
    }
    return toActionFor(pick.opt, aiId, state);
  }

  return {
    name: "multiplayer",
    choose: choose,
    best: best,
    scoreCandidates: scoreCandidates,
    scoreOptions: scoreOptions,
    pickTarget: pickTarget,
    biggestThreat: biggestThreat,
    maxDamage: maxDamage,
    evaluate: evaluate
  };
});
