# rules/ — 规则检测与回归数据

这里放**规则检测/回归**用的数据与说明，不放训练数据。

- 规则测试：`test/engine.test.js`、`test/advanced.test.js`、`test/rule-update.test.js`
- 规则数据应描述“输入动作 → 期望结算”，例如速度顺序、同速抵消、封闭/结界、反弹核弹/重锤。
- 不要从这里引用 `training/` 的案例；规则测试必须能在没有训练数据时独立通过。
