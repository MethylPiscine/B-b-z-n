/*
 * 波波攒 · AI 策略 C：案例库 / 监督学习（k-NN 升级版）
 *
 * 目前只保留“特征完全相等的精确查表”，k-NN 策略覆盖已移除。
 * 案例数据仍可用于评估/训练，但不再直接决定出招。
 *
 * 案例积累（离线）：
 *   tools/for_ai/collect-cases.js 自对弈 + 高预算教师标注 → cases/cases.json
 *   Node 端启动时会自动载入 cases/cases.json（有才载）。
 *
 * 用法：
 *   cases.add({ feature, action, note })               人工专家规则
 *   cases.addFromState(state, aiId, action, note)      从真实局面加案例
 *   cases.load([...]) / cases.clear()                  批量 / 清空
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../engine.js"));
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.cases = factory(root.BoBoZan);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Engine) {
  "use strict";

  const FEATURE_KEYS = [
    "myHp", "oppHp", "myZan", "oppZan",
    "myInfinity", "oppInfinity", "myFlaw", "oppFlaw"
  ];

  const MAX_OPP = 3;
  // 每维的归一化除数：自己(5) + 3 个对手(5×3) + 对手数(1) = 21 维
  const SCALE = [
    6, 12, 1, 4, 1,
    6, 12, 1, 4, 1,
    6, 12, 1, 4, 1,
    6, 12, 1, 4, 1,
    8
  ];

  const cases = [];

  const examples = [
    {
      note: "玩家吸走电脑的攒后：玩家 1 攒、电脑 0 攒。电脑应吸玩家的十攒，而不是防御。",
      feature: {
        myHp: 6, oppHp: 6, myZan: 0, oppZan: 1,
        myInfinity: 0, oppInfinity: 0, myFlaw: 0, oppFlaw: 0
      },
      action: { type: "absorb", target: "opp" }
    }
  ];
  cases.push(examples[0]);

  function firstOpponent(state, aiId) {
    return state.players.find(function (p) {
      return p.alive && p.id !== aiId;
    }) || null;
  }

  /* 旧格式特征（精确查表用） */
  function featureOf(state, aiId) {
    const me = Engine.getPlayer(state, aiId);
    const opp = firstOpponent(state, aiId);
    if (!me || !opp) return null;
    return {
      myHp: me.hp,
      oppHp: opp.hp,
      myZan: me.zan,
      oppZan: opp.zan,
      myInfinity: me.infinity ? 1 : 0,
      oppInfinity: opp.infinity ? 1 : 0,
      myFlaw: me.flaw + me.pendingFlaw,
      oppFlaw: opp.flaw + opp.pendingFlaw
    };
  }

  function keyOf(feature) {
    return FEATURE_KEYS.map(function (key) {
      const value = feature ? feature[key] : 0;
      return Number(value) || 0;
    }).join("|");
  }

  function threatScore(p) {
    return p.hp + p.zan * 0.3 + (p.infinity ? 4 : 0) - (p.flaw + p.pendingFlaw) * 2;
  }

  /* 归一化特征向量（用于 k-NN） */
  function vectorOf(state, aiId) {
    const me = Engine.getPlayer(state, aiId);
    if (!me) return null;
    const opps = state.players.filter(function (p) {
      return p.alive && p.id !== aiId;
    }).slice().sort(function (a, b) {
      return threatScore(b) - threatScore(a);
    }).slice(0, MAX_OPP);

    const vec = [];
    vec.push(me.hp, me.zan, me.infinity ? 1 : 0, me.flaw + me.pendingFlaw, me.alive ? 1 : 0);
    for (let i = 0; i < MAX_OPP; i++) {
      const o = opps[i] || null;
      vec.push(o ? o.hp : 0, o ? o.zan : 0, o ? (o.infinity ? 1 : 0) : 0,
        o ? (o.flaw + o.pendingFlaw) : 0, o ? 1 : 0);
    }
    vec.push(opps.length);
    return vec;
  }

  function resolveAction(action, state, aiId, opp) {
    if (!action || !action.type) return null;
    const legal = Engine.getLegalActions(state, aiId);
    const option = legal.find(function (opt) { return opt.type === action.type; });
    if (!option) return null;

    const resolved = { type: action.type };
    if (action.target === "opp") resolved.target = opp.id;
    else if (action.target === opp.id || action.target === opp.name) resolved.target = opp.id;
    else if (action.target) resolved.target = action.target;

    if (action.targets) {
      resolved.targets = action.targets.map(function (target) {
        return target === "opp" ? opp.id : target;
      });
    }

    if (option.needsTwoTargets) {
      if (!resolved.targets || resolved.targets.length !== 2) return null;
    } else if (option.needsTarget) {
      if (!resolved.target) resolved.target = opp.id;
      if (resolved.target !== opp.id) return null;
    }
    return resolved;
  }
  /* 命中则返回案例操作，否则 null（交给上层回退） */
  function strategy(state, aiId) {
    if (!cases.length) return null;
    const opp = firstOpponent(state, aiId);
    const feature = featureOf(state, aiId);
    if (!opp || !feature) return null;

    const key = keyOf(feature);
    for (let i = cases.length - 1; i >= 0; i--) {
      if (keyOf(cases[i].feature) === key) {
        return resolveAction(cases[i].action, state, aiId, opp);
      }
    }

    return null;
  }

  function add(caseObj) {
    if (!caseObj || (!caseObj.feature && !caseObj.vector) || !caseObj.action) return cases.length;
    cases.push(caseObj);
    return cases.length;
  }

  function addFromState(state, aiId, action, note) {
    return add({
      vector: vectorOf(state, aiId),
      feature: featureOf(state, aiId),
      action: action,
      note: note || ""
    });
  }

  function clear() {
    cases.length = 0;
  }

  function load(list) {
    clear();
    (list || []).forEach(add);
    return cases.length;
  }

  // Node 端：只有显式开启 BOBOZAN_CASES=1 才自动载入（避免干扰测试）
  if (typeof module === "object" && module.exports) {
    if (process.env.BOBOZAN_CASES === "1") {
      try {
        const fs = require("node:fs");
        const path = require("node:path");
        const file = path.join(__dirname, "..", "..", "training", "cases.json");
        if (fs.existsSync(file)) {
          const list = JSON.parse(fs.readFileSync(file, "utf8"));
          (list || []).forEach(add);
        }
      } catch (error) { /* 没有案例文件就纯搜索 */ }
    }
  } else {
    // 浏览器端：由 js/data/cases-data.js 注入
    try {
      if (root.BoBoZanCaseData) (root.BoBoZanCaseData || []).forEach(add);
    } catch (error) { /* ignore */ }
  }

  return {
    name: "cases",
    data: cases,
    examples: examples,
    featureKeys: FEATURE_KEYS,
    featureOf: featureOf,
    keyOf: keyOf,
    vectorOf: vectorOf,
    strategy: strategy,
    add: add,
    addFromState: addFromState,
    clear: clear,
    load: load
  };
});
