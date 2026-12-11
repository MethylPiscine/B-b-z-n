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

  ["js/engine.js", "js/skill-catalog.js", "js/board-circle.js", "js/settings-ui.js", "js/skill-tooltip.js", "js/hotkeys.js", "js/replay.js", "js/online.js"].forEach(function (file) {
    window.eval(read(file));
  });
  window.BoBoZanSkills.setCatalog(JSON.parse(read("js/data/skills.json")));

  return { dom: dom, window: window, document: document, sent: sent, socket: FakeWebSocket.last, FakeWebSocket: FakeWebSocket };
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

test("临时反弹位于独立方框，选择时提交免费动作", async function (t) {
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
  button.click();
  assert.equal(c.document.querySelector(".temporary-slot-button").getAttribute("aria-pressed"), "true");
  c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert.deepEqual(c.sent.find(message => message.type === "move").action, { type: "useTemporary" });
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
  press("D", true);
  assert.deepEqual(Array.from(c.document.querySelectorAll("#onlineTargetArea .target-key"), n => n.textContent), ["3", "4"]);
  press("2");
  press("Enter");
  assert.ok(!c.sent.some(message => message.type === "move"));
  press("4");
  press("Enter");
  assert.deepEqual(c.sent.find(message => message.type === "move").action, { type: "dian", target: "p4" });
});

test("肉搏快捷键：Shift＋K 选自爆，Shift＋G 跳过已用拳后的购拳", async function (t) {
  const c = makeClient();
  t.after(() => c.dom.window.close());
  await flush();
  const state = roundState({ ruleset: "melee" });
  state.players[0].zan = 6;
  state.players[0].fistsReceived = 1;
  start(c, state);
  const press = (key, shiftKey = false) => c.document.body.dispatchEvent(
    new c.window.KeyboardEvent("keydown", { key, shiftKey, bubbles: true })
  );
  const selected = () => c.document.querySelector("#onlineActionGrid .is-selected");
  press("k");
  press("G", true);
  press("Q", true);
  press("Enter");
  assert.equal(selected(), null);
  assert.ok(!c.sent.some(message => message.type === "move"));
  press("K", true);
  assert.match(selected().textContent, /自爆/);
  press("G", true);
  assert.match(selected().textContent, /自爆/);
  press("Enter");
  assert.equal(c.sent.find(message => message.type === "move").action.type, "selfdestruct");
});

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
  assert.deepEqual(ruleRows.map(row => row.cells[0].textContent),
    expected.flatMap(([, names]) => names));
  for (const row of ruleRows) {
    const { description, note } = catalog.skills[row.dataset.skill];
    assert.equal(row.cells[2].textContent, description);
    assert.equal(row.cells[3].querySelector(".rule-note div")?.textContent ?? "", note);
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
