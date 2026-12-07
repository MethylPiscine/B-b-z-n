/*
 * 导出 2 人基础规则 schema，供 Python tabular CFR 训练器读取（规则接口）。
 * 输出：training/game_schema.json
 */
"use strict";

const path = require("node:path");
const fs = require("node:fs");

const schema = {
  maxHp: 6,
  maxZan: 12,
  maxFlaw: 2,
  actions: {
    zan:        { name: "攒",      cost: 0, speed: 13, zanGain: 1,  kind: "zan" },
    tenzan:     { name: "十攒",    cost: 0, speed: 13, zanGain: 10, kind: "zan", flaw: 1 },
    dian:       { name: "点",      cost: 0, speed: 11, damage: 1,  kind: "attack" },
    dao:        { name: "刀",      cost: 1, speed: 1,  damage: 2,  kind: "attack" },
    qiang:      { name: "枪",      cost: 1, speed: 10, damage: 6,  kind: "attack" },
    fireball:   { name: "火球",    cost: 2, speed: 9,  damage: 12, kind: "attack" },
    defense:    { name: "防御",    cost: 0, speed: 0,  kind: "defense", blocks: ["dian", "qiang", "fireball"] },
    dodge:      { name: "遁地",    cost: 2, speed: 0,  kind: "defense", blocks: ["dian", "qiang", "fireball"] },
    reflect:    { name: "反弹",    cost: 1, speed: 0,  kind: "defense" },
    absorb:     { name: "吸",      cost: 0, speed: 12, kind: "absorb", target: "enemy" },
    selfdestruct: { name: "自爆",  cost: 0, speed: 4,  kind: "selfdestruct", selfDamage: 99, oppDamage: 3 },
    noop:       { name: "无行动",  cost: 0, speed: 99, kind: "noop" }
  }
};

const OUT = path.join(__dirname, "..", "training", "game_schema.json");
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(schema, null, 2), "utf8");
console.log("输出: " + OUT);
