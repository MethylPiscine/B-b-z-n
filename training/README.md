# training/ — 训练与评估数据

这里放**训练/评估**数据，不放规则判定。

- `cases.json`：离线采集的案例库（自对弈 + 教师标注）。
- `cases-data.js`：浏览器端案例数据（当前已从 AI 决策路径移除，仅保留作评估/未来学习）。
- 运行时规则/搜索不应直接读取这里的案例；需要时由离线工具显式载入。
- 规则检测请使用 `rules/` 与 `test/`，不要把训练案例混进规则回归。

## Python Tabular CFR（双人基础模式）

- 规则 schema：`game_schema.json`（由 `tools/export-game-schema.js` 生成）
- 训练器：`tabular_cfr.py`
- 运行：
  ```powershell
  python tabular_cfr.py --iters 2000 --seed 1 --eval
  python tabular_cfr.py --only-query --state "6 6 0 0 0 0"
  python tabular_cfr.py --enumerate --passes 20 --max-hp 6 --max-zan 10 --max-flaw 1 --eval
  ```
- 初始 regrets=0（全均等权重），输出 `cfr_strategy.json`。
- 当前是 2 人基础规则抽象；结果用于离线基线/评估，不自动进入 JS 在线决策。

## Python 完整规则 Tabular CFR

```powershell
node tools/export-game-schema-full.js
python training/tabular_cfr_full.py --passes 10 --max-states 2000
python training/tabular_cfr_full.py --query --state "6 6 10 10 0 0 0 0 0 0"
python training/tabular_cfr_full.py --selftest
```

- 完整 2 人规则：无限攒、海啸/重锤/摄神/核弹、防御/反弹/遁地/高防/波/希望/封闭/结界、反弹核弹/重锤、部分抵消、破绽/无限攒。
- 状态 10 维 `hp0 hp1 zan0 zan1 flaw0 flaw1 pending0 pending1 inf0 inf1`；每人攒上限 20。
- 状态空间大，默认从 `--state` 做 BFS 可达状态枚举，`--max-states` 控制规模。
- 每轮对每个可达状态用“采样对手动作 + 自己全部动作”更新 regret（external-sampling 风格），比全动作矩阵快很多。
- 初始 regrets=0（全均等权重）；输出 `cfr_strategy_full.json`。
- `--query`/`--only-query` 会加载已保存的**平均策略**；状态不在表中时提示并显示均匀初始策略。
- 结果仍只是 2 人离线基线；网页接入见下。

## 网页/联机接入

- 加载器：`js/ai/table.js`，读取 `training/cfr_strategy_full.json`。
- 2 人局由 `AI.setLevel("table")` 启用；本地 `js/ui.js` 和联机 `js/server/rooms.js` 已默认设置。
- 本地页面启动后异步 `fetch` 策略表；Node 服务端首次 2 人 AI 出招时同步读取。
- 状态键为“我方视角”10 维；`avg` 与 `Engine.getLegalActions` 顺序对应，直接按权重采样。
- 表未加载、状态未覆盖、人数不是 2、或合法动作数量不匹配时，自动回退到原 `hard` 策略，不会卡住。
- 更新 JSON 后：本地刷新页面即可；联机需重启 Node 服务端。
- 服务端可用 `BOBOZAN_CFR_TABLE` 指定其他策略表路径；浏览器可用 `window.BOBOZAN_CFR_URL` 指定 URL。
- 当前表约 12 MB / 50,493 条，浏览器加载需要一点时间，加载前 AI 会走回退策略。
