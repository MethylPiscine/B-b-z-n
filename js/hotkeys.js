/*
 * 波波攒 · 键盘快捷键
 *
 * 技能使用字母或逗号，组合键由页面设置决定。共享按键时在可用动作之间循环。
 * 目标用数字键；Enter 确认；Esc 取消选择。
 */
(function (root) {
  "use strict";

  const rows = [
    { keys: "QWERTYUIOP", groups: ["attackPhysical", "attackMental"],
      actions: ["dian", "dao", "qiang", "fireball", "chui", "nuke", "punch", "taunt", "haixiao", "sheshen"] },
    { keys: "ASDFGHJKL", groups: ["defensePhysical", "defenseMental", "defenseOther"],
      actions: ["wave", "defense", "reflect", "gaofang", "dodge", "closure", "xiwang", "flash", "barrier"] },
    { keys: "ZXCVBNM,", groups: ["zan", "utility", "exclusive"],
      actions: ["zan", "zan10", "zanInf", "buyFist", "absorb", "selfdestruct", "noop", "useTemporary"] }
  ];
  const ACTION_KEYS = Object.fromEntries(rows.flatMap(row => row.actions.map((id, index) => [id, row.keys[index]])));
  const keys = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ,"];
  const base = document.currentScript?.src || new URL("js/hotkeys.js", document.baseURI);
  const url = new URL("data/hotkeys.json", base);
  let bindings = ACTION_KEYS;
  // 边框与底色按分类固定，调整资料顺序不改变配色。
  const categoryColors = new Map([
    ["attackPhysical", ["#b3332a", "#ffd5cb"]],
    ["defensePhysical",["#a45512", "#ffe1b6"]],
    ["attackMental",   ["#6340b4", "#e4d5ff"]],
    ["defenseMental",  ["#285ca8", "#cfe4ff"]],
    ["defenseOther",   ["#a33671", "#ffd2e7"]],
    ["zan",            ["#50791b", "#def0b8"]],
    ["utility",        ["#067569", "#bcefe4"]],
    ["exclusive",      ["#526079", "#dce3ef"]]
  ]);

  // 背包技能从原类别同时旋转边框与底色色相，饱和度、明度不变。
  function offsetHue(hex) {
    const [r,g,b] = hex.slice(1).match(/../g).map(x => parseInt(x, 16) / 255);
    const hi = Math.max(r,g,b), lo = Math.min(r,g,b), d = hi - lo;
    if (!d) return hex;
    const h = hi === r ? (g-b)/d : hi === g ? 2+(b-r)/d : 4+(r-g)/d;
    const l = (hi+lo)/2, s = d/(1-Math.abs(2*l-1));
    return "hsl(" + Math.round((360 + 60*h + 14) % 360) + " " + Math.round(s*100) + "% " + Math.round(l*100) + "%)";
  }

  function paint(node, group, storedType) {
    if (storedType) {
      group = root.BoBoZanSkills.getGroups().find(g => g.types.includes(storedType))?.key || group;
      node.dataset.stored = storedType;
    }
    const colors = categoryColors.get(group) ?? ["#586574", "#e2e7ec"];
    const [border, fill] = storedType ? colors.map(offsetHue) : colors;
    node.dataset.family = group;
    node.style.setProperty("--group-color", border);
    node.style.setProperty("--group-fill", fill);
  }

  const held = new Set();
  root.addEventListener("keydown", event => {
    if (!event.repeat && event.code && !document.body.classList.contains("settings-open")) held.add(event.code);
  }, true);
  document.addEventListener("bobozan:settingschange", () => held.clear());
  root.addEventListener("keyup", event => held.delete(event.code), true);
  root.addEventListener("blur", () => held.clear());
  document.addEventListener("visibilitychange", () => held.clear());

  function desktop() {
    return root.BoBoZanSettings?.desktopControls() ?? false;
  }

  function matchesModifier(event, field) {
    const settings = root.BoBoZanBoard?.getSettings();
    const mode = desktop() ? settings[field] : "none";
    if (event.metaKey || event.isComposing) return false;
    if (mode === "ctrl") return event.ctrlKey && !event.altKey;
    if (mode === "shift") return event.shiftKey && !event.ctrlKey && !event.altKey;
    if (mode === "custom") return held.has(settings[field + "Key"]) && !event.ctrlKey;
    return !event.ctrlKey && !event.altKey;
  }

  function reserveModifier(event) {
    if (!desktop() || !event.code) return false;
    const settings = root.BoBoZanBoard.getSettings();
    if (!["skillModifier", "confirmModifier"].some(field =>
      settings[field] === "custom" && settings[field + "Key"] === event.code)) return false;
    event.preventDefault();
    return true;
  }

  function modifierLabel(field) {
    const settings = root.BoBoZanBoard.getSettings();
    if (!desktop()) return "";
    const mode = settings[field];
    if (mode === "custom") return settings[field + "Key"] + " + ";
    return mode === "ctrl" ? "Ctrl + " : mode === "shift" ? "Shift + " : "";
  }

  function bindingId(type) {
    return type === "chargeFist" ? "buyFist" : type;
  }

  function keyFor(type) {
    const id = bindingId(type);
    return Object.hasOwn(bindings, id) ? bindings[id] : "";
  }

  function validate(data) {
    if (!data || typeof data !== "object" || Array.isArray(data) ||
        Object.entries(data).some(([id, key]) => !/^[a-z][a-z0-9_-]*$/i.test(id) ||
          id === "chargeFist" || (key !== "" && !keys.includes(key)))) {
      throw new Error("按键须为 A–Z、逗号或空白。购拳与蓄力共用 buyFist。");
    }
    return { ...ACTION_KEYS, ...data };
  }

  function setBindings(data) {
    bindings = validate(data);
    document.dispatchEvent(new Event("bobozan:hotkeyschange"));
    return { ...bindings };
  }

  async function load() {
    const response = await fetch(url, { cache: "no-cache" });
    if (!response.ok) throw new Error("无法读取快捷键（HTTP " + response.status + "）");
    return setBindings(await response.json());
  }

  function shortcutFor(type, dual) {
    const key = keyFor(type, dual);
    return key;
  }

  /* 在同一字母的候选里循环；currentKey 形如 "qiang:dual" */
  function actionByKey(options, key, currentKey, modifiers) {
    if (!modifiers || !matchesModifier(modifiers, "skillModifier")) return null;
    const code = String(modifiers.code || "");
    const codeKey = /^Key[A-Z]$/.test(code) ? code.slice(3) : code === "Comma" ? "," : "";
    const upper = String(codeKey || (key === "<" ? "," : key) || "").toUpperCase();
    if (!keys.includes(upper)) return null;
    // 即使本回合技能禁用，也避免把已配置的组合键传给浏览器。
    if (modifiers.ctrlKey || modifiers.altKey) modifiers.preventDefault?.();
    const matches = options.filter(function (opt) {
      return !opt.dual && !opt.disabled && keyFor(opt.type, opt.dual) === upper;
    });
    if (!matches.length) return null;

    let idx = matches.findIndex(function (m) {
      return m.type + (m.dual ? ":dual" : "") === (currentKey || "");
    });
    return matches[(idx + 1) % matches.length];
  }

  root.BoBoZanHotkeys = {
    keys, rows, bindingId, validate, setBindings, load, paint, desktop, matchesModifier, modifierLabel, reserveModifier,
    keyFor: keyFor,
    shortcutFor: shortcutFor,
    actionByKey: actionByKey,
    targetKey: function (index) { return String(index + 1); },
    targetIndexFromEvent: function (event) {
      if (!event) return 0;
      const code = String(event.code || "");
      const codeMatch = code.match(/^(?:Digit|Numpad)([1-9])$/);
      if (codeMatch) return Number(codeMatch[1]);
      const key = String(event.key || "");
      return /^[1-9]$/.test(key) ? Number(key) : 0;
    }
  };
  if (typeof fetch === "function" && !document.body.classList.contains("developer-editor")) {
    load().catch(error => console.warn("快捷键：", error.message));
  }
})(typeof window !== "undefined" ? window : this);
