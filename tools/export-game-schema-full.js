/*
 * 导出完整 2 人规则 schema，供 Python tabular CFR full 版读取。
 * 输出：training/game_schema_full.json
 */
"use strict";

const path = require("node:path");
const fs = require("node:fs");

const schema = {
  maxHp: 6,
  maxZan: 20,
  maxFlaw: 5,
  actions: {
    zan:         { name: "攒",      cost: 0, speed: 13, kind: "zan", zanGain: 1 },
    zan10:       { name: "十攒",    cost: 0, speed: 13, kind: "zan", zanGain: 10, flaw: 1 },
    zanInf:      { name: "无限攒",  cost: 0, speed: 13, kind: "zan", zanGain: 0, infinity: true, flaw: 3 },
    dian:        { name: "点",      cost: 0, speed: 11, kind: "attack", damage: 1 },
    dao:         { name: "刀",      cost: 1, speed: 1,  kind: "attack", damage: 2 },
    qiang:       { name: "枪",      cost: 1, speed: 10, kind: "attack", damage: 6 },
    fireball:    { name: "火球",    cost: 2, speed: 9,  kind: "attack", damage: 12 },
    haixiao:     { name: "海啸",    cost: 3, speed: 9,  kind: "attack", damageSingle: 12, damageGroup: 6, mental: true },
    chui:        { name: "重锤",    cost: 4, speed: 7,  kind: "attack", damageSingle: 21, damageGroup: 15 },
    sheshen:     { name: "摄神",    cost: 5, speed: 7,  kind: "attack", damageSingle: 24, damageGroup: 18, mental: true, debuff: true },
    nuke:        { name: "核弹",    cost: 6, speed: 5,  kind: "attack", damageSingle: 36, damageGroup: 27 },
    defense:     { name: "防御",    cost: 0, speed: 0,  kind: "defense", blocks: ["dian", "qiang", "fireball"] },
    reflect:     { name: "反弹",    cost: 1, speed: 0,  kind: "defense" },
    dodge:       { name: "遁地",    cost: 2, speed: 0,  kind: "defense", blocks: ["dian", "qiang", "fireball", "chui", "nuke"] },
    gaofang:     { name: "高防",    cost: 1, speed: 0,  kind: "defense", blocks: ["chui"] },
    wave:        { name: "波",      cost: 0, speed: 0,  kind: "defense", blocks: ["dao"] },
    xiwang:      { name: "希望人没事", cost: 1, speed: 0, kind: "defense", cancels: ["sheshen"] },
    closure:     { name: "封闭",    cost: 1, speed: 0,  kind: "defense", blocksMental: true, blocksDebuff: true, gainOnMental: 1 },
    barrier:     { name: "结界",    cost: 4, speed: 0,  kind: "defense", blocksAll: true },
    absorb:      { name: "吸",      cost: 0, speed: 12, kind: "absorb" },
    selfdestruct:{ name: "自爆",    cost: 0, speed: 4,  kind: "selfdestruct", oppDamage: 3 },
    noop:        { name: "无行动",  cost: 0, speed: 99, kind: "noop" }
  }
};

const OUT = path.join(__dirname, "..", "training", "game_schema_full.json");
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(schema, null, 2), "utf8");
console.log("输出: " + OUT);
