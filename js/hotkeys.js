/*
 * 波波攒 · 键盘快捷键
 *
 * 技能键改为“拼音首字母”（可能重复，例如 点/刀/遁地 都是 D）。
 * 同一字母对应多个技能时，连续按该键会循环切换。
 * 目标用数字键；Enter 确认；Esc 逐级取消。
 */
(function (root) {
  "use strict";

  const ACTION_KEYS = {
    zan: "Z",        // 攒
    zan10: "S",      // 十攒
    zanInf: "W",     // 无限攒
    dian: "D",       // 点
    dao: "D",        // 刀
    qiang: "Q",      // 枪
    fireball: "H",   // 火球
    haixiao: "H",    // 海啸
    chui: "C",       // 重锤（锤）
    sheshen: "S",    // 摄神（神）
    nuke: "H",       // 核弹
    defense: "F",    // 防御
    reflect: "F",    // 反弹
    dodge: "D",      // 遁地
    gaofang: "G",    // 高防
    wave: "B",       // 波
    xiwang: "X",     // 希望人没事
    absorb: "X",     // 吸
    selfdestruct: "Z", // 自爆
    noop: "W"        // 无行动
  };

  function keyFor(type, dual) {
    return ACTION_KEYS[type] || "";
  }

  /* 在同一字母的候选里循环；currentKey 形如 "qiang:dual" */
  function actionByKey(options, key, currentKey) {
    const upper = String(key || "").toUpperCase();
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
    actionByKey: actionByKey,
    targetKey: function (index) { return String(index + 1); }
  };
})(typeof window !== "undefined" ? window : this);
