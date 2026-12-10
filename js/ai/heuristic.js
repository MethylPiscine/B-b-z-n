/*
 * 波波攒 · AI 策略 A：启发式（权重打分）
 *
 * 只读取公开状态，不偷看玩家本回合选择。
 * 策略要点（按权重从高到低）：
 *  1. 能一击击杀对手时，果断进攻；
 *  2. 处于破绽时，默认“无行动”等待过去，只有残局对拼才自爆；
 *  3. 攒不足时优先攒，攒多后考虑大伤害；
 *  4. 防御只在对手真的有攒、可能出枪/火球时才有价值；
 *  5. 十攒/无限攒只在自己能扛过破绽轮时才用；
 *  6. 自爆只作为残局手段。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../engine.js"));
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.heuristic = factory(root.BoBoZan);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Engine) {
  "use strict";

  /* 给每个合法操作算一个“利己分”，越大越值得选 */
  function scoreOptions(state, aiId) {
    const me = Engine.getPlayer(state, aiId);
    const options = Engine.getLegalActions(state, aiId);
    if (!options.length) return [];

    const opponents = state.players.filter(function (p) {
      return p.alive && p.id !== aiId;
    });
    const opp = opponents[0] || null;
    if (!opp) return options.map(function (opt) { return { opt: opt, w: 1 }; });

    const inFlaw = me.flaw > 0;
    const lowHp = me.hp <= 2;
    const meZan = me.zan;
    const oppZan = opp.zan;
    const canKill = {
      dian: opp.hp <= 1,
      dao: opp.hp <= 2,
      qiang: opp.hp <= 6,
      fireball: opp.hp <= 12,
      // 双人局中高级攻击恒为单体形式
      haixiao: opp.hp <= 12,
      chui: opp.hp <= 21,
      sheshen: opp.hp <= 24,
      nuke: opp.hp <= 36,
      punch: opp.hp <= 18,
      taunt: opp.hp <= 6
    };

    return options.map(function (opt) {
      let w = 2;
      const type = opt.type;

      // ---- 破绽轮：只有自爆 / 无行动 ----
      if (inFlaw) {
        if (type === "noop") {
          w = 24;
          if (meZan >= 5) w += 8; // 资源大优时更该等
        } else if (type === "selfdestruct") {
          if (opp.hp <= 3) w = 8;      // 至少拖成平局
          else if (me.hp <= 2) w = 2;  // 快死了，临死打 3 点
          else w = 0.05;               // 其余一律不爆
        }
        return { opt: opt, w: w };
      }

      // 攻击权重审计：伤害为主、击杀加成、费用惩罚
      function atk(dmg, cost, kill, extra) {
        return Math.max(1, 8 + dmg * 1.2 + (kill ? 40 : 0) - cost * 1.5 + (extra || 0));
      }
      switch (type) {
        case "dian":
          w = atk(1, opt.cost, canKill.dian);
          break;
        case "dao":
          w = atk(2, opt.cost, canKill.dao);
          break;
        case "qiang":
          w = atk(6, opt.cost, canKill.qiang);
          break;
        case "fireball":
          w = atk(12, opt.cost, canKill.fireball);
          break;
        case "haixiao":
          w = atk(12, opt.cost, canKill.haixiao);
          break;
        case "chui":
          w = atk(21, opt.cost, canKill.chui);
          break;
        case "sheshen":
          w = atk(24, opt.cost, canKill.sheshen, opp.infinity ? 8 : 0);
          break;
        case "nuke":
          w = atk(36, opt.cost, canKill.nuke);
          break;
        case "punch":
          w = atk(18, opt.cost, canKill.punch, 5);
          break;
        case "taunt":
          w = atk(6, opt.cost, canKill.taunt, oppZan > 0 ? 2 : 0);
          break;

        case "zan":
          w = meZan <= 1 ? 30 : (meZan <= 3 ? 16 : 6);
          if (oppZan >= 3) w += 6; // 攒类可以挡海啸
          break;
        case "zan10":
          w = (meZan <= 2 && oppZan <= 1 && me.hp > 3) ? 12 : 1;
          break;
        case "zanInf":
          w = (meZan <= 3 && oppZan === 0 && me.hp > 3) ? 5 : 0.6;
          break;
        case "buyFist":
          w = meZan >= 1 && me.hp > 2 ? 15 : 1.5;
          break;
        case "chargeFist":
          w = 19;
          break;

        case "defense":
          w = oppZan >= 2 ? 18 : (oppZan === 1 ? 9 : 1.5);
          // 防御挡不住海啸/重锤/摄神/核弹；对手攒多时价值下降
          if (oppZan >= 3) w *= 0.45;
          // 自己 0 攒时更需要建立资源，而不是反复空防
          if (meZan === 0 && oppZan >= 1) w *= 0.7;
          if (lowHp) w += 4;
          break;
        case "reflect":
          w = oppZan >= 2 ? 12 : (oppZan === 1 ? 7 : 1);
          if (lowHp) w += 3;
          break;
        case "dodge":
          w = oppZan >= 6 ? 24 : oppZan >= 4 ? 20 : oppZan >= 2 ? 15 : (oppZan === 1 ? 6 : 1);
          if (lowHp) w += 5;
          break;
        case "gaofang":
          w = oppZan >= 4 ? 10 : 1;
          break;
        case "xiwang":
          w = oppZan >= 5 ? 10 : 1;
          break;
        case "wave":
          w = oppZan === 1 ? 9 : 1.5;
          break;

        case "absorb":
          w = oppZan === 0 ? 3.5 : 1.5;
          break;

        case "selfdestruct":
          w = (lowHp && opp.hp <= 3) ? 8 : 0.2;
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

  /* 根据所选操作补上目标 */
  function buildAction(chosen, state, aiId, rng) {
    rng = rng || Math.random;
    const opponents = state.players.filter(function (p) {
      return p.alive && p.id !== aiId;
    });
    const action = { type: chosen.opt.type };
    if (chosen.opt.needsTwoTargets) {
      const shuffled = opponents.slice().sort(function () { return rng() - 0.5; });
      action.targets = shuffled.slice(0, 2).map(function (p) { return p.id; });
    } else if (chosen.opt.needsTarget) {
      action.target = opponents.length ? opponents[0].id : null;
    }
    return action;
  }

  /* 随机加权选择 */
  function choose(state, aiId, rng) {
    rng = rng || Math.random;
    const scored = scoreOptions(state, aiId);
    if (!scored.length) return { type: "noop" };

    let total = 0;
    scored.forEach(function (item) { total += item.w; });
    let roll = rng() * total;
    let chosen = scored[scored.length - 1];
    for (let i = 0; i < scored.length; i++) {
      roll -= scored[i].w;
      if (roll <= 0) { chosen = scored[i]; break; }
    }
    return buildAction(chosen, state, aiId, rng);
  }

  /* 最优解（调试/测试用） */
  function best(state, aiId) {
    const scored = scoreOptions(state, aiId);
    if (!scored.length) return { type: "noop" };

    let bestItem = scored[0];
    for (let i = 1; i < scored.length; i++) {
      if (scored[i].w > bestItem.w) bestItem = scored[i];
    }
    return buildAction(bestItem, state, aiId, function () { return 0.5; });
  }

  return {
    name: "heuristic",
    choose: choose,
    best: best,
    scoreOptions: scoreOptions
  };
});
