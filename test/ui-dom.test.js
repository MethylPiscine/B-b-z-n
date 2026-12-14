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
      window.queueMicrotask(() => {
        this.readyState = 1;
        if (this.onopen) this.onopen();
      });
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

  ["js/engine.js", "js/skill-catalog.js", "js/board-circle.js", "js/settings-ui.js", "js/skill-tooltip.js", "js/hotkeys.js", "js/skill-picker.js", "js/round-motion.js", "js/game-files.js", "js/replay.js", "js/online.js"].forEach(function (file) {
    window.eval(read(file));
  });
  window.BoBoZanSkills.setCatalog(JSON.parse(read("js/data/skills.json")));

  return { dom: dom, window: window, document: document, sent: sent, get socket() { return FakeWebSocket.last; }, FakeWebSocket: FakeWebSocket };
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
    maxRounds: 25,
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
  c.socket.receive({ type: "game_started", players: [], maxRounds: 25 });
  c.socket.receive(roundState(overrides));
}

test("可视化键盘：27 键、共享键、双枪、未绑定技能和临时槽", async t => {
  const c = makeClient();
  t.after(() => c.dom.window.close());
  await flush();
  c.window.BoBoZanBoard.saveSettings({ skillLayout: "keyboard" });
  const state = roundState();
  Object.assign(state.players[0], { zan: 3, hasFist: true, fistsReceived: 1, temporarySkill: "reflect" });
  state.players.push({ ...state.players[1], id: "p3", name: "第三席" });
  start(c, state);
  const grid = c.document.querySelector("#onlineActionGrid");
  const press = key => c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown", {key, bubbles: true}));
  assert.equal(grid.querySelectorAll(".play-key-row:not(.extra-keys) .play-key").length, 27);
  assert.ok(!grid.textContent.includes("⇧"));
  assert.ok(!grid.querySelector("[data-action=buyFist]"));
  press("v");
  assert.equal(grid.querySelector(".is-selected").dataset.action, "chargeFist");
  press("e");
  press("e");
  assert.equal(grid.querySelectorAll('[data-action^="qiang"]').length,1);
  press("2"); press("3");
  assert.equal(grid.querySelector(".is-selected").dataset.action, "qiang");
  assert.match(c.document.querySelector("#onlineSelected").textContent,/2 攒/);
  press("Escape");
  assert.equal(grid.querySelector(".is-selected"), null);
  press(",");
  assert.equal(grid.querySelector(".is-selected").dataset.action, "useTemporary");
  c.window.BoBoZanHotkeys.setBindings({ defense: "", zan: "Q" });
  grid.querySelector(".extra-keys [data-action=defense]").click();
  assert.equal(grid.querySelector(".is-selected").dataset.action, "defense");
  press("q");
  press("q");
  assert.equal(grid.querySelector(".is-selected").dataset.action, "dian");
});

test("两种布局：方向键只移动技能，数字键按固定座位选人，选招和确认组合键互相独立", async t => {
  for (const skillLayout of ["cards", "keyboard"]) {
    const c = makeClient();
    t.after(() => c.dom.window.close());
    await flush();
    c.window.BoBoZanBoard.saveSettings({ skillLayout, skillModifier: "ctrl", confirmModifier: "shift" });
    const state = roundState();
    state.players[0].zan = 1;
    state.players.push({ ...state.players[1], id: "p3", name: "第三席" });
    start(c, state);
    const press = (key, mods = {}) => c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown",
      {key, ...mods, bubbles: true, cancelable: true}));
    const selected = () => c.document.querySelector("#onlineActionGrid .is-selected")?.dataset.action;
    press("q");
    assert.equal(selected(), undefined);
    press("q", {ctrlKey: true});
    assert.equal(selected(), "dian");
    press("3");
    press("ArrowRight");
    assert.equal(selected(), "dao");
    assert.equal(c.document.querySelector("#onlineTargetArea .is-selected"), null);
    press("3");
    press("Enter");
    assert.ok(!c.sent.some(message => message.type === "move"));
    press("Enter", {shiftKey: true});
    assert.deepEqual(c.sent.find(message => message.type === "move").action, {type:"dao", target:"p3"});
  }
});

test("默认无组合键，设置自定义键后必须按住，移动端隐藏设置并回退列表", async t => {
  const c = makeClient();
  t.after(() => c.dom.window.close());
  await flush();
  start(c);
  const press = (key, code, type = "keydown") => c.document.body.dispatchEvent(
    new c.window.KeyboardEvent(type, {key, code, bubbles:true, cancelable:true}));
  press("s", "KeyS");
  assert.equal(c.document.querySelector(".action-card.is-selected").dataset.action, "defense");
  press("Escape", "Escape");
  c.window.BoBoZanSettings.open();
  const click = selector => c.document.querySelector(selector).click();
  click('[data-setting=skillLayout][data-value=keyboard]');
  click('[data-setting=skillModifier][data-value=custom]');
  press("2", "Digit2");
  assert.match(c.document.querySelector("[data-record=skillModifier] + small").textContent, /座位/);
  press(" ", "Space");
  click('[data-setting=confirmModifier][data-value=custom]');
  press(";", "Semicolon");
  click("#settingsSaveBtn");
  press(" ", "Space");
  press("s", "KeyS");
  press(" ", "Space", "keyup");
  press("z", "KeyZ");
  assert.equal(c.document.querySelector(".play-key.is-selected").dataset.action, "defense");
  press("Enter", "Enter");
  assert.ok(!c.sent.some(message => message.type === "move"));
  c.window.innerWidth = 390;
  c.window.dispatchEvent(new c.window.Event("resize"));
  c.window.BoBoZanSettings.open();
  assert.ok(c.document.querySelector("[data-field=skillLayout]").hidden);
  assert.ok(c.document.querySelector(".action-card.is-selected"));
  c.window.BoBoZanSettings.close();
  c.window.innerWidth = 1280;
  c.window.dispatchEvent(new c.window.Event("resize"));
  press(";", "Semicolon");
  press("Enter", "Enter");
  assert.equal(c.sent.find(message => message.type === "move").action.type, "defense");
});

test("Shift＋逗号选中临时槽，确认时提交免费动作", async function (t) {
  const c = makeClient();
  t.after(() => c.dom.window.close());
  await flush();
  const state = roundState();
  Object.assign(state.players[0], { zan: 1, temporarySkill: "reflect" });
  start(c, state);
  const button = c.document.querySelector(".temporary-slot-button");
  assert.equal(button.disabled, false);
  assert.equal(button.getAttribute("aria-label"), "临时反弹");
  assert.ok(Array.from(c.document.querySelectorAll(".action-card")).some(card => !card.disabled && card.textContent.includes("反弹")));
  c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown",
    { code: "Comma", key: "<", shiftKey: true, bubbles: true }));
  assert.equal(c.document.querySelector(".temporary-slot-button").getAttribute("aria-pressed"), "true");
  c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert.deepEqual(c.sent.find(message => message.type === "move").action, { type: "useTemporary" });
});

test("购拳和蓄力共用快捷键，按持拳状态选择合法动作", async function (t) {
  const c = makeClient();
  t.after(() => c.dom.window.close());
  await flush();
  assert.deepEqual({ ...c.window.BoBoZanHotkeys.validate({}) }, JSON.parse(read("js/data/hotkeys.json")));
  const state = roundState();
  state.players[0].zan = 2;
  start(c, state);
  const press = () => c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown",
    { key: "V", shiftKey: true, bubbles: true }));
  press();
  assert.match(c.document.querySelector(".action-card.is-selected").textContent, /购拳/);
  Object.assign(state.players[0], { hasFist: true, fistsReceived: 1 });
  c.socket.receive(roundState(state));
  press();
  assert.match(c.document.querySelector(".action-card.is-selected").textContent, /蓄力/);
});

test("选目标的数字键保留固定座位号，并跳过已阵亡的座位", async function (t) {
  const c = makeClient();
  t.after(() => c.dom.window.close());
  await flush();
  const state = roundState({ roles: ["manager", "machine", "machine", "machine"] });
  state.players[1].alive = false;
  state.players.push(
    { ...state.players[1], id: "p3", name: "第三席", alive: true },
    { ...state.players[1], id: "p4", name: "第四席", alive: true }
  );
  start(c, state);
  const press = (key, shiftKey = false) => c.document.body.dispatchEvent(
    new c.window.KeyboardEvent("keydown", { key, shiftKey, bubbles: true })
  );
  press("Q", true);
  assert.deepEqual(Array.from(c.document.querySelectorAll("#onlineTargetArea .target-key"), n => n.textContent), ["3", "4"]);
  press("2");
  press("Enter");
  assert.ok(!c.sent.some(message => message.type === "move"));
  press("4");
  press("Enter");
  assert.deepEqual(c.sent.find(message => message.type === "move").action, { type: "dian", target: "p4" });
});

test("肉搏快捷键：Shift＋N 选自爆，Shift＋V 跳过已用拳后的购拳", async function (t) {
  const c = makeClient();
  t.after(() => c.dom.window.close());
  await flush();
  const state = roundState({ ruleset: "melee" });
  c.window.BoBoZanBoard.saveSettings({ skillModifier: "shift" });
  state.players[0].zan = 6;
  state.players[0].fistsReceived = 1;
  start(c, state);
  const press = (key, shiftKey = false) => c.document.body.dispatchEvent(
    new c.window.KeyboardEvent("keydown", { key, shiftKey, bubbles: true })
  );
  const selected = () => c.document.querySelector("#onlineActionGrid .is-selected");
  press("n");
  press("V", true);
  press("E", true);
  press("Enter");
  assert.equal(selected(), null);
  assert.ok(!c.sent.some(message => message.type === "move"));
  press("N", true);
  assert.match(selected().textContent, /自爆/);
  press("V", true);
  assert.match(selected().textContent, /自爆/);
  press("Enter");
  assert.equal(c.sent.find(message => message.type === "move").action.type, "selfdestruct");
});

test("旧布局偏好不影响圆桌，数字键与点击同步标记座位，阵亡不换位", async t => {
  const c = makeClient();
  t.after(() => c.dom.window.close());
  await flush();
  c.window.localStorage.setItem("bobozan_ui", JSON.stringify({ layout: "classic", theme: "beige" }));
  c.window.BoBoZanSettings.open();
  assert.equal(c.document.querySelector('[data-field="layout"]'), null);
  c.document.getElementById("settingsSaveBtn").click();
  const settings = JSON.parse(c.window.localStorage.getItem("bobozan_ui"));
  assert.equal(settings.theme, "beige");
  assert.ok(!Object.hasOwn(settings, "layout"));
  const state = roundState({ round: 5 });
  state.players.push({ ...state.players[1], id: "p3", name: "第三席" });
  start(c, state);
  const seats = () => [...c.document.querySelectorAll("#onlineArena .circle-node")];
  const positions = () => seats().map(node => [node.dataset.seat, node.style.left, node.style.top]);
  const initial = positions();
  assert.equal(initial.length, 3);
  assert.equal(c.document.querySelector("#onlineRound").textContent, "第 5 回合");
  const press = key => c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown", {key, bubbles:true}));
  press("q");
  press("3");
  assert.ok(seats()[2].classList.contains("is-target"));
  avatar(c.document, 1).click();
  assert.ok(seats()[1].classList.contains("is-target"));
  assert.ok(!seats()[2].classList.contains("is-target"));
  state.players[1].alive = false;
  c.socket.receive(roundState({ ...state, round: 6 }));
  assert.deepEqual(positions(), initial);
  assert.ok(seats()[1].classList.contains("is-dead"));
  assert.equal(c.document.querySelector("#onlineRound").textContent, "第 6 回合");
});

function avatar(document, seat) {
  const cards = document.querySelectorAll("#onlineArena .circle-node");
  const card = cards[seat];
  assert.ok(card, "缺少座位 " + seat + " 的圆形座位");
  const node = card.querySelector(".circle-avatar");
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

  const cards = c.document.querySelectorAll("#onlineArena .circle-node");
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
  assert.equal(picker.querySelectorAll(".skill-group").length, 7, "技能应分七行");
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

test("终局直接重连：恢复战绩和复盘，不等待隐藏圆桌上的揭晓", async () => {
  const c=makeClient();
  await flush();
  const E=require("../js/engine.js"), F=require("../js/game-files.js");
  const s=E.createGame({maxRounds:1}), initialPlayers=structuredClone(s.players);
  E.resolveRound(s,[{type:"zan"},{type:"defense"}]);
  const snapshots=[F.snapshot(s,initialPlayers)];
  const {history,...archive}=F.match(s,initialPlayers,snapshots);
  c.socket.receive({type:"gameover",seat:0,isOwner:true,players:s.players,ranking:s.ranking,
    winner:s.winner,lastRound:s.lastRound,archive,initialPlayers,snapshots,history});
  assert.equal(c.document.getElementById("onlineEnd").hidden,false);
  assert.equal(c.document.getElementById("onlineRestartBtn").hidden,false);
  c.document.getElementById("onlineReplayBtn").click();
  c.document.getElementById("replayNextBtn").click();
  assert.match(c.document.getElementById("replayMeta").textContent,/第 1 回合/);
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

test("联机技能选择和规则页按技能审改表排列", async function (t) {
  const c = makeClient();
  t.after(() => c.dom.window.close());
  await flush();
  start(c);

  const expected = [
    ["攒类", ["攒", "十攒", "无限攒"]],
    ["攻击类 · 物理", ["点", "刀", "枪", "火球", "重锤", "核弹", "出拳"]],
    ["攻击类 · 精神", ["嘲讽", "海啸", "摄神"]],
    ["防御类 · 物理", ["波", "防御", "反弹", "高防", "遁地"]],
    ["防御类 · 精神", ["封闭", "希望人没事"]],
    ["防御类 · 其它", ["闪避", "结界"]],
    ["功能类", ["购拳", "蓄力", "吸", "自爆", "无行动"]]
  ];
  const rows = Array.from(c.document.querySelectorAll("#onlineActionGrid .action-row"), row => {
    const names = Array.from(row.querySelectorAll(".action-name"), name =>
      name.lastChild.textContent.replace(/^[✊💪👊🙌]/u, ""));
    return [row.querySelector(".action-row-label").textContent, names];
  });
  assert.deepEqual(rows, expected);

  const home = new JSDOM(read("index.html"), { url: "http://localhost:5173/", runScripts: "outside-only" });
  t.after(() => home.window.close());
  home.window.eval(read("js/engine.js"));
  home.window.eval(read("js/skill-catalog.js"));
  const catalog = JSON.parse(read("js/data/skills.json"));
  home.window.BoBoZanSkills.setCatalog(catalog);
  const ruleRows = Array.from(home.window.document.querySelectorAll("#installedSkills tr[data-skill]"));
  assert.deepEqual(ruleRows.map(row => row.cells[0].firstChild.textContent),
    expected.flatMap(([, names]) => names));
  for (const row of ruleRows) {
    const { description, note } = catalog.skills[row.dataset.skill];
    assert.equal(row.cells[2].textContent, description);
    assert.equal(row.cells[3].querySelector(".rule-note div")?.textContent ?? "", note);
  }
  const hotkeyTypes = home.window.BoBoZanSkills.getGroups("hotkey").flatMap(group => group.types);
  assert.ok(hotkeyTypes.includes("useTemporary"));
  assert.ok(!hotkeyTypes.includes("technicalExplosion"));
  const api = home.window.BoBoZanSkills;
  const group = catalog.categories.find(item => item.id === "zan");
  const rules = home.window.document.querySelector("#installedSkills");
  group.showBrief = true;
  group.brief = "类别显示测试";
  api.setCatalog(catalog);
  assert.equal(rules.querySelector(".rule-group-brief").textContent, group.brief);
  group.rulebook = false;
  api.setCatalog(catalog);
  assert.equal(rules.querySelector("[data-skill=zan]"), null);
  assert.ok(!Array.from(rules.querySelectorAll(".rule-group")).some(row => row.textContent.startsWith("攒类")));
  for (const surface of ["game", "hotkey"]) {
    assert.ok(api.getGroups(surface).some(item => item.types.includes("zan")));
  }
  group.rulebook = true;
  group.showBrief = false;
  api.setCatalog(catalog);
  assert.ok(rules.querySelector("[data-skill=zan]"));
  assert.equal(rules.querySelector(".rule-group").textContent, group.name);
  group.showBrief = true;
  group.brief = "新简介";
  catalog.skills.zan10.rulebook = false;
  api.setCatalog(catalog);
  assert.equal(rules.querySelector(".rule-group-brief").textContent, "新简介");
  assert.equal(rules.querySelector("[data-skill=zan10]"), null);
  delete group.rulebook;
  delete group.brief;
  delete group.showBrief;
  api.setCatalog(catalog);
  assert.equal(rules.querySelector(".rule-group").textContent, group.name);
});

test("规则页：防御对照逐项符合引擎的抵挡和反弹结果", t => {
  const Engine = require("../js/engine.js");
  const dom = new JSDOM(read("index.html"));
  t.after(() => dom.window.close());
  const moves = ["dao", "punch", "selfdestruct", "nuke", "sheshen", "chui", "haixiao", "fireball", "qiang", "taunt", "dian"];
  const rows = Array.from(dom.window.document.querySelectorAll(".defense-table tbody tr"));
  assert.equal(rows.length, moves.length);
  for (const type of moves) {
    const name = Engine.ACTIONS[type].name;
    const row = rows.find(r => r.cells[0].textContent === name);
    assert.ok(row, name);
    const blocks = row.cells[1].textContent.replace(/（[^）]*）/g, "").split("、");
    for (const defense of ["wave", "defense", "reflect", "gaofang", "dodge", "closure", "xiwang", "flash", "barrier", "zan", "zan10", "zanInf"]) {
      const state = Engine.createGame({ players: [{ hp: 60, zan: 10 }, { hp: 60, zan: 10 }] });
      state.round = 2;
      Object.assign(state.players[0], { chargedRound: 1, hasFist: true, fistsReceived: 1 });
      const { log } = Engine.resolveRound(state, [{ type, target: "p2" }, { type: defense }]);
      if (defense === "reflect") {
        const returned = log.some(e => e.kind === "reflect") ? 60 - state.players[0].hp : 0;
        assert.equal(Number(row.cells[2].textContent.match(/\d+/)?.[0] ?? 0), returned, name);
      } else {
        const label = defense.startsWith("zan") ? "攒类" : Engine.ACTIONS[defense].name;
        assert.equal(blocks.includes(label), state.players[1].hp === 60, name + " / " + defense);
      }
    }
  }
});

test("技能选择：精神防御有封闭，其它防御有闪避和结界（攒不足也显示）", async function () {
  const c = makeClient();
  await flush();
  start(c);

  const rows = c.document.querySelectorAll("#onlineActionGrid .action-row");
  const byLabel = label => Array.from(rows).find(row => row.querySelector(".action-row-label").textContent === label);
  assert.match(byLabel("防御类 · 精神").textContent, /封闭/);
  assert.match(byLabel("防御类 · 其它").textContent, /闪避.*结界|结界.*闪避/s);

  c.dom.window.close();
});

test("揭晓文案兼容旧区间、支持不限与字面 114，并跳过停用条目", async function (t) {
  const dom = new JSDOM("<p></p>", { url: "http://localhost:5173/", runScripts: "outside-only" });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.fetch = async () => ({
    ok: true,
    json: async () => [
      { sentence: "兼容旧条件", weight: 1, hp: [5, 6], zan: [114, 114] },
      { sentence: "要求攒数 114", weight: 10, zan: { min: 114, max: 114 } },
      { sentence: "已停用", weight: 0, enemies: null }
    ]
  });
  window.eval(read("js/reveal-slogans.js"));
  const element = window.document.querySelector("p");
  await window.BoBoZanSlogans.show(element, [{ hp: 6, zan: 0, alive: true }], 0, 1);
  assert.equal(element.hidden, false);
  assert.equal(element.textContent, "兼容旧条件");
  await window.BoBoZanSlogans.show(element, [{ hp: 4, zan: 0, alive: true }], 0, 1);
  assert.equal(element.hidden, true);
});

test("圆桌结算：原座位双枪预览、分批声明与同速扣血，跳转和重播不改对局", async t => {
  const c=makeClient();
  t.after(()=>c.window.close());
  await flush();
  const {BoBoZan:E}=c.window;
  const s=E.createGame({players:[{zan:2},{zan:1},{}]});
  // jsdom 不计算布局，按圆桌的百分比座标模拟三个头像中心。
  for (const [field,style] of [["offsetLeft","left"],["offsetTop","top"]]) {
    Object.defineProperty(c.window.HTMLElement.prototype,field,{get(){ return (parseFloat(this.style[style]) || 0)*6; }});
  }
  start(c,{players:s.players,adminMode:false});
  c.document.querySelector('[data-action="qiang"]').click();
  for(const id of ["p2","p3"]) c.document.querySelector("#onlineTargetArea [data-target="+id+"]").click();
  assert.equal(c.document.querySelectorAll("#onlineArena .route-draft").length,2);
  E.resolveRound(s,[{type:"qiang",targets:["p2","p3"]},{type:"reflect"},{type:"noop"}]);
  const original=JSON.stringify(s);
  const seat=c.document.querySelector("#onlineArena .circle-node");
  c.socket.receive(roundState({round:2,players:s.players,lastRound:s.lastRound}));
  const board=c.document.querySelector("#onlineArena");
  assert.equal(board.querySelector(".circle-node"),seat);
  assert.equal(board.querySelectorAll(".circle-node").length,3);
  assert.equal(board.querySelectorAll(".route-line").length,0);
  assert.equal(board.querySelectorAll(".is-dead").length,0);
  assert.ok(board.querySelector('[data-guard="reflect"]'));
  assert.doesNotMatch(c.document.querySelector("#onlineLog").textContent,/枪/);
  const controls=c.document.querySelectorAll(".motion-controls button");
  controls[0].click();
  assert.equal(controls[0].textContent,"播放");
  const select=c.document.querySelector(".motion-step");
  select.value="2";
  select.dispatchEvent(new c.window.Event("change"));
  assert.equal(board.querySelectorAll(".declare .route-line").length,2);
  assert.equal(board.querySelector(".circle-res").textContent.trim(),"0");
  select.value="3";
  select.dispatchEvent(new c.window.Event("change"));
  assert.equal(board.querySelectorAll(".route.return").length,1);
  assert.equal(board.querySelectorAll(".is-dead").length,2);
  controls[2].click();
  assert.equal(board.querySelectorAll(".route-line").length,0);
  assert.equal(board.querySelectorAll("[data-guard]").length,0);
  controls[0].click();
  assert.equal(board.querySelectorAll(".is-dead").length,0);
  assert.equal(JSON.stringify(s),original);
  c.document.getElementById("onlineRevealBtn").click();
  assert.equal(c.document.querySelector(".motion-step"),null);
});

test("圆桌结算：临时技能继承攻防色系并偏移，群攻不连已阵亡座位", t => {
  const c=makeClient();
  t.after(()=>c.window.close());
  const {BoBoZan:E,BoBoZanMotion:M}=c.window;
  const s=E.createGame({players:[{},{},{zan:1},{zan:3},{}]});
  s.players[0].temporarySkill="reflect";
  s.players[1].temporarySkill="haixiao";
  Object.assign(s.players[4],{alive:false,hp:0});
  E.resolveRound(s,["useTemporary","useTemporary","reflect","haixiao","noop"].map(type=>({type})));
  const bar=c.document.getElementById("onlineReveal");
  const steps=M.stepsFor(s.lastRound,s.players);
  assert.equal(steps.length,4);
  assert.deepEqual(Array.from(steps[1].routes,r=>r.from),["p2","p2","p2"]);
  assert.deepEqual(Array.from(steps[2].routes,r=>r.from),["p4","p4","p4"]);
  assert.equal(steps[3].routes.length,6);
  M.play(bar,s.lastRound,s.players,0);
  const board=c.document.querySelector("#onlineArena");
  const seats=board.querySelectorAll(".circle-node");
  const temp=seats[0].querySelector(".motion-callout");
  const normal=seats[2].querySelector(".motion-callout");
  assert.equal(temp.dataset.family,"defensePhysical");
  assert.notEqual(temp.style.getPropertyValue("--group-color"),normal.style.getPropertyValue("--group-color"));
  assert.match(temp.textContent,/背包清空/);
  assert.ok(seats[4].classList.contains("is-dead"));
  const select=bar.querySelector(".motion-step");
  select.value="1";
  select.dispatchEvent(new c.window.Event("change"));
  assert.equal(seats[1].querySelector(".motion-callout").dataset.family,"attackMental");
  assert.equal(seats[3].querySelector(".motion-callout"),null);
  assert.ok(seats[0].querySelector("[data-guard]"));
  M.stop(bar);
});

test("圆桌结算：无效行动、攒溢出、后置破绽和无限伤害有独立提示", t => {
  const c=makeClient();
  t.after(()=>c.window.close());
  const {BoBoZan:E,BoBoZanMotion:M}=c.window;
  const s=E.createGame({players:[{zan:24},{},{flaw:1},{},{zan:25}]});
  E.resolveRound(s,[{type:"zan10"},{type:"qiang",target:"p1"},{type:"zan"},{type:"selfdestruct"},{type:"zan"}]);
  const frames=M.framesFor(s.lastRound,s.players);
  assert.match(frames[0].seats[1].notes.join(),/攒不足/);
  assert.match(frames[0].seats[2].notes.join(),/破绽限制/);
  assert.match(frames.find(f=>f.tier==="selfdestruct").seats[3].notes.join(),/∞/);
  assert.match(frames.at(-1).seats[0].notes.join(),/上限 25.*破绽/);
  assert.match(frames.at(-1).seats[4].notes.join(),/已满/);
});


test("声明帧覆盖全部常规技能，区分首次蓄力、续蓄和消耗一拳", t => {
  const c=makeClient();
  t.after(()=>c.window.close());
  const {BoBoZan:E,BoBoZanMotion:M}=c.window;
  for (const skill of E.ACTION_IDS.filter(id=>id!=="useTemporary")) {
    const s=E.createGame({players:[{zan:10},{}]});
    s.round=2;
    if (["punch","chargeFist"].includes(skill)) Object.assign(s.players[0],{hasFist:true,chargedRound:1});
    E.resolveRound(s,[{type:skill,target:"p2"},{type:"noop"}]);
    const frames=M.framesFor(s.lastRound,s.players);
    const p=frames[0].seats[0];
    assert.equal(p.skill,skill);
    if (skill==="chargeFist") assert.ok(p.notes.includes("续蓄"));
    if (skill==="punch") assert.ok(p.notes.includes("消耗一拳"));
    if (skill==="selfdestruct") assert.equal(frames.at(-1).seats[0].hp,0);
    if (E.ACTIONS[skill].category==="defense") assert.equal(p.guard,skill);
    if (E.ACTIONS[skill].target==="all") assert.equal(p.aoe,"single");
  }
  const s=E.createGame({players:[{},{}]});
  s.players[0].hasFist=true;
  E.resolveRound(s,[{type:"chargeFist"},{type:"noop"}]);
  assert.ok(M.framesFor(s.lastRound,s.players)[0].seats[0].notes.includes("开始蓄力"));
});

test("结算帧保留同速防御，破防后移除环圈，受击与过量伤害分开显示",t=>{
  const c=makeClient();
  t.after(()=>c.window.close());
  const {BoBoZan:E,BoBoZanMotion:M}=c.window;
  const s=E.createGame({players:[{hp:7},{zan:3},{zan:2},{zan:1,hp:20,silenceThreshold:20}]});
  E.resolveRound(s,[{type:"defense"},{type:"haixiao"},{type:"fireball",target:"p1"},{type:"qiang",target:"p1"}]);
  const frames=M.framesFor(s.lastRound,s.players);
  const wave=frames.find(f=>f.tier==="haixiao").seats[0];
  assert.equal(wave.guard,"defense");
  assert.equal(wave.afterGuard,null);
  assert.ok(wave.notes.includes("抵挡") && wave.notes.includes("破防"));
  const shot=frames.at(-1).seats[0];
  assert.equal(shot.hpBefore,1);
  assert.equal(shot.hp,0);
  assert.ok(shot.notes.includes("溢伤 5"));
});

function motionScenario(t, actions, configure) {
  const c=makeClient();
  t.after(()=>c.window.close());
  const {BoBoZan:E,BoBoZanMotion:M}=c.window;
  const s=E.createGame({players:actions.map(()=>({hp:30,zan:6}))});
  configure?.(s.players);
  const before=JSON.parse(JSON.stringify(s.players));
  E.resolveRound(s,actions.map(a=>{
    if(typeof a!=="string") return a;
    const [type,target]=a.split("/");
    return {type,target:target?"p"+target:null};
  }));
  const frames=M.stepsFor(s.lastRound,s.players,before);
  return tier=>frames.find(f=>f.tier===tier);
}

test("特殊结算：互刀各自命中，三种部分抵消只标记对撞的两条路径",t=>{
  const knives=motionScenario(t,["dao/2","dao/1"])("dao");
  assert.ok(knives.seats.every(p=>p.hp===28));
  for(const [left,right,tier,damage] of [["sheshen","chui","chui",4],["haixiao","fireball/1","haixiao",3],["taunt/2","qiang/1","qiang",2]]) {
    const f=motionScenario(t,[left,right,"noop"])(tier);
    assert.equal(f.routes.filter(r=>r.clash).length,2);
    assert.equal(f.routes.find(r=>r.clash==="win").skill,left.split("/")[0]);
    assert.equal(f.seats[1].hp,30-damage);
    assert.equal(f.seats[0].hp,30);
  }
});

test("特殊结算：拳风从吸的另一端多次传来，连锁自爆分级传递、同轮引爆",t=>{
  const wind=motionScenario(t,["chargeFist","absorb/1","punch/1"],p=>{
    p[0].hasFist=p[2].hasFist=true;
    p[2].chargedRound=0;
  })("fistWind");
  assert.deepEqual(Array.from(wind.effects.flows,f=>[f.from,f.to,f.glyph]),[["p1","p2","💪"],["p1","p2","👊"]]);
  assert.equal(wind.seats[1].hp,15);
  assert.equal(wind.seats[0].chargedRound,null);
  const chain=motionScenario(t,["selfdestruct","absorb/1","absorb/2","noop"]);
  assert.deepEqual(Array.from(chain("absorbSelf").effects.bombs,b=>b.depth),[1,2]);
  assert.deepEqual(Array.from(chain("selfdestruct").effects.bursts),["p2","p3"]);
});

test("特殊结算：希望人没事反噬、背包入槽、失去夺取资格",t=>{
  const h=motionScenario(t,["xiwang","sheshen","chui"])("chui");
  assert.deepEqual(Array.from(h.effects.halos),["p2"]);
  assert.equal(h.seats[1].pendingFlaw,1);
  assert.equal(h.seats[1].hp,15);
  const saved=motionScenario(t,["reflect","absorb/1","qiang/2"]);
  assert.equal(saved("absorbAttack").seats[1].temporarySkill,"reflect");
  assert.equal(saved("qiang").seats[1].hp,24);
  const retained=motionScenario(t,["reflect","absorb/1","qiang/1"])("absorbAttack");
  assert.ok(retained.effects.flows.some(f=>f.flash));
  assert.equal(retained.effects.gains.length,0);
});

test("特殊结算：吸目标与吸攻击者保留转弯依据，攻击只在自身速度展开",t=>{
  const s=motionScenario(t,["zan","absorb/1","dian/1","absorb/3"]);
  assert.equal(s("absorbAttack").routes.length,0);
  assert.deepEqual(Array.from(s("dian").routes,r=>[r.original,r.via,r.to,r.mark]),
    [["p1","p1","p2","12"],["p1","p3","p4","12"]]);
  const dual=motionScenario(t,[{type:"qiang",targets:["p2","p3"],dual:true},"noop","noop","absorb/1"])("qiang");
  assert.deepEqual(Array.from(dual.routes,r=>[r.original,r.to]),[["p2","p4"],["p3","p4"]]);
});

test("特殊结算：分攒向上取整，第二拳全灭回流，有人存活不回流",t=>{
  const split=motionScenario(t,["zan10","absorb/1","absorb/1","absorb/1"])("absorbZan");
  assert.deepEqual(Array.from(split.effects.flows,f=>f.count),[4,4,4]);
  assert.equal(split.seats[0].distributed,true);
  const second=p=>{p[1].fistsReceived=1;};
  const back=motionScenario(t,["buyFist","absorb/1"],second)("absorbZan");
  assert.ok(back.effects.flows.some(f=>f.afterDeath && f.to==="p1"));
  assert.ok(back.seats[0].hasFist && back.seats[1].dead);
  const mixed=motionScenario(t,["buyFist","absorb/1","absorb/1"],second)("absorbZan");
  assert.ok(!mixed.effects.flows.some(f=>f.back));
  assert.ok(mixed.seats[2].hasFist && !mixed.seats[0].hasFist);
  const lost=motionScenario(t,["zan10","absorb/1","qiang/1"],p=>{p[1].hp=6;});
  assert.ok(lost("absorbZan").effects.flows.some(f=>f.back));
  assert.equal(lost("absorbZan").seats[0].zan,6);
  assert.equal(lost("zan").seats[0].zan,16);
});

async function preselectRound(t,actions,options={}) {
  const c=makeClient();
  await flush();
  t.after(()=>c.window.close());
  const E=c.window.BoBoZan;
  c.window.BoBoZanBoard.saveSettings({skillLayout:options.layout||"cards"});
  const s=E.createGame({ruleset:options.ruleset||"standard",players:actions.map((_,i)=>({zan:i?6:options.zan||0}))});
  start(c,{players:s.players.map(p=>({...p})),adminMode:false,ruleset:s.ruleset});
  E.resolveRound(s,actions.map(a=>typeof a==="string"?{type:a}:a));
  const lastRound=s.lastRound;
  E.beginRound(s);
  c.socket.receive(roundState({round:s.round,players:s.players,lastRound,adminMode:false,ruleset:s.ruleset}));
  const press=key=>c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown",{key,bubbles:true,cancelable:true}));
  const get=selector=>c.document.querySelector(selector);
  return {c,press,get,selected:()=>get("#onlineActionGrid .is-selected"),
    moves:()=>c.sent.filter(m=>m.type==="move"),skip:()=>get(".motion-controls button:last-child").click()};
}

test("预选：两种布局都能选未来才有攒的技能，两次 Enter 分别继续与提交",async t=>{
  for(const layout of ["cards","keyboard"]) {
    const {press,get,selected,moves,skip}=await preselectRound(t,["zan","noop"],{layout});
    assert.equal(get('#onlineActionGrid [data-action="qiang"]').disabled,false);
    assert.equal(get('#onlineActionGrid [data-action="fireball"]').disabled,true);
    press("e");
    assert.equal(selected().dataset.action,"qiang");
    skip();
    assert.ok(!selected().disabled);
    press("Enter");
    assert.ok(get("#onlineReveal").hidden);
    assert.equal(moves().length,0);
    press("Enter");
    assert.deepEqual(moves().map(m=>m.action),[{type:"qiang",target:"p2"}]);
  }
});

test("预选：吸的可能性消失后灰位保留光标，不接受确认，方向键移向合法位置",async t=>{
  for(const layout of ["cards","keyboard"]) {
    const {press,get,selected,moves,skip}=await preselectRound(t,[{type:"absorb",target:"p2"},"noop"],{layout});
    press("r");
    assert.ok(selected() && !selected().disabled);
    skip();
    assert.ok(selected().disabled);
    press("Enter");
    assert.equal(selected().dataset.action,"fireball");
    assert.ok(get("#onlineConfirm").disabled);
    press("Enter");
    assert.equal(moves().length,0);
    press("ArrowRight");
    assert.ok(!selected().disabled);
    assert.equal(get("#onlineConfirm").disabled,false);
  }
});

test("预选：死亡目标不替换为唯一幸存敌人，双枪只清空死亡目标",async t=>{
  for(const dual of [false,true]){
    const actions=["noop","noop",{type:"qiang",target:"p2"}];
    if(dual) actions.push("noop");
    const {press,get,moves,selected}=await preselectRound(t,actions,{zan:2});
    press("e");
    if(dual) press("e");
    press("2");
    if(dual) press("3");
    assert.equal(selected().dataset.action,"qiang");
    press("Enter");
    press("Enter");
    assert.equal(moves().length,0);
    assert.equal(get("#onlineTargetArea [data-target=p2]"),null);
    assert.ok(get("#onlineConfirm").disabled);
    press(dual?"4":"3");
    press("Enter");
    assert.deepEqual(moves()[0].action,dual?{type:"qiang",targets:["p3","p4"]}:{type:"qiang",target:"p3"});
  }
});

test("预选：空背包等到夺取后可用，购拳键在持拳后转为蓄力，Esc 可清空",async t=>{
  const bag=await preselectRound(t,[{type:"absorb",target:"p2"},"reflect"]);
  bag.press(",");
  assert.equal(bag.selected().dataset.action,"useTemporary");
  bag.press("Enter");
  bag.press("Enter");
  assert.deepEqual(bag.moves()[0].action,{type:"useTemporary"});
  const fist=await preselectRound(t,["buyFist","noop"],{layout:"keyboard",zan:1});
  fist.press("v");
  assert.equal(fist.selected().dataset.action,"chargeFist");
  fist.skip();
  assert.equal(fist.selected().dataset.action,"chargeFist");
  fist.press("Enter");
  assert.equal(fist.selected().dataset.action,"chargeFist");
  fist.press("Escape");
  assert.equal(fist.selected(),null);
});

test("预选：肉搏白名单、空槽灰位、阵亡清除、提前继续与重播",async t=>{
  const melee=await preselectRound(t,["zan","noop"],{ruleset:"melee"});
  assert.equal(melee.get("[data-action=qiang]"),null);
  melee.press("q"); melee.press("Escape"); melee.press("Enter");
  assert.equal(melee.selected(),null);
  const empty=await preselectRound(t,[{type:"absorb",target:"p2"},"noop"]);
  empty.press(","); empty.skip();
  assert.ok(empty.selected().disabled);
  empty.get(".motion-controls button").click();
  assert.ok(!empty.selected().disabled);
  empty.get("#onlineRevealBtn").click();
  assert.ok(empty.selected().disabled);
  empty.press("Enter");
  assert.equal(empty.moves().length,0);
  const dead=await preselectRound(t,["noop",{type:"qiang",target:"p1"},"noop"]);
  dead.press("q");dead.skip();dead.press("Enter");
  assert.equal(dead.selected(),null);
  assert.equal(dead.moves().length,0);
});

test("预选：组合键、鼠标选人、跳过后复核失效目标且不自动提交", async t=>{
  const {c,get,selected,press,skip,moves}=await preselectRound(t,["noop","noop",{type:"qiang",target:"p2"}]);
  c.window.BoBoZanBoard.saveSettings({skillModifier:"ctrl",confirmModifier:"shift"});
  const modified=(key,mods)=>c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown",{key,...mods,bubbles:true,cancelable:true}));
  press("q");
  assert.equal(selected(),null);
  modified("q",{ctrlKey:true});
  get("#onlineTargetArea [data-target=p2]").click();
  skip();
  assert.match(get("#onlineChoiceHint").textContent,/目标已阵亡/);
  assert.equal(get("#onlineTargetArea .is-selected"),null);
  get("#onlineTargetArea [data-target=p3]").click();
  press("Enter");
  press("Enter");
  assert.equal(moves().length,0);
  modified("Enter",{shiftKey:true});
  assert.deepEqual(moves()[0].action,{type:"dian",target:"p3"});
});

test("预选：提前终局清除草稿，进入结果页不发送动作",async t=>{
  const c=makeClient(); t.after(()=>c.window.close()); await flush();
  const E=c.window.BoBoZan;
  const s=E.createGame({players:[{zan:1},{}]});
  start(c,{players:s.players.map(p=>({...p})),adminMode:false});
  E.resolveRound(s,[{type:"qiang",target:"p2"},{type:"noop"}]);
  c.socket.receive({type:"gameover",players:s.players,lastRound:s.lastRound,winner:s.winner,ranking:s.ranking});
  const get=selector=>c.document.querySelector(selector);
  get("#onlineActionGrid [data-action=zan]").click();
  assert.ok(get("#onlineActionGrid .is-selected"));
  c.window.BoBoZanBoard.saveSettings({continueMode:"auto"});
  get(".motion-controls button:last-child").click();
  assert.equal(get("#onlineActionGrid .is-selected"),null);
  assert.equal(get("#onlineReveal").hidden,false);
  assert.equal(get("#onlineEnd").hidden,true);
  get("#onlineRevealBtn").click();
  assert.equal(get("#onlineEnd").hidden,false);
  assert.ok(!c.sent.some(m=>m.type==="move"));
});

test("预选边界：只按已公开部分收窄，不作对手动作的笛卡尔积",async t=>{
  const c=makeClient();
  t.after(()=>c.window.close());
  const {BoBoZan:E,BoBoZanPicker:P}=c.window;
  const state=E.createGame({players:[{},{zan:0},{zan:2},{zan:1}]});
  const allowed=(skill,zanAfter=0,second={},shown=[],batch=-1)=>{
    Object.assign(state.players[1],second);
    return P.possiblePositions(state,0,{skill,zanAfter,targets:["p2"]},shown,batch);
  };
  assert.ok(allowed("zan").has("qiang"));
  assert.ok(!allowed("zan").has("fireball"));
  const gun=allowed("qiang",2);
  assert.ok(gun.has("qiang:dual") && gun.has("fireball") && !gun.has("haixiao"));
  for(const skill of ["zan10","zanInf"]) assert.deepEqual([...allowed(skill)],["selfdestruct","noop"]);
  const absorb=allowed("absorb");
  assert.ok(absorb.has("nuke") && !absorb.has("chargeFist") && !absorb.has("useTemporary"));
  const rich=allowed("absorb",0,{zan:1});
  assert.ok(rich.has("chargeFist") && rich.has("useTemporary") && !rich.has("punch"));
  const seen=allowed("absorb",0,{},[{id:"p2",skill:"zan",targets:[]}],1);
  assert.ok(seen.has("qiang") && !seen.has("fireball") && !seen.has("useTemporary"));
  assert.ok(allowed("selfdestruct").size>0);
  assert.equal(allowed("selfdestruct",0,{},[],2).size,0);
  state.players[0].hp=30;
  assert.ok(allowed("selfdestruct",0,{hasFist:true,chargedRound:0},[],2).has("dian"));
  state.players[0].hp=6;
  state.players[1].hasFist=false;
  const closed=allowed("closure");
  assert.ok(closed.has("qiang") && !closed.has("fireball"));
  state.ruleset="melee";
  assert.ok(!allowed("absorb").has("nuke"));
  state.round=25;
  assert.equal(allowed("zan").size,0);
});

test("预选：吸的目标亮普通攒后撤去高费选项，回看后恢复候选",async t=>{
  const a=await preselectRound(t,[{type:"absorb",target:"p2"},"zan","defense","noop"]);
  a.press("r");
  assert.ok(!a.selected().disabled);
  const picker=a.get(".motion-step");
  function jump(index) {
    picker.value=String(index);
    picker.dispatchEvent(new a.c.window.Event("change"));
  }
  jump(1);
  assert.ok(a.selected().disabled);
  assert.ok(!a.get('[data-action="qiang"]').disabled);
  jump(0);
  assert.ok(!a.selected().disabled);
  a.skip();
  assert.ok(a.selected().disabled);
});

test("阵亡观战：同速并列，房主可预约关房并在等待期间直接离开",async t=>{
  const a=await preselectRound(t,["selfdestruct","selfdestruct","defense","defense"]);
  a.skip();
  assert.match(a.get("#onlineChoiceTitle").textContent,/阵亡/);
  assert.match(a.get(".watch-rank").textContent,/并列第 3 名/);
  assert.equal(a.get("#onlineActionGrid [data-action]"),null);
  a.get(".watch-close input").click();
  assert.ok(a.c.sent.some(m=>m.type==="schedule_close" && m.enabled));
  a.c.socket.receive({type:"close_schedule",isOwner:true,enabled:true,spectatorMode:false});
  assert.ok(a.get(".watch-close input").checked);
  a.get(".watch-actions button").click();
  assert.ok(a.c.sent.some(m=>m.type==="leave"));
  assert.equal(a.get("#connectScreen").hidden,false);
});

test("吸取者原本就是枪的目标，子弹与吸共用一条直线", async t => {
  const {c,get}=await preselectRound(t,[{type:"qiang",target:"p2"},{type:"absorb",target:"p1"},"noop"],{zan:1});
  for (const [field,style] of [["offsetLeft","left"],["offsetTop","top"]]) {
    Object.defineProperty(c.window.HTMLElement.prototype,field,{get(){return (parseFloat(this.style[style]) || 0)*6;}});
  }
  const picker=get(".motion-step");
  for (const item of picker.options) {
    if(item.value==="done") break;
    picker.value=item.value;
    picker.dispatchEvent(new c.window.Event("change"));
    if(get(".rerouted .route-line")) break;
  }
  const d=get(".rerouted .route-line").getAttribute("d");
  assert.equal(d,get(".siphon .channel").getAttribute("d"));
  assert.match(d,/^M[^A-Z]+ L[^A-Z]+$/);
});

test("自动继续保留预选，设置页 Enter 只保存，回到对局才确认出招", async t => {
  const {c,get,press,skip,selected,moves}=await preselectRound(t,["zan","noop"]);
  press("e");
  c.window.BoBoZanSettings.open();
  get('[data-setting="continueMode"][data-value="auto"]').click();
  press("Enter");
  assert.ok(get("#settingsOverlay").hidden);
  assert.ok(!get("#onlineReveal").hidden);
  skip();
  assert.ok(get("#onlineReveal").hidden);
  assert.equal(selected().dataset.action,"qiang");
  assert.equal(moves().length,0);
  press("Enter");
  assert.equal(moves().length,1);
});

test("设置导入校验整份草稿，保存前可放弃，移动版提供三种布局", async t => {
  const c=makeClient();
  t.after(()=>c.window.close());
  await flush();
  const get=selector=>c.document.querySelector(selector);
  const show=()=>c.window.BoBoZanSettings.open();
  show();
  const input=get("#settingsImportFile");
  const load=async settings=>{
    Object.defineProperty(input,"files",{configurable:true,value:[{text:async()=>JSON.stringify({version:1,settings})}]});
    input.dispatchEvent(new c.window.Event("change"));
    await flush();
  };
  await load({theme:"paper",continueMode:"wrong"});
  assert.match(get("#settingsStatus").textContent,/失败/);
  assert.equal(c.document.documentElement.dataset.theme,"tsinghua");
  await load({theme:"paper",deviceMode:"mobile",cfrTemperature:1.4});
  assert.equal(c.document.documentElement.dataset.theme,"paper");
  assert.ok(!get("[data-mobile]").hidden);
  assert.deepEqual([...c.document.querySelectorAll("[data-mobile] button")].map(b=>b.dataset.value),["now","fixed","tabs"]);
  get("#settingsCloseBtn").click();
  assert.equal(c.document.documentElement.dataset.theme,"tsinghua");
  show();
  await load({continueMode:"auto",cfrTemperature:1.4});
  get("#settingsSaveBtn").click();
  assert.equal(c.window.BoBoZanBoard.getSettings().cfrTemperature,1.4);
  assert.equal(c.window.BoBoZanBoard.getSettings().continueMode,"auto");
});

test("移动端两版键盘只显示一把枪，按目标数切换动作，单攒只换人", async t => {
  for (const mobileLayout of ["fixed","tabs"]) for (const zan of [1,2]) {
    const c=makeClient();
    t.after(()=>c.window.close());
    await flush();
    c.window.BoBoZanBoard.saveSettings({deviceMode:"mobile",mobileLayout});
    const s=c.window.BoBoZan.createGame({players:[{zan},{},{}]});
    start(c,{players:s.players,adminMode:false});
    const get=sel=>c.document.querySelector(sel);
    const keys=()=>[...c.document.querySelectorAll(".touch-key")].map(b=>b.dataset.action);
    if (mobileLayout==="fixed") {
      assert.equal(keys().length,27);
      assert.deepEqual(keys().slice(-8),["absorb","selfdestruct","buyFist","noop","useTemporary","zan","zan10","zanInf"]);
    } else {
      get(".touch-tab:nth-child(3)").click();
      assert.deepEqual(keys(),["zan","zan10","zanInf"]);
      get(".touch-tab").click();
    }
    assert.deepEqual(keys().filter(id=>id.startsWith("qiang")),["qiang"]);
    const seat=n=>get('#onlineArena [data-seat="'+n+'"]').click();
    get("[data-action=qiang]").click();
    assert.ok(get("#onlineConfirm").disabled);
    seat(1);
    assert.ok(!get("#onlineConfirm").disabled);
    seat(2);
    assert.equal(c.document.querySelectorAll(".is-target").length,zan);
    if (zan===2) {
      assert.match(get(".touch-caption").textContent,/双枪 · 2 攒/);
      seat(2);
      assert.doesNotMatch(get(".touch-caption").textContent,/双枪/);
      seat(2);
    }
    get("#onlineConfirm").click();
    assert.deepEqual(c.sent.find(m=>m.type==="move").action,
      zan===2 ? {type:"qiang",targets:["p2","p3"]} : {type:"qiang",target:"p3"});
  }
});

test("触屏预选在圆桌上取消第二人，播完按单枪提交",async t=>{
  for(const mobileLayout of ["fixed","tabs"]) {
    const {c,get,skip,moves}=await preselectRound(t,["zan","noop","noop"],{zan:1});
    c.window.BoBoZanBoard.saveSettings({deviceMode:"mobile",mobileLayout});
    c.document.dispatchEvent(new c.window.Event("bobozan:hotkeyschange"));
    get(".touch-key[data-action=qiang]").click();
    const seat=n=>get('#onlineArena [data-seat="'+n+'"]').click();
    seat(1); seat(2);
    assert.equal(c.document.querySelectorAll(".plan-target").length,2);
    seat(1);
    assert.equal(c.document.querySelectorAll(".plan-target").length,1);
    skip();
    get("#onlineRevealBtn").click();
    assert.equal(moves().length,0);
    get("#onlineConfirm").click();
    assert.deepEqual(moves()[0].action,{type:"qiang",target:"p3"});
  }
});


async function strategyClient(t, refs={}, defaults=JSON.stringify({ruleset:"standard",cfrStandard:null,cfrMelee:null})) {
  const dom=new JSDOM(read("index.html"),{url:"http://localhost:5173/",runScripts:"outside-only"});
  const w=dom.window, d=w.document;
  t.after(()=>w.close());
  const table=require("../js/ai/table.js").createTable();
  w.BoBoZanAI={strategies:{table}};
  w.localStorage.setItem("bobozan_ui",JSON.stringify(refs));
  const requests=[];
  w.fetch=async (url,options)=>{
    if (url.endsWith("/js/data/settings.json")) return {ok:true,text:async()=>defaults};
    requests.push({url,options});
    const mode=url.includes("melee")?"melee":"standard";
    const E=require("../js/engine.js"), state=E.createGame({ruleset:mode});
    const avg=E.getLegalActions(state,"p1").map(o=>Number(o.type==="zan"));
    const json={...table.metadata(mode),entries:[{key:table.stateKey(state,0),avg}]};
    return {ok:true,blob:async()=>new Blob([JSON.stringify(json)])};
  };
  for(const path of ["js/board-circle.js","js/settings-ui.js","js/strategy-files.js"]) w.eval(read(path));
  await flush();
  return {w,table,requests,get:id=>d.getElementById(id)};
}

test("单机策略引用按模式保存相对路径，刷新重读，忘记只影响当前模式",async t=>{
  const {w,get,requests,table}=await strategyClient(t);
  w.BoBoZanSettings.open();
  get("cfrUseRelease").click();await flush();
  const ref="training/outputs/releases/cfr_standard(1e3,1e5,7).json";
  assert.equal(requests[0].url,ref);
  assert.equal(requests[0].options.cache,"no-store");
  assert.equal(table.size(),1);
  get("settingsSaveBtn").click();
  const prefs=JSON.parse(w.localStorage.bobozan_ui);
  assert.equal(prefs.cfrStandard,ref);
  assert.ok(!w.localStorage.bobozan_ui.includes("entries"));
  const next=await strategyClient(t,prefs);
  assert.equal(next.table.size(),1);
  next.w.BoBoZanSettings.open();
  next.w.document.querySelector('[data-setting="ruleset"][data-value="melee"]').click();
  next.get("cfrUseRelease").click();await flush();
  assert.equal(next.table.size("melee"),1);
  assert.match(next.w.BoBoZanBoard.getSettings().cfrMelee,/dp_lp_melee/);
  next.get("cfrForget").click();
  assert.equal(next.w.BoBoZanBoard.getSettings().cfrMelee,null);
  assert.equal(next.w.BoBoZanBoard.getSettings().cfrStandard,ref);
});

test("策略引用拒绝任意地址，失败时保留当前策略并分别显示规则日期",async t=>{
  const {w,get,requests,table}=await strategyClient(t,{cfrStandard:"https://example.org/a.json"});
  assert.equal(requests.length,0);
  assert.equal(w.BoBoZanBoard.validStrategyRef("training/outputs/releases/../x.json"),false);
  w.BoBoZanSettings.open();
  get("cfrUseRelease").click();await flush();
  const ref=w.BoBoZanBoard.getSettings().cfrStandard;
  const bad=new File([JSON.stringify({...table.metadata("standard"),rulesVersion:"2026-12-11",entries:[]})],"old.json");
  Object.defineProperty(get("cfrFile"),"files",{value:[bad]});
  get("cfrFile").dispatchEvent(new w.Event("change"));await flush();
  assert.match(get("cfrStatus").textContent,/2026-12-11.*2026-12-14/);
  assert.equal(table.size(),1);
  assert.equal(w.BoBoZanBoard.getSettings().cfrStandard,ref);
  assert.equal(get("ruleset").disabled,false);
});


test("页面默认 JSON 加载优先于策略恢复，个人偏好覆盖默认，重置保存后采用文件配置",async t=>{
  const settings=JSON.parse(read("js/data/settings.json")).settings;
  const custom={...settings,ruleset:"melee",theme:"paper",cfrTemperature:2.3,
    cfrMelee:"training/outputs/releases/dp_lp_melee.json",mobileLayout:"tabs",continueMode:"auto"};
  const {w,get,requests}=await strategyClient(t,{theme:"beige",mobileLayout:"bad"},JSON.stringify({version:1,settings:custom}));
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,custom.cfrMelee);
  assert.equal(get("ruleset").value,"melee");
  assert.equal(w.document.documentElement.dataset.theme,"beige");
  assert.equal(w.BoBoZanBoard.getSettings().mobileLayout,"tabs");
  assert.equal(w.BoBoZanBoard.getSettings().cfrTemperature,2.3);
  w.BoBoZanSettings.open();
  get("settingsResetBtn").click();
  assert.equal(w.document.documentElement.dataset.theme,"paper");
  get("settingsCloseBtn").click();
  assert.equal(w.document.documentElement.dataset.theme,"beige");
  w.BoBoZanSettings.open();
  get("settingsResetBtn").click();
  get("settingsSaveBtn").click();
  assert.deepEqual(JSON.parse(w.localStorage.bobozan_ui),custom);
});

test("错误的默认配置不会部分生效或写入本地，旧个人设置仍可使用",async t=>{
  const saved={theme:"beiyang"};
  const {w,get}=await strategyClient(t,saved,JSON.stringify({ruleset:"melee",hpMode:"bad"}));
  assert.equal(get("ruleset").value,"standard");
  assert.equal(w.BoBoZanBoard.getSettings().theme,"peiyang");
  assert.deepEqual(JSON.parse(w.localStorage.bobozan_ui),saved);
});

test("多人枪只有一个入口，按攒数和目标队列选择单发或双发",async t=>{
  for(const [layout,zan,infinity] of [["cards",1,false],["cards",2,false],["keyboard",0,true]]) {
    const c=makeClient();
    t.after(()=>c.dom.window.close());
    await flush();
    c.window.BoBoZanBoard.saveSettings({skillLayout:layout});
    const s=c.window.BoBoZan.createGame({players:[{zan,infinity},{},{},{}]});
    start(c,{players:s.players,adminMode:false});
    const get=q=>c.document.querySelector(q);
    assert.equal(c.document.querySelectorAll('#onlineActionGrid [data-action^="qiang"]').length,1);
    get('[data-action="qiang"]').click();
    get('#onlineTargetArea [data-target="p2"]').click();
    get('#onlineArena [data-seat="2"]').click();
    const press=key=>c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown",{key,bubbles:true}));
    press("4");
    if(zan===2 || infinity) {
      assert.equal(c.document.querySelectorAll("#onlineTargetArea .is-selected").length,2);
      press("4");
      assert.equal(c.document.querySelectorAll("#onlineTargetArea .is-selected").length,1);
      press("4");
    }
    get("#onlineConfirm").click();
    assert.deepEqual(c.sent.find(m=>m.type==="move").action,
      zan===1?{type:"qiang",target:"p4"}:{type:"qiang",targets:["p3","p4"]});
  }
});

async function labClient(t) {
  const dom=new JSDOM(read("index.html"),{url:"http://localhost:5173",runScripts:"outside-only"});
  t.after(()=>dom.window.close());
  const w=dom.window;
  for(const id of ["engine","skill-catalog","board-circle","hotkeys","skill-picker","game-files","test-mode"])
    w.eval(read("js/"+id+".js"));
  w.fetch=async path=>({ok:true,json:async()=>JSON.parse(read(path))});
  await w.BoBoZanLab.open();
  const get=q=>w.document.querySelector(q);
  const set=async(key,value)=>{
    const field=get("#lab-"+key);
    field.value=value;
    field.dispatchEvent(new w.Event("change",{bubbles:true}));
    await flush();
  };
  const saved=()=>JSON.parse(w.localStorage.getItem("bobozan_positions_v1")).saved;
  return {get,set,saved,w};
}

test("测试大厅：官方局面可读，预设失效保留并阻止导出，撤销与重做恢复原值",async t=>{
  const {get,set,saved,w}=await labClient(t);
  assert.equal(w.document.querySelectorAll("#labOfficial button").length,6);
  get("#labOfficial button:nth-child(4)").click();
  assert.equal(saved().players[0].hp,30);
  await set("zan",1);
  assert.equal(get("#labExport").disabled,true);
  assert.match(get("#labStatus").textContent,/1 号预设失效/);
  assert.equal(get("#lab-locked").checked,true);
  assert.equal(saved().players[0].zan,10);
  get("#labUndo").click();
  assert.equal(get("#labExport").disabled,false);
  get("#labRedo").click();
  assert.equal(get("#lab-zan").value,"1");
  await set("action","");
  assert.equal(saved().controls[0].preset,null);
  assert.equal(saved().players[0].zan,1);
  assert.equal(get("#labExport").disabled,false);
});

test("局面编辑：8 席、批量复制、复活、一拳和目标移除",async t=>{
  const {get,set,saved,w}=await labClient(t);
  get("#labNew").click();
  await set("ruleset","standard");
  await set("count",8);
  await set("round",5);
  await set("fist","ready");
  await set("zan",2);
  assert.equal(saved().players[0].chargedRound,4);
  get("#lab-copy").value="all";
  get("#lab-copy + button").click();
  assert.equal(saved().players[7].zan,2);
  assert.equal(new Set(saved().players.map(p=>p.id)).size,8);
  get('#labBoard [data-seat="7"]').click();
  get("#labMember h2 button").click();
  assert.equal(saved().players[7].deathRound,5);
  get("#labMember h2 button").click();
  assert.equal(saved().players[7].deathRound,null);
  get('#labBoard [data-seat="0"]').click();
  await set("action","qiang");
  for(const seat of [1,2,7]) w.document.querySelectorAll(".lab-targets button")[seat-1].click();
  assert.deepEqual(saved().controls[0].preset.action.targets,["p3","p8"]);
  await set("count",4);
  assert.equal(get("#labExport").disabled,true);
  get("#labUndo").click();
  assert.equal(get("#labExport").disabled,false);
  assert.equal(saved().players.length,8);
});

test("同回合按传递自爆、引爆、拳风、出拳播放，保留各步血量",async t=>{
  const c=makeClient();
  t.after(()=>c.window.close());
  const {BoBoZan:E,BoBoZanMotion:M}=c.window;
  const s=E.createGame({players:Array.from({length:5},()=>({hp:30}))});
  Object.assign(s.players[2],{hasFist:true,chargedRound:0,fistsReceived:1});
  const before=structuredClone(s.players);
  E.resolveRound(s,[{type:"selfdestruct"},{type:"absorb",target:"p1"},{type:"punch",target:"p4"},
    {type:"zan"},{type:"absorb",target:"p3"}]);
  const frames=M.stepsFor(s.lastRound,s.players,before).filter(f=>f.speed>=2 && f.speed<=5);
  assert.deepEqual(Array.from(frames,f=>[f.tier,f.speed]),[["absorbSelf",2],["selfdestruct",3],["fistWind",4],["punch",5]]);
  assert.equal(frames[0].effects.bombs[0].to,"p2");
  assert.equal(frames[1].seats[2].hp,27);
  assert.equal(frames[2].seats[4].hp,21);
  assert.equal(frames[3].seats[3].hp,12);
});

test("过渡期：旧表可用并提示自爆顺序变化，换新后清除提示",async t=>{
  const {w,get,table}=await strategyClient(t);
  const E=require("../js/engine.js"),s=E.createGame();
  w.BoBoZanSettings.open();
  const avg=E.getLegalActions(s,"p1").map(o=>Number(o.type==="zan"));
  for(const rulesVersion of ["2026-12-13","2026-12-14"]) {
    const data={...table.metadata("standard"),rulesVersion,entries:[{key:table.stateKey(s,0),avg}]};
    Object.defineProperty(get("cfrFile"),"files",{configurable:true,value:[new File([JSON.stringify(data)],"sample.json")]});
    get("cfrFile").dispatchEvent(new w.Event("change"));await flush();
    assert.ok(table.lookup(s,"p1"));
    assert.equal(get("cfrStatus").textContent.includes("自爆先于拳风和出拳"),rulesVersion==="2026-12-13");
    assert.equal(get("aiModeStatus").textContent.includes("旧策略表"),rulesVersion==="2026-12-13");
  }
});

test("拳风动画：只从仍存活的出拳者传出，不从已阵亡的目标传出",t=>{
  const frame=motionScenario(t,["punch/2","zan","selfdestruct","absorb/2","absorb/1"],p=>{
    Object.assign(p[0],{hasFist:true,fistsReceived:1,chargedRound:0});
    p[1].hp=3;
  })("fistWind");
  assert.deepEqual(Array.from(frame.effects.flows,f=>[f.from,f.to]),[["p1","p5"]]);
  assert.equal(frame.seats[3].hp,27);
});

test("自爆沉默时当轮显示蓄力中断，随后只播出拳者的拳风",t=>{
  const frame=motionScenario(t,["punch/2","chargeFist","selfdestruct","absorb/2"],players=>{
    Object.assign(players[0],{hasFist:true,fistsReceived:1,chargedRound:0});
    Object.assign(players[1],{hasFist:true,fistsReceived:1,silenceThreshold:3});
  });
  assert.deepEqual(Array.from(frame("selfdestruct").effects.interruptions),["p2"]);
  assert.equal(frame("selfdestruct").seats[1].chargedRound,null);
  assert.deepEqual(Array.from(frame("fistWind").effects.flows,f=>f.glyph),["👊"]);
});


async function testGameClient(t) {
  const lab=await labClient(t);
  const {get,w}=lab;
  w.confirm=()=>true;
  const calls=[];
  w.scrollTo=()=>{};
  const fetch=w.fetch;
  w.fetch=undefined;
  w.eval(read("js/settings-ui.js"));
  await w.BoBoZanSettings.ready;
  w.fetch=fetch;
  w.BoBoZanAI={setLevel(){},strategies:{table:{setTemperature(){}}},choose(state,id){
    calls.push(id);
    return {type:"defense"};
  }};
  w.BoBoZanSlogans={loadActive:async()=>[],pick(){},show(){}};
  w.BoBoZanMotion={stop(){},preview(){},clearPreview(){},play(bar){bar.hidden=false;}};
  w.eval(read("js/replay.js"));
  w.eval(read("js/test-session.js"));
  w.eval(read("js/ui.js"));
  await flush();
  get("#testModeBtn").click();
  const press=(key,code="")=>w.document.body.dispatchEvent(new w.KeyboardEvent("keydown",{key,code,bubbles:true,cancelable:true}));
  return {...lab,calls,press};
}

test("T3 管理员选席和数字选目标独立，斜杠避让组合键，手动结算后恢复默认",async t=>{
  const {get,w,set,press,calls}=await testGameClient(t);
  get("#labNew").click();
  await set("ruleset","standard");
  await set("count",3);
  await set("view","admin");
  await set("zan",2);
  get("#labStart").click();
  assert.equal(get("#testSettle").disabled,true);
  press("e");
  get('#arena [data-seat="1"]').click();
  press("3");
  assert.match(get("#selectedLine").textContent,/2 攒/);
  press("Enter");
  assert.equal(get("#testSettle").disabled,false);
  get('#arena [data-seat="0"]').click();
  w.BoBoZanBoard.saveSettings({skillModifier:"custom",skillModifierKey:"Slash"});
  press("/","Slash");
  assert.match(get("#testSeats button").textContent,/枪/);
  w.BoBoZanBoard.saveSettings({skillModifier:"none"});
  press("/","Slash");
  assert.match(get("#testSeats button").textContent,/AI 托管/);
  press("Enter");
  assert.equal(calls.length,0);
  get("#testSettle").click();
  assert.deepEqual(calls,["p1","p2","p3"]);
  get("#revealContinueBtn").click();
  assert.match(get("#roundNum").textContent,/第 2 回合/);
  assert.match(get("#testSeats button").textContent,/未决定/);
  get("#homeBtn").click();
  get('[data-mode="ai"]').click();
  assert.ok(get("#testControls").hidden);
  assert.ok(!get("#gameScreen").hidden);
});

test("T3 锁定预设禁止解锁或强制覆盖，应用、取消与重新开局各自独立",async t=>{
  const {get,set,press}=await testGameClient(t);
  get("#labOfficial button:nth-child(4)").click();
  get("#labStart").click();
  press("/","Slash");
  get("#testEdit").click();
  assert.ok(get("#lab-locked").disabled && get("#lab-action").disabled);
  await set("zan",0);
  assert.ok(get("#labStart").disabled);
  get("#labBack").click();
  get("#testEdit").click();
  assert.equal(get("#lab-zan").value,"10");
  await set("hp",28);
  get("#labStart").click();
  get("#testEdit").click();
  assert.equal(get("#lab-hp").value,"28");
  get("#labBack").click();
  get("#restartBtn").click();
  get("#testEdit").click();
  assert.equal(get("#lab-hp").value,"30");
});


test("T4 最近使用支持部分选择、全选和取消，删除匹配草稿并保留官方局面",async t=>{
  const {get,w,saved}=await labClient(t);
  const enter=i=>{get("#labOfficial button:nth-child("+i+")").click();get("#labBack").click();};
  enter(1);enter(2);enter(3);
  const title=saved().challenge.title;
  const count=()=>w.document.querySelectorAll(".recent-pick").length;
  assert.equal(count(),3);
  get(".recent-case:nth-child(2) input").click();
  assert.ok(get("#labSelectAll").indeterminate);
  w.confirm=()=>false;
  get("#labDelete").click();
  assert.equal(count(),3);
  w.confirm=()=>true;
  get("#labDelete").click();
  assert.equal(count(),2);
  assert.equal(title,saved().challenge.title);
  get("#labSelectAll").click();
  assert.equal(w.document.querySelectorAll(".recent-pick:checked").length,2);
  get("#labSelectAll").click();
  assert.ok(get("#labDelete").disabled);
  get("#labSelectAll").click();get("#labDelete").click();
  assert.ok(get("#labRecent").hidden && get("#labResume").hidden);
  assert.equal(saved(),null);
  assert.equal(w.document.querySelectorAll("#labOfficial button").length,6);
});

test("T4 历史回退和重开均保留旧分支，切换恢复原对局，取消离开不丢失",async t=>{
  const {get,w,press}=await testGameClient(t);
  const dlg=get("#branchDialog");
  dlg.showModal=()=>dlg.open=true;
  if(!dlg.close) dlg.close=()=>dlg.open=false;
  get("#labNew").click();get("#labStart").click();
  press("s");press("Enter");get("#revealContinueBtn").click();
  get("#testHistory").click();
  assert.equal(get("#branchRound").value,"1");
  get("#branchCreate").click();
  assert.match(get("#roundNum").textContent,/第 1 回合/);
  get("#restartBtn").click();get("#testHistory").click();
  assert.equal(get("#branchList").children.length,3);
  get("#branchList button").click();
  assert.match(get("#roundNum").textContent,/第 2 回合/);
  w.confirm=()=>false;
  get("#testReturn").click();
  assert.ok(!get("#gameScreen").hidden);
  w.confirm=()=>true;
  get("#testReturn").click();
  assert.ok(!get("#labLobby").hidden);
});

function replayFixture() {
  const E=require("../js/engine.js"),F=require("../js/game-files.js");
  const state=E.createGame({players:[{zan:1},{},{}]});
  const start=structuredClone(state.players);
  state.players[1].hp=5;
  const before=structuredClone(state.players);
  E.resolveRound(state,[{type:"qiang",target:"p2"},{type:"defense"},{type:"zan"}]);
  const snap=F.snapshot(state,before,start,["manual","ai","manual"]);
  E.beginRound(state);
  return F.match(state,start,[snap],{usedAdmin:true});
}

test("T5 切席不会提前揭招，回合跳转停在结果，逐步回退恢复遮挡",async t=>{
  const c=makeClient();
  t.after(()=>c.dom.window.close());
  await flush();
  const $=id=>c.document.getElementById("replay"+id), data=replayFixture();
  assert.equal(c.window.BoBoZanReplay.open(data),true);
  $("NextBtn").click();
  assert.equal($("Phase").textContent,"结算完成");
  assert.match($("Actions").textContent,/枪 → 2 号/);
  assert.match($("Mods").textContent,/生命.*6 → 5/);
  const select=(id,v)=>{
    $(id).value=String(v);
    $(id).dispatchEvent(new c.window.Event("change"));
  };
  select("Step",-1);
  assert.equal($("Actions").textContent.includes("枪"),false);
  $("StepNext").click();
  assert.match($("Actions").textContent,/防御AI/);
  select("Seat",1);
  assert.match($("Stats").textContent,/生命 5/);
  $("Board").querySelector(".circle-node").click();
  assert.equal($("Seat").value,"0");
  for(const id of ["Actions","Log","Step"]) assert.doesNotMatch($(id).textContent,/枪/);
  $("Reveal").click();
  assert.match($("Actions").textContent,/枪/);
  assert.doesNotMatch($("Log").textContent,/枪/);
  $("Reveal").click();
  assert.doesNotMatch($("Actions").textContent,/枪/);
  $("NextBtn").click();
  assert.equal($("Phase").textContent,"存档状态");
  $("PrevBtn").click();
  assert.equal($("Phase").textContent,"结算完成");
  $("Again").click();
  $("PlayBtn").click();
  assert.equal($("Phase").textContent,"已暂停");
  select("Speed",4);
  $("PlayBtn").click();
  $("PrevBtn").click();
  assert.equal($("Phase").textContent,"初始局面");
  assert.equal($("Board").querySelector(".motion-progress"),null);
  assert.equal(c.document.getElementById("onlineEnd").hidden,true);
});

test("T5 缺失事件按存档展示，拒绝局面后仍能继续查看原记录",async t=>{
  const c=makeClient();
  t.after(()=>c.dom.window.close());
  await flush();
  const $=id=>c.document.getElementById("replay"+id), data=replayFixture();
  data.history[0].events=[];
  data.history[0].log=[{text:"当时的结算"}];
  data.snapshots[0].players[0].hp=37;
  const player=c.window.BoBoZanReplay;
  assert.equal(player.open(data),true);
  $("NextBtn").click();
  assert.equal($("Step").options.length,2);
  assert.match($("Stats").textContent,/生命 37/);
  assert.equal($("Log").textContent,"当时的结算");
  assert.equal(player.open({...data,kind:"position"}),false);
  assert.match($("Msg").textContent,/局面文件/);
  assert.equal($("Log").textContent,"当时的结算");
  c.document.dispatchEvent(new c.window.KeyboardEvent("keydown",{key:"Escape"}));
  assert.equal($("Overlay").hidden,true);
});

test("T6 接管未完回合，查看只读原档再次建立分支，切换后保留原历史",async t=>{
  const {w,get}=await testGameClient(t);
  const dlg=get("#branchDialog");
  dlg.showModal=()=>dlg.open=true;
  if(!dlg.close) dlg.close=()=>dlg.open=false;
  const data=replayFixture();
  w.BoBoZanReplay.open({...data,rulesVersion:"old"});
  assert.ok(get("#replayTakeover").disabled && get("#replayExtract").disabled);
  w.BoBoZanReplay.open(data);
  get("#replayNextBtn").click();
  get("#replayNextBtn").click();
  get("#replayBoard [data-seat='1']").click();
  get("#replayView").value="admin";
  get("#replayTakeover").click();
  assert.ok(get("#replayOverlay").hidden);
  assert.match(get("#roundNum").textContent,/第 2 回合/);
  assert.equal(get("#testSeats [aria-pressed=true]").dataset.seat,"1");
  get("#testHistory").click();
  assert.match(get("#branchList").textContent,/只读/);
  get("#branchList button").click();
  get("#replayNextBtn").click();
  get("#replayTakeover").click();
  assert.match(get("#roundNum").textContent,/第 1 回合/);
  get("#testHistory").click();
  assert.equal(get("#branchList").children.length,3);
  get("#branchList .test-row:nth-child(2) button").click();
  assert.match(get("#roundNum").textContent,/第 2 回合/);
});

test("T6 按选招前的存活状态限制游玩视角，阵亡者可以管理员身份接管",async t=>{
  const {w,get}=await testGameClient(t);
  const E=require("../js/engine.js"),F=require("../js/game-files.js");
  const s=E.createGame({players:[{zan:1},{},{}]});
  const start=structuredClone(s.players);
  E.resolveRound(s,[{type:"qiang",target:"p2"},{type:"zan"},{type:"defense"}]);
  const snap=F.snapshot(s,start);
  E.beginRound(s);
  w.BoBoZanReplay.open(F.match(s,start,[snap]));
  get("#replayNextBtn").click();
  get('#replayBoard [data-seat="1"]').click();
  assert.equal(get("#replayTakeover").disabled,false);
  get("#replayNextBtn").click();
  assert.equal(get("#replayTakeover").disabled,true);
  assert.match(get("#replayTakeHint").textContent,/阵亡/);
  get("#replayView").value="admin";
  get("#replayView").dispatchEvent(new w.Event("change"));
  get("#replayTakeover").click();
  assert.ok(get("#replayOverlay").hidden);
  assert.equal(get("#testView").disabled,true);
  assert.equal(get("#testSeats [aria-pressed=true]").dataset.seat,"1");
});
