/*
 * 导出 cases.strategy 使用的案例库为 Markdown。
 *
 * 用法：
 *   node tools/for_ai/export-cases-md.js
 *
 * 输出：
 *   xjy2020's Workshop/策略调试/案例库_cases.md
 *
 * 说明：
 *   - 会按当前运行时逻辑载入 cases/cases.json（含专家示例）；
 *   - 输出前按“特征/向量 + 动作”去重，避免专家示例重复；
 *   - 向量是 21 维：自己 5 维 + 最多 3 个对手 × 5 维 + 存活对手数。
 */
"use strict";

process.env.BOBOZAN_CASES = "1";

const path = require("node:path");
const fs = require("node:fs");
const Cases = require("../../js/ai/cases.js");
const Engine = require("../../js/engine.js");

const OUT_DIR = path.join(__dirname, "..", "..", "..", "xjy2020's Workshop", "策略调试");
const OUT = path.join(OUT_DIR, "案例库_cases.md");

function actionName(type) {
  return Engine.ACTIONS[type] ? Engine.ACTIONS[type].name : type;
}

function fmtPlayer(p) {
  if (!p) return "—";
  return p.hp + "/" + p.zan + "/" + p.flaw + "/" + (p.infinity ? "是" : "否");
}

function decode(c) {
  if (c.vector) {
    const v = c.vector;
    const opps = [];
    for (let i = 0; i < 3; i++) {
      const seg = v.slice(5 + i * 5, 5 + i * 5 + 5);
      if (seg[4]) opps.push({ hp: seg[0], zan: seg[1], flaw: seg[3], infinity: !!seg[2] });
    }
    return {
      my: { hp: v[0], zan: v[1], flaw: v[3], infinity: !!v[2] },
      opps: opps,
      oppCount: v[20]
    };
  }
  if (c.feature) {
    const f = c.feature;
    return {
      my: { hp: f.myHp, zan: f.myZan, flaw: f.myFlaw, infinity: !!f.myInfinity },
      opps: [{ hp: f.oppHp, zan: f.oppZan, flaw: f.oppFlaw, infinity: !!f.oppInfinity }],
      oppCount: 1
    };
  }
  return null;
}

function sourceOf(c) {
  if (!c.note) return "人工";
  if (c.note.indexOf("collect:") === 0) return c.note;
  return "人工：" + c.note;
}

/* 去重：运行时可能同时载入默认专家示例和 cases.json 里的同一条 */
const seen = new Set();
const unique = [];
(Cases.data || []).forEach(function (c) {
  const key = JSON.stringify({
    vector: c.vector || null,
    feature: c.feature || null,
    action: c.action || null
  });
  if (seen.has(key)) return;
  seen.add(key);
  unique.push(c);
});

const rows = [];
const bySource = {};
const byAction = {};
let flawCases = 0;
let noopCases = 0;
let vectorCases = 0;
let featureCases = 0;

unique.forEach(function (c, index) {
  const d = decode(c);
  const action = actionName(c.action ? c.action.type : "?") +
    (c.action && c.action.type ? "（" + c.action.type + "）" : "") +
    (c.action && c.action.target ? " → " + c.action.target : "");
  const source = sourceOf(c);
  bySource[source] = (bySource[source] || 0) + 1;
  byAction[c.action && c.action.type ? c.action.type : "?"] =
    (byAction[c.action && c.action.type ? c.action.type : "?"] || 0) + 1;
  if (c.vector) vectorCases++;
  if (c.feature && !c.vector) featureCases++;
  if (d && d.my.flaw > 0) flawCases++;
  if (c.action && c.action.type === "noop") noopCases++;

  rows.push(
    "| " + (index + 1) +
    " | " + source +
    " | " + (c.weight || 1) +
    " | " + (d ? fmtPlayer(d.my) : "?") +
    " | " + (d && d.opps[0] ? fmtPlayer(d.opps[0]) : "—") +
    " | " + (d && d.opps[1] ? fmtPlayer(d.opps[1]) : "—") +
    " | " + (d && d.opps[2] ? fmtPlayer(d.opps[2]) : "—") +
    " | " + (d ? d.oppCount : "?") +
    " | " + action + " |"
  );
});

const now = new Date();
const pad = function (n) { return n < 10 ? "0" + n : String(n); };
const stamp = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) +
  " " + pad(now.getHours()) + ":" + pad(now.getMinutes()) + ":" + pad(now.getSeconds());

const lines = [];
lines.push("# 波波攒 · 案例库（cases.strategy）");
lines.push("");
lines.push("> 导出时间：" + stamp);
lines.push("> 运行时条数：" + (Cases.data || []).length + "，去重后：" + unique.length);
lines.push("> 其中向量案例（k-NN）：" + vectorCases + "，旧格式特征案例（精确查表）：" + featureCases);
lines.push("> 自己处于破绽的案例：" + flawCases + "；动作为 noop 的案例：" + noopCases);
lines.push("");
lines.push("## 先解释：什么叫“案例库命中就直接返回”");
lines.push("");
lines.push("`cases.strategy(state, aiId)` 返回的是**当前回合要提交的一个操作对象**，例如 `{ type: \"qiang\", target: \"p2\" }`。");
lines.push("它不是回放历史、不是返回整回合计划，也不是“照着案例再打一遍”。");
lines.push("");
lines.push("命中流程：");
lines.push("");
lines.push("1. **精确查表**：把当前局面压成 8 个特征（自己/首个对手的 HP、攒、无限攒、破绽），如果和某条案例完全相等，就用它的动作；");
lines.push("2. **k-NN**：否则把局面压成 21 维向量（自己 + 最多 3 个按威胁排序的对手 + 对手数），找最近的 5 条案例，按距离加权投票；最近距离 ≤ 2.2 且胜出动作占比 ≥ 55% 才算命中；");
lines.push("3. 命中后 `ai.js` 直接 `return` 这个动作，跳过终局规则、CFR、MCTS、搜索；");
lines.push("4. 如果这个动作在当前局面不合法（例如攒不够），`resolveAction` 返回 `null`，自动回退到后续算法；");
lines.push("5. 目标：案例里写 `opp` 或对手 id 时，会解析成当前对手；只写 `type` 时，由 `resolveAction` 补默认目标。");
lines.push("");
lines.push("所以：**是的，命中就是直接决定“这一回合使用哪个技能/操作”**，只是会做合法性与目标解析。");
lines.push("它每次只影响一个决策；下一回合会重新判断，不会记住“上一回合用了什么”。");
lines.push("");
lines.push("## 汇总");
lines.push("");
lines.push("### 按来源");
lines.push("");
Object.keys(bySource).sort().forEach(function (k) {
  lines.push("- " + k + "：" + bySource[k]);
});
lines.push("");
lines.push("### 按动作");
lines.push("");
Object.keys(byAction).sort(function (a, b) { return byAction[b] - byAction[a]; }).forEach(function (k) {
  lines.push("- " + actionName(k) + "（" + k + "）：" + byAction[k]);
});
lines.push("");
lines.push("## 全部案例");
lines.push("");
lines.push("字段说明：");
lines.push("");
lines.push("- **自己/对手**：`HP / 攒 / 破绽总层数 / 无限攒`；");
lines.push("- **对手 1–3**：按威胁分从高到低排序，空位显示 `—`；");
lines.push("- **存活对手数**：向量最后一维；");
lines.push("- **来源**：`collect:maximin` / `collect:draw` / `collect:search` / `collect:cfr` / 人工示例；");
lines.push("- **权重**：同一去重桶里教师标注的票数，仅用于排序/参考，k-NN 实际按距离加权。");
lines.push("");
lines.push("| # | 来源 | 权重 | 自己 | 对手1 | 对手2 | 对手3 | 存活对手数 | 动作 |");
lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
lines.push.apply(lines, rows);
lines.push("");
lines.push("## 备注");
lines.push("");
lines.push("- 这份文件是“当前运行时案例库”的快照，不是训练日志；");
lines.push("- `collect:*` 的标签来自离线教师（终局规则 / 双人搜索 / CFR），教师也会犯错；");
lines.push("- 破绽期 noop 案例要特别小心：k-NN 可能把它匹配到非破绽局面，导致 AI 空转；");
lines.push("- 修改案例库后重新运行 `node tools/for_ai/collect-cases.js ...` 或 `node tools/for_ai/export-cases-md.js`。");
lines.push("");

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, lines.join("\n"), "utf8");

console.log("运行时案例: " + (Cases.data || []).length);
console.log("去重后: " + unique.length);
console.log("输出: " + OUT);
