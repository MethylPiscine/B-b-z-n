/*
 * 导出 2 人基础规则 schema，供 Python tabular CFR 训练器读取（规则接口）。
 * 输出：training/game_schema.json
 */
"use strict";

const Engine = require("../../js/engine.js");
const path = require("node:path");
const fs = require("node:fs");

const schema = {
  maxHp: 6,
  maxZan: 12,
  maxFlaw: 2,
  actions: {
    zan:        { name: "攒",      cost: 0, speed: Engine.ACTIONS.zan.speed, zanGain: 1,  kind: "zan" },
    tenzan:     { name: "十攒",    cost: 0, speed: Engine.ACTIONS.zan10.speed, zanGain: 10, kind: "zan", flaw: 1 },
    dian:       { name: "点",      cost: 0, speed: Engine.ACTIONS.dian.speed, damage: 1,  kind: "attack" },
    dao:        { name: "刀",      cost: 1, speed: Engine.ACTIONS.dao.speed,  damage: 2,  kind: "attack" },
    qiang:      { name: "枪",      cost: 1, speed: Engine.ACTIONS.qiang.speed, damage: 6,  kind: "attack" },
    fireball:   { name: "火球",    cost: 2, speed: Engine.ACTIONS.fireball.speed,  damage: 12, kind: "attack" },
    defense:    { name: "防御",    cost: 0, speed: Engine.ACTIONS.defense.speed,  kind: "defense", blocks: ["dian", "qiang", "fireball", "selfdestruct"] },
    dodge:      { name: "遁地",    cost: 2, speed: Engine.ACTIONS.dodge.speed,  kind: "defense", blocks: ["dian", "qiang", "fireball", "selfdestruct"] },
    reflect:    { name: "反弹",    cost: 1, speed: Engine.ACTIONS.reflect.speed,  kind: "defense" },
    absorb:     { name: "吸",      cost: 0, speed: Engine.ACTIONS.absorb.speed, kind: "absorb", target: "enemy" },
    selfdestruct: { name: "自爆",  cost: 0, speed: Engine.ACTIONS.selfdestruct.speed,  kind: "selfdestruct", selfDamage: 99, oppDamage: 3 },
    noop:       { name: "无行动",  cost: 0, speed: Engine.ACTIONS.noop.speed, kind: "noop" }
  }
};

const OUT = path.join(__dirname, "..", "..", "training", "game_schema.json");
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(schema, null, 2), "utf8");
console.log("输出: " + OUT);
