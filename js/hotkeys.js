/*
 * 波波攒 · 键盘快捷键
 *
 * 所有技能使用互不重复的 Shift+字母组合。
 * 常用技能优先使用拼音首字母；冲突时使用第二字拼音或通行动作词。
 * 目标用数字键；Enter 确认；Esc 逐级取消。
 */
(function (root) {
  "use strict";

  const ACTION_KEYS = {
    zan: "Z",        // 攒
    zan10: "E",      // 十攒（ten）
    zanInf: "W",     // 无限攒
    dian: "D",       // 点
    dao: "A",        // 刀（dAo）
    qiang: "Q",      // 枪
    fireball: "H",   // 火球
    haixiao: "L",    // 海啸（浪）
    chui: "C",       // 重锤（锤）
    sheshen: "S",    // 摄神（神）
    nuke: "N",       // 核弹（nuke）
    defense: "F",    // 防御
    reflect: "R",    // 反弹（reflect）
    dodge: "U",      // 遁地（underground）
    gaofang: "O",    // 高防（armOr）
    wave: "B",       // 波
    xiwang: "Y",     // 希望人没事
    closure: "M",    // 封闭（密）
    barrier: "J",    // 结界
    absorb: "I",     // 吸（inhale）
    selfdestruct: "K", // 自爆（kill）
    noop: "V",       // 无行动（pass）
    buyFist: "G",    // 购拳
    chargeFist: "X", // 蓄力
    punch: "P",      // 出拳
    taunt: "T"       // 嘲讽
  };

  function keyFor(type, dual) {
    return root.BoBoZanSkills?.getSkill(type).key ?? ACTION_KEYS[type] ?? "";
  }

  function shortcutFor(type, dual) {
    const key = keyFor(type, dual);
    return key ? "⇧" + key : "";
  }

  /* 在同一字母的候选里循环；currentKey 形如 "qiang:dual" */
  function actionByKey(options, key, currentKey, modifiers) {
    if (!modifiers || !modifiers.shiftKey) return null;
    const code = String(modifiers.code || "");
    const codeKey = /^Key[A-Z]$/.test(code) ? code.slice(3) : "";
    const upper = String(codeKey || key || "").toUpperCase();
    const matches = options.filter(function (opt) {
      return !opt.disabled && keyFor(opt.type, opt.dual) === upper;
    });
    if (!matches.length) return null;

    let idx = matches.findIndex(function (m) {
      return m.type + (m.dual ? ":dual" : "") === (currentKey || "");
    });
    return matches[(idx + 1) % matches.length];
  }

  root.BoBoZanHotkeys = {
    actionKeys: ACTION_KEYS,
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
})(typeof window !== "undefined" ? window : this);
