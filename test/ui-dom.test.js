"use strict";

/*
 * 联机 UI 的 jsdom 交互测试。
 * 目标：不依赖真实浏览器，覆盖管理员模式的右键、Shift+左键、SUPER 序列、
 * 技能小窗、修改开关等纯前端行为。
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), "utf8");
}

function makeClient() {
  const dom = new JSDOM(read("online.html"), {
    url: "http://localhost:5173/online.html",
    runScripts: "outside-only",
    pretendToBeVisual: true
  });
  const window = dom.window;
  const document = window.document;
  const sent = [];

  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.sent = [];
      FakeWebSocket.last = this;
      window.setTimeout(() => {
        this.readyState = 1;
        if (this.onopen) this.onopen();
      }, 0);
    }
    send(data) {
      const obj = JSON.parse(data);
      this.sent.push(obj);
      sent.push(obj);
    }
    close() {
      this.readyState = 3;
      if (this.onclose) this.onclose();
    }
    receive(obj) {
      if (this.onmessage) this.onmessage({ data: JSON.stringify(obj) });
    }
  }
  FakeWebSocket.OPEN = 1;

  window.WebSocket = FakeWebSocket;
  window.scrollTo = function () {};
  window.confirm = function () { return true; };
  window.alert = function () {};

  ["js/engine.js", "js/board-circle.js", "js/settings-ui.js", "js/skill-tooltip.js", "js/hotkeys.js", "js/replay.js", "js/online.js"].forEach(function (file) {
    window.eval(read(file));
  });

  return { dom: dom, window: window, document: document, sent: sent, socket: FakeWebSocket.last, FakeWebSocket: FakeWebSocket };
}

function makeSingleClient() {
  const dom = new JSDOM(read("index.html"), {
    url: "http://localhost:5173/index.html",
    runScripts: "outside-only",
    pretendToBeVisual: true
  });
  const window = dom.window;
  window.scrollTo = function () {};
  window.fetch = function () { return Promise.reject(new Error("offline test")); };
  [
    "js/engine.js",
    "js/ai/personality.js",
    "js/ai/heuristic.js",
    "js/ai/multiplayer.js",
    "js/ai/search.js",
    "js/ai/beliefs.js",
    "js/ai/mcts.js",
    "js/ai/levelk.js",
    "js/ai/cfr.js",
    "js/ai/weighted.js",
    "js/ai/cases.js",
    "js/ai/table.js",
    "js/ai.js",
    "js/board-circle.js",
    "js/settings-ui.js",
    "js/skill-tooltip.js",
    "js/hotkeys.js",
    "js/replay.js",
    "js/ui.js"
  ].forEach(function (file) { window.eval(read(file)); });
  return { dom: dom, window: window, document: window.document };
}

function flush() {
  return new Promise(function (resolve) { setTimeout(resolve, 0); });
}

function roomState(overrides) {
  return Object.assign({
    type: "room_state",
    code: "TEST",
    started: false,
    isOwner: true,
    seat: 0,
    token: "tok",
    hasPassword: false,
    adminMode: false,
    adminSuper: false,
    modifyHp: true,
    modifySkill: true,
    adminSeats: [],
    roles: ["player"],
    slots: [
      { id: "s0", type: "player", role: "player", name: "房主", taken: true, connected: true }
    ]
  }, overrides || {});
}

function roundState(overrides) {
  return Object.assign({
    type: "round_state",
    round: 1,
    maxRounds: 60,
    seat: 0,
    gameover: false,
    adminMode: true,
    adminSuper: false,
    modifyHp: true,
    modifySkill: true,
    adminSeats: [],
    submittedSeats: [],
    lastRound: null,
    roles: ["manager", "machine"],
    players: [
      {
        id: "p1", name: "房主", hp: 6, zan: 0, infinity: false,
        flaw: 0, pendingFlaw: 0, alive: true,
        role: "manager", connected: true, isAI: false
      },
      {
        id: "p2", name: "James", hp: 6, zan: 0, infinity: false,
        flaw: 0, pendingFlaw: 0, alive: true,
        role: "machine", connected: true, isAI: true
      }
    ]
  }, overrides || {});
}

function start(c, overrides) {
  c.socket.receive(roomState());
  c.socket.receive({ type: "game_started", players: [], maxRounds: 60 });
  c.socket.receive(roundState(overrides));
}

function avatar(document, seat) {
  const cards = document.querySelectorAll("#onlineArena .player-card");
  const card = cards[seat];
  assert.ok(card, "缺少座位 " + seat + " 的卡片");
  const node = card.querySelector(".avatar");
  assert.ok(node, "缺少座位 " + seat + " 的头像");
  return node;
}

function fire(window, node, type, extra) {
  node.dispatchEvent(new window.MouseEvent(type, Object.assign({
    bubbles: true,
    cancelable: true,
    clientX: 120,
    clientY: 120
  }, extra || {})));
}

function clearMenus(document) {
  ["adminContextMenu", "adminSkillPicker"].forEach(function (id) {
    const node = document.getElementById(id);
    if (node) node.remove();
  });
  document.getElementById("adminDialog").hidden = true;
}

test("页面设置：首次进入弹出，保存主题、设备与技能显示方式", async function () {
  const c = makeClient();
  await flush();

  const overlay = c.document.getElementById("settingsOverlay");
  assert.ok(overlay, "应生成页面设置弹窗");
  assert.equal(overlay.hidden, false, "首次进入应直接显示设置");

  c.document.querySelector('#settingsOverlay [data-setting="theme"][data-value="peiyang"]').click();
  assert.equal(c.document.documentElement.dataset.theme, "peiyang", "点击蓝色应即时预览");
  c.document.querySelector('#settingsOverlay [data-setting="deviceMode"][data-value="mobile"]').click();
  c.document.querySelector('#settingsOverlay [data-setting="ruleset"][data-value="melee"]').click();
  const temperature = c.document.getElementById("settingsCfrTemperature");
  temperature.value = "2.2";
  temperature.dispatchEvent(new c.window.Event("input", { bubbles: true }));
  assert.equal(c.document.querySelector('#settingsOverlay [data-setting="skillDisplay"]'), null,
    "技能介绍开关应从设置中移除");
  c.document.getElementById("settingsSaveBtn").click();

  assert.equal(c.document.documentElement.dataset.theme, "peiyang");
  assert.equal(c.document.documentElement.dataset.device, "mobile");
  assert.equal(c.document.documentElement.dataset.skillDisplay, "compact");
  assert.equal(overlay.hidden, true, "保存后应关闭设置");

  const saved = JSON.parse(c.window.localStorage.getItem("bobozan_ui"));
  assert.equal(saved.theme, "peiyang");
  assert.equal(saved.deviceMode, "mobile");
  assert.equal(saved.ruleset, "melee");
  assert.equal(saved.cfrTemperature, 2.2);
  assert.equal(saved.skillDisplay, "compact");

  c.dom.window.close();
});

test("单机开局：技能列表正常渲染，不因目标候选计算报错", async function () {
  const c = makeSingleClient();
  await flush();
  c.document.getElementById("settingsCloseBtn").click();
  c.document.querySelector('[data-mode="ai3"]').click();
  await new Promise(function (resolve) { setTimeout(resolve, 20); });

  assert.equal(c.document.getElementById("gameScreen").hidden, false);
  assert.ok(c.document.querySelectorAll("#actionGrid .action-card").length > 10,
    "单机开局后应渲染全部技能卡");

  c.dom.window.close();
});

test("单机开局：设置里的规则模式传入规则引擎", async function () {
  const c = makeSingleClient();
  await flush();
  c.document.querySelector('[data-setting="ruleset"][data-value="melee"]').click();
  c.document.getElementById("settingsSaveBtn").click();

  let captured = null;
  const original = c.window.BoBoZan.createGame;
  c.window.BoBoZan.createGame = function (config) {
    captured = config;
    return original(config);
  };
  c.document.querySelector('[data-mode="ai"]').click();
  await new Promise(function (resolve) { setTimeout(resolve, 20); });
  assert.equal(captured.ruleset, "melee");

  c.dom.window.close();
});

test("快捷键：全部唯一，并且技能必须配合 Shift", async function () {
  const c = makeClient();
  await flush();
  const hotkeys = c.window.BoBoZanHotkeys;
  const keys = Object.values(hotkeys.actionKeys);

  assert.equal(new Set(keys).size, keys.length, "每个技能应有唯一字母");
  assert.equal(hotkeys.shortcutFor("zan"), "⇧Z");
  assert.equal(hotkeys.keyFor("buyFist"), "G");
  assert.equal(hotkeys.keyFor("chargeFist"), "X");
  assert.equal(hotkeys.keyFor("punch"), "P");
  assert.equal(hotkeys.keyFor("taunt"), "T");

  const zan = {
    type: "zan",
    dual: false,
    disabled: false
  };
  assert.equal(hotkeys.actionByKey([zan], "z", "", { shiftKey: false }), null);
  assert.equal(hotkeys.actionByKey([zan], "z", "", { shiftKey: true }), zan);

  const disabled = { type: "qiang", dual: false, disabled: true };
  assert.equal(hotkeys.actionByKey([disabled], "q", "", { shiftKey: true }), disabled,
    "不可用技能也应能通过快捷键进入技术性爆炸警戒态");
  assert.equal(hotkeys.targetIndexFromEvent({ key: "!", code: "Digit2" }), 2,
    "Shift+数字应通过物理按键识别目标序号");

  c.dom.window.close();
});

test("圆形头像拳徽标：白、红、绿、灰四种状态", async function () {
  const c = makeClient();
  await flush();
  const badge = c.window.BoBoZanBoard.fistBadgeHtml;
  const parse = function (html) {
    const host = c.document.createElement("div");
    host.innerHTML = html;
    return host.firstElementChild;
  };

  const none = parse(badge({ hasFist: false, fistsReceived: 0, chargedRound: null }, 2));
  assert.ok(none.classList.contains("fist-none"));
  assert.equal(none.textContent, "");

  const owned = parse(badge({ hasFist: true, fistsReceived: 1, chargedRound: null }, 2));
  assert.ok(owned.classList.contains("fist-owned"));
  assert.equal(owned.textContent, "拳");

  const ready = parse(badge({ hasFist: true, fistsReceived: 1, chargedRound: 1 }, 2));
  assert.ok(ready.classList.contains("fist-ready"));
  assert.equal(ready.textContent, "拳");

  const used = parse(badge({ hasFist: false, fistsReceived: 1, chargedRound: 1 }, 3));
  assert.ok(used.classList.contains("fist-used"));
  assert.equal(used.textContent, "");

  const host = c.document.createElement("div");
  c.document.body.appendChild(host);
  c.window.BoBoZanBoard.render(host, [{
    id: "p1", name: "测试", hp: 6, maxHp: 6, zan: 0,
    infinity: false, flaw: 0, pendingFlaw: 0, alive: true,
    hasFist: false, fistsReceived: 0, chargedRound: null
  }], { round: 1 });
  assert.ok(host.querySelector(".circle-avatar .reserve-badge"),
    "圆形头像左下角应存在白色备用状态圆点");

  c.dom.window.close();
});

test("技术性爆炸：不可用技能快捷键进入红色警戒，Enter 提交爆炸", async function () {
  const c = makeClient();
  await flush();
  start(c);
  c.document.getElementById("settingsCloseBtn").click();

  c.document.dispatchEvent(new c.window.KeyboardEvent("keydown", {
    key: "Q",
    code: "KeyQ",
    shiftKey: true,
    bubbles: true
  }));

  assert.ok(c.document.getElementById("onlineSelected").textContent.indexOf("技术性爆炸") >= 0);
  assert.equal(c.document.getElementById("onlineConfirm").textContent, "技术性爆炸");
  assert.equal(c.document.getElementById("onlineConfirm").disabled, false);
  assert.ok(c.document.querySelector(".choice-panel").classList.contains("is-danger"));
  assert.equal(c.document.querySelectorAll("#onlineActionGrid .action-card.is-danger").length, 0,
    "警戒统一显示在整个技能选择区，而不是单独技能卡");

  c.document.dispatchEvent(new c.window.KeyboardEvent("keydown", {
    key: "Enter",
    bubbles: true
  }));

  const move = c.sent.find(function (message) { return message.type === "move"; });
  assert.ok(move, "按 Enter 应提交动作");
  assert.equal(move.action.type, "technicalExplosion");

  c.dom.window.close();
});

test("多人单体技能：目标使用玩家固定编号和 Shift+数字选择", async function () {
  const c = makeClient();
  await flush();
  const players = [
    {
      id: "p1", name: "A", hp: 6, zan: 0, infinity: false,
      flaw: 0, pendingFlaw: 0, alive: true,
      role: "manager", connected: true, isAI: false
    },
    {
      id: "p2", name: "B", hp: 6, zan: 0, infinity: false,
      flaw: 0, pendingFlaw: 0, alive: true,
      role: "machine", connected: true, isAI: true
    },
    {
      id: "p3", name: "C", hp: 6, zan: 0, infinity: false,
      flaw: 0, pendingFlaw: 0, alive: true,
      role: "machine", connected: true, isAI: true
    }
  ];
  start(c, { players: players, roles: ["manager", "machine", "machine"] });
  c.document.getElementById("settingsCloseBtn").click();

  c.document.dispatchEvent(new c.window.KeyboardEvent("keydown", {
    key: "D",
    code: "KeyD",
    shiftKey: true,
    bubbles: true
  }));
  assert.ok(c.document.getElementById("onlineSelected").textContent.indexOf("点") >= 0);
  assert.equal(c.document.querySelectorAll("#onlineTargetArea .target-btn.is-selected").length, 0);
  assert.equal(c.document.querySelector('#onlineTargetArea .target-btn[data-target="p2"] .target-key').textContent, "⇧2");
  assert.equal(c.document.querySelector('#onlineTargetArea .target-btn[data-target="p3"] .target-key').textContent, "⇧3");

  c.document.dispatchEvent(new c.window.KeyboardEvent("keydown", {
    key: "2",
    code: "Digit2",
    bubbles: true
  }));
  assert.equal(c.document.querySelectorAll("#onlineTargetArea .target-btn.is-selected").length, 0,
    "不按 Shift 的数字键不应选择单体目标");

  c.document.dispatchEvent(new c.window.KeyboardEvent("keydown", {
    key: "!",
    code: "Digit2",
    shiftKey: true,
    bubbles: true
  }));
  const target2 = c.document.querySelector('#onlineTargetArea .target-btn[data-target="p2"]');
  assert.ok(target2.classList.contains("is-selected"), "Shift+2 应选择固定的玩家 2");
  assert.ok(c.document.getElementById("onlineSelected").textContent.indexOf("目标 B") >= 0);

  c.document.dispatchEvent(new c.window.KeyboardEvent("keydown", {
    key: "#",
    code: "Digit3",
    shiftKey: true,
    bubbles: true
  }));
  const target3 = c.document.querySelector('#onlineTargetArea .target-btn[data-target="p3"]');
  assert.ok(target3.classList.contains("is-selected"), "Shift+3 应选择固定的玩家 3");
  assert.ok(c.document.getElementById("onlineSelected").textContent.indexOf("目标 C") >= 0);

  c.dom.window.close();
});

test("多人单体技能：选择已阵亡目标会触发技术性爆炸", async function () {
  const c = makeClient();
  await flush();
  const players = [
    {
      id: "p1", name: "A", hp: 6, zan: 0, infinity: false,
      flaw: 0, pendingFlaw: 0, alive: true,
      role: "manager", connected: true, isAI: false
    },
    {
      id: "p2", name: "B", hp: 6, zan: 0, infinity: false,
      flaw: 0, pendingFlaw: 0, alive: true,
      role: "machine", connected: true, isAI: true
    },
    {
      id: "p3", name: "C", hp: 0, zan: 0, infinity: false,
      flaw: 0, pendingFlaw: 0, alive: false,
      role: "machine", connected: true, isAI: true
    }
  ];
  start(c, { players: players, roles: ["manager", "machine", "machine"] });
  c.document.getElementById("settingsCloseBtn").click();

  c.document.dispatchEvent(new c.window.KeyboardEvent("keydown", {
    key: "D",
    code: "KeyD",
    shiftKey: true,
    bubbles: true
  }));

  const deadTarget = c.document.querySelector('#onlineTargetArea .target-btn[data-target="p3"]');
  assert.ok(deadTarget, "已阵亡玩家应保留为可选目标");
  assert.ok(deadTarget.classList.contains("is-dead"));
  assert.equal(deadTarget.disabled, true, "死亡目标不能通过鼠标点击选择");
  deadTarget.click();
  assert.equal(c.document.querySelectorAll("#onlineTargetArea .target-btn.is-selected").length, 0);
  assert.ok(c.document.getElementById("onlineSelected").textContent.indexOf("技术性爆炸") < 0);

  c.document.dispatchEvent(new c.window.KeyboardEvent("keydown", {
    key: "#",
    code: "Digit3",
    shiftKey: true,
    bubbles: true
  }));

  const selectedDeadTarget = c.document.querySelector('#onlineTargetArea .target-btn[data-target="p3"]');
  assert.ok(selectedDeadTarget.classList.contains("is-selected"));
  assert.ok(c.document.getElementById("onlineSelected").textContent.indexOf("技术性爆炸") >= 0);
  assert.equal(c.document.getElementById("onlineConfirm").textContent, "技术性爆炸");
  assert.ok(c.document.querySelector(".choice-panel").classList.contains("is-danger"),
    "死亡目标警戒应覆盖整个技能选择区");
  assert.equal(c.document.querySelectorAll("#onlineActionGrid .action-card.is-danger").length, 0);

  c.document.dispatchEvent(new c.window.KeyboardEvent("keydown", {
    key: "Enter",
    bubbles: true
  }));
  const move = c.sent.find(function (message) { return message.type === "move"; });
  assert.ok(move);
  assert.equal(move.action.type, "technicalExplosion");

  c.dom.window.close();
});

test("技能气泡：悬停显示完整介绍，离开后隐藏", async function () {
  const c = makeClient();
  await flush();
  start(c);

  const card = c.document.querySelector('#onlineActionGrid .action-card[data-action-type="zan"]');
  assert.ok(card, "应存在攒技能卡");
  fire(c.window, card, "mouseenter");

  const tip = c.document.getElementById("skillTooltip");
  assert.ok(tip, "应创建技能气泡");
  assert.equal(tip.hidden, false);
  assert.ok(tip.textContent.indexOf("获得 1 个攒") >= 0, "气泡应显示完整技能介绍");
  assert.ok(tip.textContent.indexOf("免费") >= 0, "气泡应显示费用");

  fire(c.window, card, "mouseleave");
  await new Promise(function (resolve) { setTimeout(resolve, 100); });
  assert.equal(tip.hidden, true, "鼠标离开后应隐藏");

  c.dom.window.close();
});

test("管理员模式：开关、2×2 按钮、角色环 class", async function () {
  const c = makeClient();
  await flush();

  start(c, { adminMode: false });
  const toggle = c.document.getElementById("adminToggleBtn");
  assert.equal(toggle.hidden, false, "房主应看到管理员开关");
  toggle.click();
  assert.ok(c.sent.some(function (m) { return m.type === "admin_mode" && m.enabled === true; }), "点击开关应发送 admin_mode=true");
  c.socket.receive(roundState());

  assert.equal(c.document.getElementById("adminPanel").hidden, false);

  const mods = c.document.querySelectorAll("#adminToggleGrid [data-mod]");
  assert.equal(mods.length, 4, "应有 2×2 四个 Off/On 按钮");
  assert.equal(c.document.querySelectorAll("#adminToggleGrid .is-on").length, 2);

  const cards = c.document.querySelectorAll("#onlineArena .player-card");
  assert.ok(cards[0].classList.contains("role-manager"));
  assert.ok(cards[1].classList.contains("role-machine"));

  c.dom.window.close();
});

test("管理员右键：机器头像弹出攒/HP 行并提示切换", async function () {
  const c = makeClient();
  await flush();
  start(c);

  fire(c.window, avatar(c.document, 1), "contextmenu");
  const menu = c.document.getElementById("adminContextMenu");
  assert.ok(menu, "右键应出现管理菜单");
  assert.ok(menu.textContent.indexOf("先 Shift+左键切换为管理") >= 0);
  assert.ok(menu.querySelector('[data-field="hp"]'));
  assert.ok(menu.querySelector('[data-field="zan"]'));

  clearMenus(c.document);
  c.dom.window.close();
});

test("管理员右键：管理头像可打开技能小窗，悬浮延迟显示说明", async function () {
  const c = makeClient();
  await flush();
  start(c);

  fire(c.window, avatar(c.document, 0), "contextmenu");
  const skillBtn = c.document.querySelector('#adminContextMenu [data-role="skill"]');
  assert.ok(skillBtn, "管理角色应有修改技能按钮");
  skillBtn.click();

  const picker = c.document.getElementById("adminSkillPicker");
  assert.ok(picker, "应出现技能小窗");
  assert.equal(picker.querySelectorAll(".skill-group").length, 4, "技能应分四行");
  assert.ok(picker.querySelectorAll(".skill-chip").length >= 15);

  const chip = picker.querySelector('.skill-chip[data-type="zan"]');
  assert.ok(chip, "应有攒技能");
  fire(c.window, chip, "mouseenter");
  await new Promise(function (resolve) { setTimeout(resolve, 650); });
  assert.ok(picker.querySelector("#adminSkillDesc").textContent.length > 4,
    "悬浮约 0.55 秒后应显示技能说明");

  chip.click();
  assert.ok(c.sent.some(function (m) {
    return m.type === "admin_set_move" && m.seat === 0 && m.action && m.action.type === "zan";
  }), "点击技能应发送 admin_set_move");

  clearMenus(c.document);
  c.dom.window.close();
});

test("Shift+左键：机器→管理直接发送；管理→机器弹人格选择", async function () {
  const c = makeClient();
  await flush();
  start(c);

  fire(c.window, avatar(c.document, 1), "click", { shiftKey: true });
  assert.ok(c.sent.some(function (m) {
    return m.type === "admin_switch_role" && m.seat === 1;
  }), "机器头像 Shift+左键应切换为管理");

  c.socket.receive(roundState({
    roles: ["manager", "manager"],
    players: roundState().players.map(function (p) {
      return Object.assign({}, p, { role: "manager", isAI: false });
    })
  }));

  fire(c.window, avatar(c.document, 1), "click", { shiftKey: true });
  const dialog = c.document.getElementById("adminDialog");
  assert.equal(dialog.hidden, false, "管理→机器应弹人格选择");
  const labels = Array.from(dialog.querySelectorAll("button")).map(function (b) { return b.textContent; });
  assert.ok(labels.indexOf("继承") >= 0);
  assert.ok(labels.indexOf("随机") >= 0);

  clearMenus(c.document);
  c.dom.window.close();
});

test("SUPER 序列：依次按 S U P E R 发送超级管理员", async function () {
  const c = makeClient();
  await flush();
  start(c);

  ["s", "u", "p", "e", "r"].forEach(function (key) {
    c.document.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: key, bubbles: true }));
  });

  assert.ok(c.sent.some(function (m) {
    return m.type === "admin_super" && m.enabled === true;
  }), "完整输入 super 应发送 admin_super");

  c.dom.window.close();
});

test("修改开关与 +1/-1：发送 admin_set_modify / admin_set_zan / admin_set_hp", async function () {
  const c = makeClient();
  await flush();
  start(c);

  c.document.querySelector('#adminToggleGrid [data-mod="hp"][data-value="false"]').click();
  assert.ok(c.sent.some(function (m) { return m.type === "admin_set_modify" && m.hp === false; }));
  c.document.querySelector('#adminToggleGrid [data-mod="skill"][data-value="false"]').click();
  assert.ok(c.sent.some(function (m) { return m.type === "admin_set_modify" && m.skill === false; }));

  fire(c.window, avatar(c.document, 0), "contextmenu");
  const menu = c.document.getElementById("adminContextMenu");
  menu.querySelector('[data-step="zan+1"]').click();
  assert.ok(c.sent.some(function (m) {
    return m.type === "admin_set_zan" && m.seat === 0 && m.zan === 1;
  }), "攒 +1 应发送 zan=1");

  menu.querySelector('[data-step="hp-1"]').click();
  assert.ok(c.sent.some(function (m) {
    return m.type === "admin_set_hp" && m.seat === 0 && m.hp === 5;
  }), "HP -1 应发送 hp=5");

  clearMenus(c.document);
  c.dom.window.close();
});

test("连接页：创建/加入 tab 与 Enter 提交", async function () {
  const c = makeClient();
  await flush();

  assert.equal(c.document.getElementById("createPanel").hidden, false);
  c.document.getElementById("tabJoin").click();
  assert.equal(c.document.getElementById("joinPanel").hidden, false);
  assert.equal(c.document.getElementById("createPanel").hidden, true);

  c.document.getElementById("codeInput").value = "ABCD";
  c.document.getElementById("joinNameInput").value = "小明";
  c.document.getElementById("joinPasswordInput").value = "pw";
  c.document.getElementById("joinNameInput").dispatchEvent(
    new c.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })
  );
  assert.ok(c.sent.some(function (m) {
    return m.type === "join" && m.code === "ABCD" && m.name === "小明" && m.password === "pw";
  }), "加入页 Enter 应发送 join");

  c.document.getElementById("tabCreate").click();
  c.document.getElementById("createCodeInput").value = "room9";
  c.document.getElementById("nameInput").value = "房主";
  c.document.getElementById("passwordInput").value = "pw2";
  c.document.getElementById("createBtn").click();
  assert.ok(c.sent.some(function (m) {
    return m.type === "create" && m.code === "ROOM9" && m.name === "房主" && m.password === "pw2";
  }), "创建页应发送自填房间号");

  c.dom.window.close();
});

test("观看模式：下一回合按钮与揭晓按钮发送 next_round", async function () {
  const c = makeClient();
  await flush();
  start(c);

  const lastRound = {
    round: 1,
    actions: [
      { playerId: "p1", type: "zan", name: "攒", category: "zan", target: null, targets: null, aliveAtStart: true },
      { playerId: "p2", type: "zan", name: "攒", category: "zan", target: null, targets: null, aliveAtStart: true }
    ],
    log: []
  };
  c.socket.receive(roundState({ spectatorMode: true, paused: true, lastRound: lastRound }));

  assert.equal(c.document.getElementById("onlineNextRoundBtn").hidden, false);
  assert.ok(/观看模式/.test(c.document.getElementById("onlineChoiceTitle").textContent));

  const reveal = c.document.getElementById("onlineReveal");
  assert.equal(reveal.hidden, false);
  assert.equal(c.document.getElementById("onlineRevealBtn").textContent, "继续下一回合");
  c.document.getElementById("onlineRevealBtn").click();
  assert.ok(c.sent.some(function (m) { return m.type === "next_round"; }));

  c.dom.window.close();
});

test("复盘：打开快照、上一/下一回合、关闭", async function () {
  const c = makeClient();
  await flush();

  const players = roundState().players;
  const data = {
    room: "TEST",
    initialPlayers: players,
    snapshots: [
      { round: 1, players: players },
      { round: 2, players: players }
    ],
    history: [
      { round: 1, actions: [], log: [{ text: "第 1 回合", kind: "info" }] },
      { round: 2, actions: [], log: [{ text: "第 2 回合", kind: "info" }] }
    ]
  };

  c.window.BoBoZanReplay.open(data);
  const overlay = c.document.getElementById("replayOverlay");
  assert.equal(overlay.hidden, false);
  assert.equal(c.document.getElementById("replaySlider").max, "2");
  assert.match(c.document.getElementById("replayProgress").textContent, /1 \/ 3/);

  c.document.getElementById("replayNextBtn").click();
  assert.match(c.document.getElementById("replayProgress").textContent, /2 \/ 3/);
  c.document.getElementById("replayPrevBtn").click();
  assert.match(c.document.getElementById("replayProgress").textContent, /1 \/ 3/);

  c.document.getElementById("replayCloseBtn").click();
  assert.equal(overlay.hidden, true);

  c.dom.window.close();
});

test("结束页：带快照的 gameover 显示复盘按钮并可打开", async function () {
  const c = makeClient();
  await flush();
  start(c);

  const players = roundState().players;
  c.socket.receive({
    type: "gameover",
    players: players,
    winner: "p1",
    ranking: [{ playerId: "p1", rank: 1, alive: true, hp: 6 }],
    initialPlayers: players,
    snapshots: [{ round: 1, players: players }],
    history: [{ round: 1, actions: [], log: [] }],
    lastRound: null
  });

  assert.equal(c.document.getElementById("onlineEnd").hidden, false);
  assert.equal(c.document.getElementById("onlineReplayBtn").hidden, false);
  c.document.getElementById("onlineReplayBtn").click();
  assert.equal(c.document.getElementById("replayOverlay").hidden, false);

  c.dom.window.close();
});

test("结束页：重连后的房主仍能看到重开 / 离开房间", async function () {
  const c = makeClient();
  await flush();

  // 模拟中途刷新重连：先收到 isOwner=false 的 room_state，再由 round_state 纠正
  c.socket.receive(roomState({ isOwner: false }));
  c.socket.receive(roundState({ isOwner: true }));

  c.socket.receive({
    type: "gameover",
    players: roundState().players,
    winner: "p1",
    ranking: [],
    lastRound: null,
    isOwner: true
  });

  assert.equal(c.document.getElementById("onlineEnd").hidden, false);
  assert.equal(c.document.getElementById("onlineRestartBtn").hidden, false, "房主应看到重开");
  assert.equal(c.document.getElementById("onlineLeaveBtn").hidden, false, "所有人都应有离开房间");

  c.dom.window.close();
});

test("结束页：非房主看不到重开，但可以看到离开房间", async function () {
  const c = makeClient();
  await flush();
  start(c);

  c.socket.receive({
    type: "gameover",
    players: roundState().players,
    winner: "p1",
    ranking: [],
    lastRound: null,
    isOwner: false
  });

  assert.equal(c.document.getElementById("onlineRestartBtn").hidden, true);
  assert.equal(c.document.getElementById("onlineLeaveBtn").hidden, false);

  c.dom.window.close();
});

test("观看模式：房主的退出按钮变为强制结束本局", async function () {
  const c = makeClient();
  await flush();
  start(c);

  c.socket.receive(roundState({ spectatorMode: true, paused: true, isOwner: true }));
  const btn = c.document.getElementById("onlineSpectatorExitBtn");
  assert.equal(btn.hidden, false);
  assert.equal(btn.textContent, "强制结束本局");

  btn.click();
  assert.ok(c.sent.some(function (m) { return m.type === "end_game"; }), "房主应发送 end_game");

  c.dom.window.close();
});

test("观看模式：非房主可以退出观战，揭晓页也有退出按钮", async function () {
  const c = makeClient();
  await flush();
  c.socket.receive(roomState({ isOwner: false }));
  c.socket.receive(roundState({ isOwner: false, spectatorMode: true, paused: true }));

  const btn = c.document.getElementById("onlineSpectatorExitBtn");
  assert.equal(btn.hidden, false);
  assert.equal(btn.textContent, "退出观战");

  const lastRound = {
    round: 3,
    actions: [
      { playerId: "p1", type: "zan", name: "攒", category: "zan", target: null, targets: null, aliveAtStart: true },
      { playerId: "p2", type: "haixiao", name: "海啸", category: "attack", target: null, targets: null, aliveAtStart: true }
    ],
    log: []
  };
  c.socket.receive(roundState({ isOwner: false, spectatorMode: true, paused: true, lastRound: lastRound }));

  const revealBtn = c.document.getElementById("onlineRevealExitBtn");
  assert.equal(revealBtn.hidden, false);
  assert.equal(revealBtn.textContent, "退出观战");

  revealBtn.click();
  assert.ok(c.sent.some(function (m) { return m.type === "leave"; }), "非房主应发送 leave");
  assert.equal(c.document.getElementById("connectScreen").hidden, false);

  c.dom.window.close();
});

test("技能选择：按四行分组渲染", async function () {
  const c = makeClient();
  await flush();
  start(c);

  const rows = c.document.querySelectorAll("#onlineActionGrid .action-row");
  assert.equal(rows.length, 5, "应有五行技能分组（攻击拆成物理/精神）");
  const labels = Array.from(rows).map(function (row) {
    return row.querySelector(".action-row-label").textContent;
  });
  assert.ok(labels.some(function (t) { return t.indexOf("攒类") >= 0; }));
  assert.ok(labels.some(function (t) { return t.indexOf("物理") >= 0; }));
  assert.ok(labels.some(function (t) { return t.indexOf("精神") >= 0; }));
  assert.ok(labels.some(function (t) { return t.indexOf("防御类") >= 0; }));
  assert.ok(labels.some(function (t) { return t.indexOf("功能类") >= 0; }));
  const text = c.document.getElementById("onlineActionGrid").textContent;
  assert.ok(text.indexOf("购拳") >= 0);
  assert.ok(text.indexOf("蓄力") >= 0);
  assert.ok(text.indexOf("出拳") >= 0);
  assert.ok(text.indexOf("嘲讽") >= 0);

  c.dom.window.close();
});

test("技能选择：防御行包含封闭 / 结界（攒不足时也显示）", async function () {
  const c = makeClient();
  await flush();
  start(c);

  const rows = c.document.querySelectorAll("#onlineActionGrid .action-row");
  const defenseRow = Array.from(rows).find(function (row) {
    return row.querySelector(".action-row-label").textContent.indexOf("防御类") >= 0;
  });
  assert.ok(defenseRow, "应有防御行");
  const text = defenseRow.textContent;
  assert.ok(text.indexOf("封闭") >= 0, "防御行应显示封闭");
  assert.ok(text.indexOf("结界") >= 0, "防御行应显示结界");

  c.dom.window.close();
});
