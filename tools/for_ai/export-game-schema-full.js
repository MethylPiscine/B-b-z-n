// 导出当前引擎的动作定义供检查。v2 训练和查询直接使用引擎。
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const Engine = require("../../js/engine.js");
const Table = require("../../js/ai/table.js");
const schemas = ["standard", "melee"].map(ruleset => ({
  ...Table.metadata(ruleset),
  actions: Object.values(Engine.ACTIONS).filter(a => Engine.allowedInRuleset(ruleset, a.id))
}));
const outputDir = path.join(__dirname, "../../training/models");
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, "game_schema_full.json"), JSON.stringify(schemas, null, 2));
