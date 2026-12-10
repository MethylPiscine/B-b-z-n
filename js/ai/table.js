/*
 * 波波攒 · 训练策略表（2 人）
 *
 * 读取 training/cfr_strategy_full.json：
 *   [{ "key": [hp,zan,flaw,pendingFlaw,inf, ohp,ozan,oflaw,opending,oinf], "avg": [...] }]
 * key 是“我方视角”，avg 与 Engine.getLegalActions 的顺序一一对应。
 *
 * Node：首次查询时同步读取 JSON。
 * 浏览器：加载脚本后异步 fetch，加载完成前 choose 返回 null，由 AI 回退到原策略。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../engine.js"));
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.table = factory(root.BoBoZan);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Engine) {
  "use strict";

  const MAX_HP = 6;
  const MAX_ZAN = 20;
  const MAX_FLAW = 5;
  const table = new Map();
  let ready = false;
  let loading = false;
  let explicit = false;
  let temperature = 1;

  function keyOf(state, aiId) {
    const me = Engine.getPlayer(state, aiId);
    if (!me) return null;
    const opp = state.players.find(function (p) { return p.id !== aiId; });
    if (!opp) return null;
    return [
      Math.min(MAX_HP, me.hp), Math.min(MAX_ZAN, me.zan), Math.min(MAX_FLAW, me.flaw || 0), me.pendingFlaw || 0, me.infinity ? 1 : 0,
      Math.min(MAX_HP, opp.hp), Math.min(MAX_ZAN, opp.zan), Math.min(MAX_FLAW, opp.flaw || 0), opp.pendingFlaw || 0, opp.infinity ? 1 : 0
    ].join(",");
  }

  function loadEntries(entries) {
    explicit = true;
    table.clear();
    (entries || []).forEach(function (item) {
      if (!item || !item.key || !item.avg || !item.avg.length) return;
      table.set(item.key.join(","), item.avg);
    });
    ready = table.size > 0;
    return table.size;
  }

  function ensureLoaded() {
    if (ready || loading) return ready;
    if (explicit) return false;
    if (typeof module === "object" && module.exports && typeof require === "function") {
      loading = true;
      try {
        const fs = require("node:fs");
        const path = require("node:path");
        const file = process.env.BOBOZAN_CFR_TABLE ||
          path.join(__dirname, "..", "..", "training", "cfr_strategy_full.json");
        if (fs.existsSync(file)) {
          loadEntries(JSON.parse(fs.readFileSync(file, "utf8")));
        }
      } catch (error) {
        if (typeof console !== "undefined") console.warn("[CFR] 策略表加载失败：", error.message);
      } finally {
        loading = false;
      }
    }
    return ready;
  }

  function loadFromUrl(url) {
    if (typeof fetch !== "function") return Promise.resolve(false);
    loading = true;
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (data) {
      const n = loadEntries(data);
      if (typeof console !== "undefined") console.log("[CFR] 已加载策略条目：" + n);
      return n > 0;
    }).catch(function (error) {
      if (typeof console !== "undefined") console.warn("[CFR] 策略表加载失败：", error.message);
      return false;
    }).finally(function () {
      loading = false;
    });
  }

  function optionsOf(state, aiId) {
    if (!state || !state.players || state.players.length !== 2) return null;
    if (state.phase && state.phase !== "choosing") return null;
    const options = Engine.getLegalActions(state, aiId);
    if (!options.length) return null;
    return options;
  }

  function choose(state, aiId, rng) {
    const options = optionsOf(state, aiId);
    if (!options) return null;
    if (!ensureLoaded()) return null;
    const probs = table.get(keyOf(state, aiId));
    if (!probs || probs.length !== options.length) return null;

    const weights = probs.map(function (weight) {
      return Math.pow(Math.max(0, Number(weight) || 0), 1 / temperature);
    });
    let total = 0;
    for (let i = 0; i < weights.length; i++) total += weights[i];
    if (total <= 0) return null;
    let roll = (rng || Math.random)() * total;
    let idx = probs.length - 1;
    for (let i = 0; i < probs.length; i++) {
      roll -= weights[i];
      if (roll <= 0) { idx = i; break; }
    }
    return toAction(options[idx], state, aiId);
  }

  function setTemperature(value) {
    temperature = Math.max(1, Math.min(3, Number(value) || 1));
    return temperature;
  }

  function best(state, aiId) {
    const options = optionsOf(state, aiId);
    if (!options) return null;
    if (!ensureLoaded()) return null;
    const probs = table.get(keyOf(state, aiId));
    if (!probs || probs.length !== options.length) return null;
    let idx = 0;
    for (let i = 1; i < probs.length; i++) {
      if (probs[i] > probs[idx]) idx = i;
    }
    return toAction(options[idx], state, aiId);
  }

  function toAction(option, state, aiId) {
    const action = { type: option.type };
    if (option.needsTarget) {
      const opp = state.players.find(function (p) { return p.id !== aiId; });
      if (opp) action.target = opp.id;
    }
    return action;
  }

  /** 浏览器：脚本加载后自动拉取；Node 保持懒加载。 */
  if (typeof window !== "undefined" && typeof fetch === "function") {
    const url = window.BOBOZAN_CFR_URL || "training/cfr_strategy_full.json";
    loadFromUrl(url);
  }

  return {
    name: "table",
    loadEntries: loadEntries,
    loadFromUrl: loadFromUrl,
    ensureLoaded: ensureLoaded,
    keyOf: keyOf,
    choose: choose,
    best: best,
    setTemperature: setTemperature,
    getTemperature: function () { return temperature; },
    isReady: function () { return ready; },
    size: function () { return table.size; }
  };
});
