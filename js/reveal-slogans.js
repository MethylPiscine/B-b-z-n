(function (root) {
  "use strict";

  const rangeKeys = ["hp", "zan", "enemies", "round"];
  const unrestricted = range => range[0] === 114 && range[1] === 114;
  const validRange = range => Array.isArray(range) && range.length === 2 &&
    range.every(value => Number.isInteger(value) && value >= 0) && range[0] <= range[1];
  let pool;

  function loadPool() {
    if (!pool) {
      pool = fetch("js/data/reveal-slogans.json", { cache: "no-store" })
        .then(response => {
          if (!response.ok) throw new Error("HTTP " + response.status);
          return response.json();
        })
        .then(data => data.filter(entry => entry &&
          typeof entry.sentence === "string" && entry.sentence.trim() &&
          Number.isFinite(entry.weight) && entry.weight > 0 &&
          rangeKeys.every(key => validRange(entry[key]))))
        .catch(error => {
          console.warn("无法读取揭晓文案配置：", error);
          return [];
        });
    }
    return pool;
  }

  async function show(element, players, seat, round) {
    if (!element) return;
    element.hidden = true;
    if (root.location.protocol === "file:" || typeof root.fetch !== "function") return;
    const player = players[seat];
    const values = {
      hp: player?.hp,
      zan: player?.zan,
      enemies: player ? players.filter(other => other !== player && other.alive).length : undefined,
      round
    };
    const entries = await loadPool();
    const matches = entries.filter(entry => rangeKeys.every(key => {
      const range = entry[key];
      return unrestricted(range) || (values[key] >= range[0] && values[key] <= range[1]);
    }));
    if (!matches.length) return;
    let roll = Math.random() * matches.reduce((sum, entry) => sum + entry.weight, 0);
    const picked = matches.find(entry => (roll -= entry.weight) < 0) || matches.at(-1);
    element.textContent = picked.sentence;
    element.hidden = false;
  }

  root.BoBoZanRevealSlogans = { show };
})(window);
