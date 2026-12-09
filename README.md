# 波波攒 · MVP 0.4

一个零依赖的波波攒网页对战原型。支持 **2–8 人联机房间 / 同屏混战**；新版页面把玩家围成一圈，攒/HP 两种显示模式（首页可切换），并支持鼠标点头像选目标、悬浮看历史、管理员多控与随时保存。

## 运行

### 方式一：直接打开

双击 `index.html`。所有脚本都是本地文件，不需要联网。

### 方式二：本地服务器（推荐）

需要 Node.js 18+：

```powershell
cd ver26.11.08
node server.js
```

然后打开 <http://localhost:5173>（单机）或 <http://localhost:5173/online.html>（联机房间）。
`server.js` 同时提供静态页面和 WebSocket 房间服务；`serve.js` 仅供纯静态单机使用。
服务器会打印局域网地址，同一 Wi-Fi 下的设备用 `http://<本机IP>:5173/online.html` 访问并联机。

### 跑规则测试

```powershell
cd ver26.11.09
npm install            # 首次：安装 jsdom / playwright 等开发依赖
npm test               # 全部 158 条
npm run test:ui        # 只跑 jsdom 联机交互测试
```

也可以直接：

```powershell
node --test test/engine.test.js test/ai.test.js test/advanced.test.js test/multiplayer.test.js test/mcts.test.js test/personality.test.js test/personality-advanced.test.js test/rooms.test.js test/rule-update.test.js test/weighted.test.js test/table.test.js test/ui-dom.test.js
```

### 开发循环与调试

```powershell
npm run dev                         # 语法检查 → 158 条测试 → 重启 5173 → 健康检查
tools\dev.cmd -Seed 12345 -Log      # 带随机种子和日志启动
node tools/e2e-admin.mjs            # Playwright 真浏览器管理员模式 E2E（13 项）
```

- `--log`：WebSocket 收发写入 `logs/ws.log`（JSONL，已脱敏 password/token）。
- `--seed 12345`：固定随机序列，名字池 / AI / CFR 采样可复现。
- `tools/dev.ps1` 会写 `.server.pid`，只停自己启动的服务。

当前 162 条 Node 用例覆盖：攒/十攒/无限攒、破绽、防御/反弹/遁地/波/高防/希望人没事、点/刀/枪/火球、海啸/重锤/摄神/核弹、自爆、吸（吸点、吸枪、吸攒、自爆传递）、同速抵消、三人双枪、刀伤延迟、高级技能速度与免疫关系、多人 AI、回合上限、联机房间流程/断线托管、管理员角色系统、78 名字池、AI 人格/贝叶斯/Level-k/CFR，以及 jsdom 下的管理员右键 / Shift+左键 / SUPER 序列 / 创建加入 tab / 观看模式 / 复盘交互。另有 20 项 Playwright 真浏览器 E2E。

2 人网页 AI 默认 `setLevel("table")`，通过 `js/ai/table.js` 读取 `training/models/cfr_strategy_full.json`：
本地页面异步 fetch 策略表，联机服务端 Node 进程首次使用时同步读取；状态不在表中、人数不是 2、或表未加载时自动回退到原 `hard` 策略。

`npm test` 验证游戏和联机功能。训练评估脚本和 `npm run test:training` 需要另行准备与当前规则配套的 `training/tabular_cfr_full.js`。仓库原有的 Python 训练器和旧策略表仍可供查阅。当前查表模式需要与所选玩法匹配的新表，可在单机页面手动导入。

## 已实装范围

| 类别 | 操作 |
| --- | --- |
| 攒类 | 攒、十攒、无限攒 |
| 攻击 | 点、刀、枪、火球、海啸、重锤、摄神、核弹 |
| 防御 | 防御、反弹、遁地、高防、波、希望人没事 |
| 特殊 | 吸、自爆、无行动 |

## ver26.11.16 平衡性修正

- 海啸归类为**精神攻击**；封闭、结界可以挡，防御/反弹/遁地/高防不挡。
- 新增「封闭」（1 攒）：挡精神攻击（摄神、海啸）/破绽，每次精神判定 +1 攒；不能吸，也不挡物理。
- 新增「结界」（4 攒）：1 回合无敌，挡任何攻击/debuff（不阻止自己主动自爆）。
- 反弹现在可以反弹核弹/重锤：攻击者受原伤害，反弹者依然死亡；其他目标照常。
- 希望人没事：摄神被取消，不反噬。
- 摄神与重锤同速；海啸与火球同速。
  - 摄神 vs 重锤：摄神使用者 0 伤害，重锤使用者受 4，其他玩家吃两次判定。
  - 海啸 vs 火球（火球指向海啸使用者）：海啸使用者 0 伤害，火球使用者受 3；不指向则正常结算。
- 技能选择页：攒类 / 攻击类·物理 / 攻击类·精神 / 防御类（物理/精神/全能）/ 功能类，共五行。
- 规则检测数据放 `rules/`，训练/评估数据放 `training/`；k-NN 覆盖、联盟、终局规则、五类人格已移除或占位。
- 名次效用：线性 g(r) = (n-r)/(n-1)，并列名次取占用位置平均；冠军 +1，垫底 -1。

详细规则见 `xjy2020's Workshop/策略调试/波波攒 介绍（ver AI修正）.txt`。

## 关键规则实现

- 每回合双方同时秘密出招，再按速度结算：
  `防御/自爆声明 → 刀 → 吸（自爆）→ 吸（改道）→ 自爆 → 核弹 → 摄神 → 重锤 → 海啸 → 火球 → 枪 → 点 → 吸（攒）→ 攒`
- 初始 6 点血、0 个攒。
- 破绽期间只能自爆或无行动；后置破绽从下一回合开始生效，可叠加。
- 刀造成的致命伤延迟到自爆轮确认，因此被刀砍倒的人仍可能完成吸或自爆；但在自爆轮确认死亡后，后续攻击会被沉默。
- 自爆对相邻玩家各 3 点，双人局只打对手 3 点；自爆可以沿“吸”链传递。
- 多人吸同一个攒类：每人获得“总数 ÷ 人数，向上取整”。
- 多人吸同一发枪/火球：每个人承受原伤害，不均分。
- 吸点会反噬 12 点；吸走攒类时，吸的人获得资源但不受破绽，破绽仍由原使用者承担（后置）。
- 高级技能：海啸只被攒类挡；重锤被高防/遁地挡；摄神被希望人没事全场挡，且有无限攒时改为清 Buff；核弹被遁地挡。四者都不能被吸。
- 高级技能伤害按“本回合开始时敌人数量”切换：敌人 ≥2 为群体形式，只剩 1 名为单体形式。双人局恒为单体。
  - 海啸 群体 6 / 单体 12；重锤 群体 15 / 单体 21；摄神 群体 18 / 单体 24；核弹 群体 27 / 单体 36。
- 同速攻击抵消：**刀是唯一不能相抵的技能**。除刀以外，同一速度轮内两发单体攻击互相指向对方时直接抵消，双方都不受伤；多人局中，多发群体攻击对彼此不产生效果，但仍会命中其他在场玩家（双人局因此表现为两发攻击直接抵消）。
- 同一速度倒下的玩家视为平局；后倒下的人排名更高。

## 当前简化与假设

这些是实现时为了“先能完整判定胜负”做的收束，后续可以按你的规则继续收紧：

1. **吸的复杂染色链暂未展开**。当前处理“吸”的直接目标；A 吸 B、B 吸 C 时，A 不会继续吸到 C 的操作。自爆传递是例外，已按示例实现。
2. **吸点反噬视为不可防御**。12 点直接结算，不再走防御/反弹。
3. **自爆的相邻 3 点伤害不可防御**。防御类只按原规则挡点/枪/火球/刀。
4. **多人吸同一发枪/火球时，每个吸的使用者都承受原伤害**。这是对“伤害保留原值、不会被均分”的一种解释。
5. **无限攒是永久 buff**。吸走无限攒会让吸的使用者获得无限攒，且不受破绽；但原使用者仍承担后置 3 回合破绽。
6. **双枪只在 3 人以上可用**，消耗 2 个攒，对两个目标各 6 点。
7. **群体/单体形式按“本回合开始时敌人数量”判定**，而不是按结算瞬间：海啸/重锤/摄神/核弹先计算再出手。双人局恒为单体。
8. **摄神的清 Buff 按目标逐个处理**：有无限攒的目标清 Buff、不赋破绽；没有正向 Buff 的目标赋后置破绽。2 人局下与“整队清除”没有区别。
9. **希望人没事需要使用者在该生效轮仍存活**：如果使用者在自爆轮已倒下，摄神不再被全场抵御（与“死亡后操作被沉默”一致）。
10. **游戏结束条件**：只剩 1 人或全员倒下时结束；全员同速倒下为平局，不同速度倒下则后倒下者获胜。

## 文件结构

```
ver26.11.09/
├─ package.json            开发依赖与 npm 脚本（运行时仍零依赖）
├─ index.html              单机/同屏页面
├─ online.html             联机房间页面
├─ css/style.css           样式
├─ js/engine.js            纯规则引擎（浏览器 + Node，支持 2–N 人）
├─ js/ai.js                AI 入口 / 难度与多人路由
├─ js/ai/heuristic.js      策略 A：启发式权重（双人）
├─ js/ai/search.js         策略 B：两层前瞻搜索（双人默认）
├─ js/ai/multiplayer.js    策略 D：多人混战（快速兜底）
├─ js/ai/mcts.js           策略 E：多人 MCTS（>4 人默认）
├─ js/ai/personality.js    人格占位 + 名次感知
├─ js/ai/beliefs.js        贝叶斯人格信念（后验更新）
├─ js/ai/levelk.js         Level-k 嵌套推理（L1/L2）
├─ js/ai/cfr.js            局部矩阵 CFR 近似纳什混合策略
├─ js/ai/weighted.js       纯权重随机策略（自博弈数据生成）
├─ js/ai/table.js          训练策略表加载/查询（2 人，缺失状态自动回退）
├─ tools/export-game-schema.js 导出双人基础规则 schema（Python 接口）
├─ training/CFR-v3.exe 双人训练与查询窗口
├─ training/tabular_cfr_full.py Python Tabular CFR（2 人完整规则）
├─ tools/export-game-schema-full.js 导出完整 2 人规则 schema
├─ training/outputs/ 自训练策略表
├─ training/models/game_schema_full.json 完整规则 schema
├─ js/ui.js                单机/同屏交互（2–4 人）
├─ js/hotkeys.js           键盘快捷键（技能字母键、目标数字键、Enter 确认）
├─ js/replay.js            对局复盘（快照回放 / 自动播放 / 上传 JSON）
├─ js/board-circle.js      新版圆形棋盘（攒/HP 两种显示、悬浮历史、点头像选目标）
├─ js/online.js            联机客户端（WebSocket）
├─ js/server/ws.js         手写极简 WebSocket 服务端
├─ js/server/rooms.js      房间逻辑（可单测）
├─ js/server/random.js     可复现随机种子（mulberry32）
├─ js/data/names.js        78 个英文名字池（机器随机名字）
├─ test/engine.test.js     基础规则测试
├─ test/advanced.test.js   高级技能测试
├─ test/ai.test.js         AI 利己性测试
├─ test/multiplayer.test.js 多人 AI 测试
├─ test/mcts.test.js       MCTS 测试
├─ test/personality.test.js 人格测试
├─ test/personality-advanced.test.js Level-k / CFR 测试
├─ test/rooms.test.js      联机房间流程测试
├─ test/rule-update.test.js 新技能 / 速度 / 反弹 / 封闭结界测试
├─ test/ui-dom.test.js     jsdom 联机 UI 交互测试
├─ test/fixtures/replay-sample.json 复盘 E2E 示例存档
├─ training/cases.json     离线采集的案例库（仅评估/训练）
├─ training/cases-data.js  浏览器端案例数据（已不进入在线决策）
├─ rules/                  规则检测/回归数据约定
├─ training/               训练/评估数据约定
├─ tools/collect-cases.js  自对弈 + 教师标注的案例采集器
├─ tools/selfplay.js       AI 自我对局评测
├─ tools/dev.ps1           一键开发循环（语法 / 测试 / 重启 / 健康检查）
├─ tools/dev.cmd           dev.ps1 的 Windows 启动器
├─ tools/e2e-admin.mjs     Playwright 管理员模式 E2E
├─ logs/ws.log             --log 时的 WebSocket 日志（运行时生成）
├─ 接口说明.md              监督学习接口（草案）
├─ 策略算法综述.md          机器策略算法综述
├─ server.js               静态服务器 + WebSocket 房间服务
├─ serve.js                纯静态服务器（单机用）
└─ README.md
```

> **代码组织约定（长期记忆）**：按职责分文件存放，不要把不同功能的代码块随意堆在一起。
> 规则只放 `js/engine.js`；联机传输只放 `js/server/ws.js`；房间 / 管理员状态放 `js/server/rooms.js`；
> 联机 UI 放 `js/online.js`；单机 UI 放 `js/ui.js`；AI 策略按文件拆到 `js/ai/`；纯数据放 `js/data/`；
> 新功能优先新增独立文件，再通过清晰的接口接入，避免在已有大文件里继续混写。

## 联机房间

- 入口：`http://localhost:5173/online.html`
- 流程：连接页分为「创建房间 / 加入房间」两个 tab。创建页可填昵称、房间号（不填随机）、可选密码；加入页填昵称、房间号、密码（没有可留空）→ 房主用「＋机器 / ＋玩家」添加座位（当前上限 8 个）→ 房主开始。
- 人数是可变的：房主加几个座位就是几人局，可以是“1 人 + 2 机器”“3 人”“2 人 + 1 机器”等任意组合。当前支持 2–8 人；要再扩，改 `js/server/rooms.js` 的 `MAX_SLOTS` 和 CSS 的 `arena-N` 布局即可（引擎本身支持 N 人）。
- **房间密码**：创建时可留空，也可以设置；加入时必须填写正确密码。
- 服务端权威结算：客户端只提交动作、渲染快照，不本地结算；AI 座位由服务器控制。
- **8 人局**：座位上限 8；≥3 人时按 CFR / MCTS 路由。玩家阵亡后不再阻塞结算；**所有真人阵亡但仍有观众在线时会暂停**，由观众点「下一回合」或按 Enter 逐回合观看 AI 对局；观众也可以点旁边的「退出观战」离开，房主则显示为「强制结束本局」。完全没有观众时才自动快速推进。
- **断线重连**：游戏中断线后，座位先由 AI 托管；客户端会自动用 token 重连（最多 6 次），回到原座位继续。token 存在 `sessionStorage`，所以同一标签页刷新后也能自动回到原座位。大厅里断线会释放座位（需要重新加入）。
- 回合超时 90 秒自动按“无行动”处理；第 25 回合结算后，仍存活的多人并列第一。标准模式攒上限 25，肉搏模式 6。
- **阵亡显示**：已阵亡玩家排在玩家序列末尾，声明轮显示“已阵亡”，不再出现“无行动”。
- **键盘快捷键**：技能用字母键（按钮上标注），目标用数字键，Enter 确认/继续，Esc 取消选择。创建/加入页的输入框按 Enter 可直接提交；回合揭晓、结束页、管理员弹窗也支持 Enter。
- **新版圆形棋盘**：首页可切换「经典 / 圆形」；攒和 HP 可选「图标+数字 / 一颗颗」；鼠标悬浮头像看最近出招；选技能后点头像即可指定目标。
- **管理员模式（ver26.11.09 重写）**：右上角开关；开启后房主自动成为「管理」类，头像显示角色环（蓝=管理 / 淡红=玩家 / 绿=机器）。
  - 2×2 开关：「可修改攒&HP」「可修改技能」可分别关闭。
  - Shift+左键头像：管理 ↔ 机器切换；玩家角色先做在线检验，在线时弹「无法切换」，超级管理员可选择「仍要接管」。
  - 右键头像：修改攒 / HP（−1 / +1 / 直接输入）；仅「管理」类可打开技能小窗，技能按攒类 / 攻击类 / 防御类 / 其它类四行排列，悬浮约 0.5 秒显示说明。
  - 依次按 S U P E R 进入超级管理员，本局结束后自动退出。
  - 左键头像不再弹「接管」，只用于选目标或切换当前管理座位。
- **机器名字系统**：`js/data/names.js` 内置 78 个英文名（26 字母 × 男/女/中性，来自 `xjy2020's Workshop/78_english_names.xlsx`）；大厅机器座位旁有「⭯」按钮可随机名字，右键机器头像也可随机。
- **结束页按钮**：房主可「房主重开 / 关闭房间」，所有人都有「离开房间 / 保存对局」；重连后的房主也会被重新识别为房主（`round_state` / `gameover` 都带 `isOwner`），不会再出现只剩「保存」的尴尬。
- **随时保存**：房间成员（无需管理员）都可以在对局中或结束后把当前快照保存到 `saves/日期_时间.json`；单机/同屏模式顶栏的「保存」会把对局下载为 JSON 文件。新版存档额外包含 `initialPlayers` / `snapshots` / `history`，用于精确复盘。房主还可以点「结束」直接按当前排名结束本局，或点「关闭房间」把所有人移出房间。
- **复盘**：对局结束后，结束页有「复盘」按钮；连接页也有「上传复盘」。支持上一回合 / 播放暂停 / 下一回合 / 进度条 / 慢中快三档速度。只支持 ver26.11.09 之后的新存档（旧存档缺少快照）。
- 消息：`create` / `join` / `reconnect` / `add_slot` / `remove_slot` / `start` / `move` / `next_round` / `leave` / `restart`；
  服务端回 `room_state` / `game_started` / `round_state` / `move_received` / `player_left` / `player_reconnected` / `gameover` / `room_closed` / `error`。
- 零外部依赖：WebSocket 由 `js/server/ws.js` 手写实现。
- 目前是**本机/局域网**联机；公网需要部署到有公网 IP 的服务器，或做端口转发。

### 公网部署需要换语言吗？

不需要。现在这套 **Node.js + WebSocket** 就可以直接上公网；换语言不是必需项。

网站的基本机制：

```
浏览器（HTML/CSS/JS）
  ├─ HTTP 请求 → 拿页面/脚本/样式
  └─ WebSocket → 和服务器保持长连接，双向收发 JSON
服务器（Node.js）
  ├─ 静态文件（index.html / online.html / js / css）
  ├─ 房间状态（内存 Map）
  └─ 调用 engine.js 做权威结算
```

公网开放真正要准备的是“服务器放在哪里、怎么被访问”，不是换语言：

1. **一台有公网 IP 的服务器**（云主机/VPS），把 `ver26.11.08` 传上去；
2. `node server.js` 常驻运行（用 systemd / pm2 守护，避免 SSH 断开就停）；
3. **域名 + HTTPS**：用 Nginx/Caddy 反向代理到 `localhost:5173`，并配置 TLS 证书（Let's Encrypt）；
4. 反向代理要允许 WebSocket 升级（Nginx 的 `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";`）；
5. 防火墙只开放 80/443，Node 端口只监听本机（`HOST=127.0.0.1`）；
6. 客户端会自动把 `ws://` 换成 `wss://`（代码里按 `location.protocol` 判断），不用改；
7. 房间数据现在在**单个 Node 进程内存里**，所以先跑单进程；以后要横向扩容，再把房间状态挪到 Redis/数据库，或者用粘性会话。

换 Java/Python/Go 也能做，但那是“重写”，不是“上公网”的必要条件。以目前的规模，Node 的并发和 WebSocket 完全够用。

### 目前不适合直接公网开放的点

- 房间状态在内存：进程重启会丢房间；
- 没做频率限制/防刷房间；
- 密码是明文存在内存里（局域网够用，公网建议改成哈希或 OAuth）；
- 没有 TLS 时不要用真实密码。

AI 已经按功能拆分，互不干扰：

- `js/ai/heuristic.js`：权重打分，快、可解释，适合做“普通”难度或搜索的对手模型。
- `js/ai/search.js`：两层 expectimax。枚举双方前 6 个候选，用真实引擎模拟“本回合 + 下一回合”，再按局面价值选择；默认用于双人对局。
- `js/ai/mcts.js`：多人 MCTS。根节点展开“操作 × 目标”候选，用 UCB1 选择；每次迭代用启发式随机模拟对手，再 rollout 若干回合，按胜负/局面价值回传。默认用于 >4 人；对 8 人局有较低迭代数，保证速度。
- `js/ai/multiplayer.js`：多人混战的快速策略。目标选“能打死的残血 → 最大威胁”，一层枚举所有对手的 top2 动作；作为 MCTS 不可用时的兜底。
- `js/ai/personality.js`：人格占位。五类人格已移除，当前只有「默认」；名次感知改为 docx 的线性 g(r) + 并列取平均（冠军 +1，垫底 -1，平局按平均名次）。等多维 0–100 性格设计完成后再替换。
- `js/ai/beliefs.js`：贝叶斯信念的兼容层。当前只有默认类型，实际不再区分人格；保留接口供未来连续性格后验使用。
- `js/ai/levelk.js`：Level-k 嵌套推理。L0 = 启发式分布，L1 = 对 L0 的最优回应，L2 = 假设对手都是 L1 的最优回应；人数多时自动退回 L1。当前未接入默认路由。
- `js/ai/cfr.js`：局部矩阵 CFR。把本回合抽成“我的前 5 个候选 × 对手联合候选”的零和矩阵，用 CFR 迭代求近似纳什混合策略，再按概率采样出招，降低被读死的概率。
- `js/ai/weighted.js`：纯权重随机。对**全部合法技能**按启发式/多人权重采样，不取 top-k、不取最大、不做反协调；用于自博弈数据生成，`setLevel("selfplay")` 启用。
- `js/ai/cases.js`：案例库（仅精确查表）。k-NN 策略覆盖已移除；案例数据放在 `training/`，只用于评估/未来学习，不再直接决定出招。
- `js/ai.js`：统一入口，导出 `choose` / `best` / `setLevel("easy"|"normal"|"hard"|"expert"|"selfplay")`；2 人走双人搜索，3–4 人默认走 CFR，>4 人走 MCTS，`expert` 对 3 人以上强制 CFR，`selfplay` 使用纯权重随机。所有引擎的根候选都放开为全部合法技能。
- `js/ai.js`：统一入口，导出 `choose` / `best` / `setLevel("easy"|"normal"|"hard"|"expert"|"selfplay")`；2 人走双人搜索，3–4 人默认走 CFR，>4 人走 MCTS，`expert` 对 3 人以上强制 CFR，`selfplay` 使用纯权重随机。所有引擎的根候选都放开为全部合法技能。

### 案例如何积累到几百上千条

`tools/collect-cases.js` 实现了“自对弈 + 教师蒸馏”的离线采集：

1. 快速自对弈若干局，记录每个回合“选择阶段”的所有存活角色局面；
2. 只保留 ≤3 人的残局/关键局面；
3. 用高预算教师重新标注最佳动作：双人搜索 → CFR；
4. 按特征向量去重、多数投票，写入 `training/cases.json`，同时生成 `training/cases-data.js`（仅评估/未来学习，不进入在线决策）。

关键技巧是**随机化开局**（`-random`：随机 HP / 攒 / 破绽 / 无限攒 / 人格），否则 AI 对局高度同质化，几十局后局面就饱和了。实测：

```powershell
node tools/collect-cases.js -games 300 -players 3 -random
# 采集器内部使用 setLevel("selfplay")：按全部合法技能的权重随机，保证自博弈多样性
# 专家示例 1 + 采集 1293 = 1294 条案例
```

想更多就继续跑 2 人 / 4 人、不同随机种子，或从 `saves/*.json` 复用历史局面。服务端默认 `BOBOZAN_CASES=1` 自动载入 `training/cases.json`；测试进程不自动载入，避免干扰。规则检测与训练数据分别放在 `rules/`、`training/`。

导出可读案例（供人工检查/策略调试）：

```powershell
node tools/export-cases-md.js
# 输出：xjy2020's Workshop/策略调试/案例库_cases.md
```

当前默认 `hard`：双人用两层搜索，3–4 人用 CFR，>4 人用 MCTS；第 20 回合后改用快速多人策略兜底，避免互刷局把搜索拖慢。双人搜索在 Node 里跑 50 局“搜索 vs 旧启发式”，搜索胜 49 局；平均约 3 回合结束。搜索的对手模型 = 启发式先验 + 对手最近 6 回合的动作统计：如果玩家连续吸/攒而不进攻，AI 会降低“对手马上枪我”的估计，不再一直空防。

根节点采用**期望值 + 最坏情况混合**：最终分数 = 期望值 × 80% + “对手挑最克制我这一手时”的得分 × 20%。这样既不会因为对手大概率怂就忽视他憋大招，也不会因为一个低概率的最坏分支就完全不敢进攻。接近必胜（期望 ≥800）的动作不做最坏情况惩罚，避免该赢不赢。

另外还有三件事降低“被读死”的概率：

- 对手最近动作会提高对应操作的权重（例如你连续攒，它会更预期你继续攒）；
- 防御在对手 3 攒以上会降价（防御挡不住海啸），自己 0 攒时也不再鼓励反复空防；
- 非必胜局面有 15% 概率在 top3 安全动作中加权随机，不再“必定出某一手”。

### 已知弱点

- **第一回合没有历史**，只能按先验猜。纯“开局吸”仍会大概率吃到电脑的攒；但从第二回合起它会根据你的行为调整。
- **同时出招的隐藏信息**决定了不存在必胜策略。如果你故意攒到 4 攒再出重锤，而 AI 判断你更可能出枪/火球，它仍可能被偷；这是猜拳性质，不是单纯的计算错误。
- 已加入**最坏情况混合**（期望 80% + 最坏 20%）降低被针对的概率；但要完全解决隐藏信息博弈，还需要混合策略/对手人格建模，详见 `策略算法综述.md`。

### 案例库（监督学习接口）怎么用

案例格式：

```js
{
  feature: {
    myHp: 6, oppHp: 6, myZan: 0, oppZan: 1,
    myInfinity: 0, oppInfinity: 0, myFlaw: 0, oppFlaw: 0
  },
  action: { type: "absorb", target: "opp" }
}
```

- `feature` 的 8 个字段必须与当前局面完全相等才会命中；`target: "opp"` 会自动指向唯一的对手。
- 命中时直接返回 `action`，覆盖搜索；未命中或操作不合法时返回 `null`，回退到搜索。
- 后加入的案例优先，方便覆盖旧判断。

在代码里加：

```js
BoBoZanAI.strategies.cases.add({
  feature: { myHp: 6, oppHp: 6, myZan: 0, oppZan: 1,
             myInfinity: 0, oppInfinity: 0, myFlaw: 0, oppFlaw: 0 },
  action: { type: "absorb", target: "opp" }
});
```

批量载入 / 清空：

```js
BoBoZanAI.strategies.cases.load([...]);
BoBoZanAI.strategies.cases.clear();
```

`js/ai/cases.js` 里已经内置了你给的那条示例（玩家吸、电脑攒之后，玩家 1 攒/电脑 0 攒时，电脑吸十攒），默认生效。想先观察纯搜索的行为，可以在控制台执行 `BoBoZanAI.strategies.cases.clear()`，刷新页面后恢复默认。

### AI 优化方向

1. **搜索 / MCTS（已落地）**：双人用两层 expectimax；≥3 人用根动作 MCTS。再往上可以做完整联合动作 MCTS、CFR、更深 rollout。
2. **监督学习（接口已留）**：`js/ai/cases.js` 预留“局面 → 最佳操作”的案例格式，命中时直接覆盖搜索。适合把你们和朋友的判断灌进去，校正 AI 的偏好（例如“能枪杀就不浪费重锤”）。
3. **自训练（评测工具已落地）**：`tools/selfplay.js` 可批量跑自我对局，先量化改动；下一步可以在它上面做权重随机搜索 / 进化策略，用胜率自动调 `heuristic` 的参数。

评测命令：

```powershell
node tools/selfplay.js 100
node tools/selfplay.js 100 search heuristic
```

`js/engine.js` 不依赖 DOM，可以直接被未来的 Node 联机服务器复用。联机模式的基本思路是：

1. 服务器维护唯一的 `game` 状态；
2. 各客户端只提交自己的动作，不本地结算；
3. 服务器在所有人提交后调用 `resolveRound`，把公开状态和历史广播给所有人；
4. 客户端只负责渲染和秘密选择，天然避免“偷看对手操作”。

## 下一步

- [ ] 重写监督学习接口以支持多人（见 `接口说明.md` 第 6 节）。
- [ ] 收集“局面 → 最佳操作”的人类案例，填入 `js/ai/cases.js`，作为搜索的校正层。
- [ ] 自训练脚本：用现有引擎跑大量自我对局，调 `heuristic` 的权重或搜索参数（可离线跑）。
- [x] 多人 MCTS。
- [x] AI 人格占位（五类人格已移除，待多维 0–100 性格设计）。
- [x] 人格信念更新（贝叶斯）与 Level-k 推理（见 `策略算法综述.md` 第 10 节）。
- [x] 联盟/终局规则已移除；名次效用改为线性 g(r) + 并列平均。
- [x] CFR 局部矩阵近似纳什混合策略。
- [ ] 把 AI 难度选择接到开始界面（easy / normal / hard / expert）。
- [x] 联机断线重连：刷新后凭 token 回到原座位。
- [x] 房间密码。
- [x] 键盘快捷键。
- [x] 阵亡显示（死亡排在末位）。
- [x] 管理员测试模式 + 对局保存。
- [x] 新版圆形棋盘 / 攒HP显示模式 / 点头像选目标 / 悬浮看历史。
- [x] 管理员同时接管多个座位 / 随时保存。
- [ ] 观战位 / 房主踢人。
- [ ] 公网部署：Nginx/Caddy 反代 WSS、进程守护、房间清理。
- [ ] 联机移动端布局与“出招倒计时”提示。
- [ ] 音效、动画、移动端适配打磨。
