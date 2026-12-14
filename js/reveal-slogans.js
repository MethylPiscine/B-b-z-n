(function (root) {
  "use strict";

  const conditions = {
    hp: "自身血量", zan: "自身攒数", enemies: "剩余敌人数", round: "当前回合"
  };
  const files = { home: "home-slogans.json", reveal: "reveal-slogans.json" };
  const source = document.currentScript?.src || new URL("js/reveal-slogans.js", document.baseURI);
  const pools = new Map();
  const requests = new WeakMap();

  function normalizeRange(range, label) {
    if (range == null || (Array.isArray(range) && range.length === 2 &&
        range[0] === 114 && range[1] === 114)) return null;
    const [min, max] = Array.isArray(range) && range.length === 2
      ? range : [range.min, range.max];
    if (![min, max].every(value => Number.isSafeInteger(value) && value >= 0) || min > max) {
      throw new Error(label + "须为非负整数区间，且下限不得大于上限。");
    }
    return { min, max };
  }

  function normalizeEntry(entry, kind) {
    if (typeof entry?.sentence !== "string" || !entry.sentence.trim()) throw new Error("请填写文案。");
    if (!Number.isFinite(entry.weight) || entry.weight < 0) throw new Error("权重须为非负数字。");
    const normalized = { sentence: entry.sentence, weight: entry.weight };
    if (kind === "reveal") {
      for (const [key, name] of Object.entries(conditions)) {
        normalized[key] = normalizeRange(entry[key], name);
      }
    }
    return normalized;
  }

  function normalizePool(data, kind) {
    if (!Array.isArray(data)) throw new Error("JSON 顶层须为文案数组。");
    return data.map((entry, index) => {
      try { return normalizeEntry(entry, kind); }
      catch (error) { throw new Error("第 " + (index + 1) + " 条：" + error.message); }
    });
  }

  async function load(kind) {
    const response = await fetch(new URL("data/" + files[kind], source), { cache: "no-store" });
    if (!response.ok) throw new Error("读取失败（HTTP " + response.status + "）。");
    return response.json();
  }

  function loadActive(kind) {
    if (!pools.has(kind)) {
      pools.set(kind, load(kind).then(data => {
        if (!Array.isArray(data)) throw new Error("JSON 顶层须为文案数组。");
        return data.flatMap(entry => {
          try {
            const normalized = normalizeEntry(entry, kind);
            return normalized.weight > 0 ? [normalized] : [];
          } catch { return []; }
        });
      }).catch(error => {
        pools.delete(kind);
        throw error;
      }));
    }
    return pools.get(kind);
  }

  function pick(entries) {
    if (!entries.length) return null;
    const scale = entries.reduce((max, entry) => Math.max(max, entry.weight), 0);
    if (scale <= 0) return null;
    let roll = Math.random() * entries.reduce((sum, entry) => sum + entry.weight / scale, 0);
    return entries.find(entry => (roll -= entry.weight / scale) < 0) || entries.at(-1);
  }

  function renderSentence(element, sentence, showStrikethrough) {
    if (!showStrikethrough) {
      element.textContent = sentence;
      return;
    }
    const parts = sentence.split(/<del>([\s\S]*?)<\/del>/gi);
    element.replaceChildren(...parts.map((part, index) => {
      if (index % 2 === 0) return document.createTextNode(part);
      const deleted = document.createElement("del");
      deleted.textContent = part;
      return deleted;
    }));
  }

  async function show(element, players, seat, round) {
    if (!element) return;
    const request = {};
    requests.set(element, request);
    element.hidden = true;
    if (root.location.protocol === "file:" || typeof root.fetch !== "function") return;
    const player = players[seat];
    const values = {
      hp: player?.hp,
      zan: player?.zan,
      enemies: player ? players.filter(other => other !== player && other.alive).length : undefined,
      round
    };
    try {
      const entries = await loadActive("reveal");
      if (requests.get(element) !== request) return;
      const picked = pick(entries.filter(entry => Object.keys(conditions).every(key => {
        const range = entry[key];
        return range === null || (values[key] >= range.min && values[key] <= range.max);
      })));
      if (!picked) return;
      renderSentence(element, picked.sentence, false);
      element.hidden = false;
    } catch (error) {
      console.warn("无法读取揭晓文案配置：", error);
    }
  }

  root.BoBoZanSlogans = { conditions, files, load, loadActive, normalizePool, pick, renderSentence, show };
})(window);
