/*
 * 波波攒 · 联机客户端
 * 服务器权威：客户端只提交动作、渲染快照。
 */
(function () {
  "use strict";

  const Engine = window.BoBoZan;
  if (!Engine) {
    console.error("波波攒：引擎未加载。");
    return;
  }

  const $ = function (s) { return document.querySelector(s); };
  const el = {
    connStatus: $("#connStatus"),
    connectScreen: $("#connectScreen"),
    lobbyScreen: $("#lobbyScreen"),
    gameScreen: $("#gameScreen"),
    nameInput: $("#nameInput"),
    createCodeInput: $("#createCodeInput"),
    passwordInput: $("#passwordInput"),
    joinNameInput: $("#joinNameInput"),
    codeInput: $("#codeInput"),
    joinPasswordInput: $("#joinPasswordInput"),
    createBtn: $("#createBtn"),
    joinBtn: $("#joinBtn"),
    tabCreate: $("#tabCreate"),
    tabJoin: $("#tabJoin"),
    createPanel: $("#createPanel"),
    joinPanel: $("#joinPanel"),
    connectMsg: $("#connectMsg"),
    retryBtn: $("#retryBtn"),
    serverLink: $("#serverLink"),
    roomCode: $("#roomCode"),
    gameRoomCode: $("#gameRoomCode"),
    slotList: $("#slotList"),
    slotActions: $("#slotActions"),
    addAiBtn: $("#addAiBtn"),
    aiPersonality: $("#aiPersonality"),
    addPlayerBtn: $("#addPlayerBtn"),
    startBtn: $("#startBtn"),
    leaveBtn: $("#leaveBtn"),
    closeRoomBtn: $("#closeRoomBtn"),
    lobbyHint: $("#lobbyHint"),
    onlineArena: $("#onlineArena"),
    onlineRoundHeading: $("#onlineRoundHeading"),
    onlinePhase: $("#onlinePhase"),
    onlineLog: $("#onlineLog"),
    onlineLogTag: $("#onlineLogTag"),
    onlineChoiceTitle: $("#onlineChoiceTitle"),
    onlineChoiceHint: $("#onlineChoiceHint"),
    onlineChoiceTag: $("#onlineChoiceTag"),
    onlineActionGrid: $("#onlineActionGrid"),
    onlineTargetArea: $("#onlineTargetArea"),
    onlineSelected: $("#onlineSelected"),
    onlineConfirm: $("#onlineConfirm"),
    onlineReveal: $("#onlineReveal"),
    onlineRevealTitle: $("#onlineRevealTitle"),
    onlineRevealPhase: $("#onlineRevealPhase"),
    onlineRevealActions: $("#onlineRevealActions"),
    onlineRevealLog: $("#onlineRevealLog"),
    onlineRevealBtn: $("#onlineRevealBtn"),
    onlineReplayBtn: $("#onlineReplayBtn"),
    openReplayBtn: $("#openReplayBtn"),
    onlineEnd: $("#onlineEnd"),
    onlineEndTitle: $("#onlineEndTitle"),
    onlineEndSub: $("#onlineEndSub"),
    onlineEndRanking: $("#onlineEndRanking"),
    onlineRestartBtn: $("#onlineRestartBtn"),
    onlineCloseBtn: $("#onlineCloseBtn"),
    onlineSaveBtn: $("#onlineSaveBtn"),
    onlineSaveMsg: $("#onlineSaveMsg"),
    onlineSaveTopBtn: $("#onlineSaveTopBtn"),
    onlineEndTopBtn: $("#onlineEndTopBtn"),
    onlineNextRoundBtn: $("#onlineNextRoundBtn"),
    onlineSpectatorExitBtn: $("#onlineSpectatorExitBtn"),
    onlineRevealExitBtn: $("#onlineRevealExitBtn"),
    onlineLeaveBtn: $("#onlineLeaveBtn"),
    adminToggleBtn: $("#adminToggleBtn"),
    adminPanel: $("#adminPanel"),
    adminToggleGrid: $("#adminToggleGrid"),
    adminSuperTag: $("#adminSuperTag"),
    adminForceBtn: $("#adminForceBtn"),
    adminDialog: $("#adminDialog"),
    adminDialogTitle: $("#adminDialogTitle"),
    adminDialogText: $("#adminDialogText"),
    adminDialogActions: $("#adminDialogActions")
  };

  let ws = null;
  let connected = false;
  let roomCode = "";
  let mySeat = null;
  let adminSeats = [];
  let controlSeat = null;
  let pendingControlSeat = null;
  let isOwner = false;
  let slots = [];
  let started = false;
  let gameover = false;
  let adminMode = false;
  let spectatorMode = false;
  let replayData = null;
  let adminSuper = false;
  let modifyHp = true;
  let modifySkill = true;
  let round = 1;
  let ruleset = "standard";
  let players = [];
  let ruleset = "standard";
  let lastRound = null;
  let myTurn = false;
  let submitted = false;
  let movedSeats = new Set();
  let displayedOptions = [];
  let selectedOption = null;
  let selectedTarget = null;
  let selectedTargets = [];
  const logRounds = [];
  const loggedRounds = new Set();

  let revealFinal = false;
  let pendingEnd = null;
  let reconnectToken = "";
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let intentionallyLeft = false;
  const MAX_RECONNECT = 6;
  const STORE_KEY = "bobozan_online_session";
  const PERSONALITIES = [
    { id: "default", name: "默认" }
  ];

  function saveSession() {
    if (!roomCode || !reconnectToken) return;
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify({ code: roomCode, token: reconnectToken }));
    } catch (error) { /* 忽略 */ }
  }

  function clearSession() {
    try { sessionStorage.removeItem(STORE_KEY); } catch (error) { /* 忽略 */ }
  }

  function loadSession() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || "null");
      if (saved && saved.code && saved.token) {
        roomCode = saved.code;
        reconnectToken = saved.token;
      }
    } catch (error) { /* 忽略 */ }
  }

  /* ------------------------------------------------------------------ *
   * 连接
   * ------------------------------------------------------------------ */

  function setConn(text, ok) {
    el.connStatus.textContent = text;
    el.connStatus.className = "status-chip" + (ok ? " status-defense" : "");
  }

  function connect() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    ws = new WebSocket(proto + "://" + location.host + "/ws");
    ws.onopen = function () {
      connected = true;
      setConn("已连接", true);
      setConnectHelp(false, false);
      if (reconnectToken && roomCode && !intentionallyLeft) {
        send({ type: "reconnect", code: roomCode, token: reconnectToken });
      }
    };
    ws.onclose = function () {
      connected = false;
      setConn(intentionallyLeft ? "已离开" : "连接断开", false);
      if (!intentionallyLeft && roomCode && reconnectToken) {
        scheduleReconnect();
      } else if (!intentionallyLeft) {
        showConnect("正在检查服务器…");
        diagnose().then(function (message) {
          showConnect(message);
          setConnectHelp(true, location.protocol === "file:");
        });
      }
    };
    ws.onerror = function () {
      setConn("连接异常", false);
      setConnectHelp(true, location.protocol === "file:");
    };
    ws.onmessage = function (event) {
      let msg;
      try { msg = JSON.parse(event.data); } catch (e) { return; }
      reconnectAttempts = 0;
      handleMessage(msg);
    };
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    if (reconnectAttempts >= MAX_RECONNECT) {
      reconnectToken = "";
      showConnect("重连失败，请刷新页面重新加入。");
      return;
    }
    setConn("重连中…", false);
    const delay = Math.min(1000 + reconnectAttempts * 1200, 6000);
    reconnectTimer = setTimeout(function () {
      reconnectTimer = null;
      reconnectAttempts++;
      connect();
    }, delay);
  }

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  }

  function activePanelIsCreate() {
    return !el.createPanel || !el.createPanel.hidden;
  }

  function displayName() {
    const input = activePanelIsCreate() ? el.nameInput : el.joinNameInput;
    return ((input && input.value) || "").trim() || "玩家";
  }

  function setConnectTab(tab) {
    const create = tab !== "join";
    if (el.tabCreate) el.tabCreate.classList.toggle("is-active", create);
    if (el.tabJoin) el.tabJoin.classList.toggle("is-active", !create);
    if (el.createPanel) el.createPanel.hidden = !create;
    if (el.joinPanel) el.joinPanel.hidden = create;
    if (el.connectMsg) {
      el.connectMsg.textContent = "";
      el.connectMsg.className = "online-msg";
    }
    const focus = create ? el.nameInput : el.joinNameInput;
    if (focus && focus.focus) focus.focus();
  }

  function setConnectHelp(showRetry, showServerLink) {
    if (el.retryBtn) el.retryBtn.hidden = !showRetry;
    if (el.serverLink) el.serverLink.hidden = !showServerLink;
  }

  function showConnect(msg) {
    el.connectScreen.hidden = false;
    el.lobbyScreen.hidden = true;
    el.gameScreen.hidden = true;
    el.onlineReveal.hidden = true;
    el.onlineEnd.hidden = true;
    if (msg) {
      el.connectMsg.textContent = msg;
      el.connectMsg.className = "online-msg";
    }
  }

  async function diagnose() {
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      if (response.ok) {
        return "服务器在运行，但 WebSocket 连接失败。请确认没有代理/防火墙拦截 ws://" +
          location.host + "/ws，或刷新页面重试。";
      }
    } catch (error) { /* 继续 */ }
    return "无法访问服务器。请先在 ver26.11.09 目录运行 node server.js，再用 http://localhost:5173/online.html 打开。";
  }

  function showLobby(msg) {
    el.connectScreen.hidden = true;
    el.lobbyScreen.hidden = false;
    el.gameScreen.hidden = true;
    el.onlineReveal.hidden = true;
    el.onlineEnd.hidden = true;
    el.closeRoomBtn.hidden = !isOwner;
    if (msg) {
      el.lobbyHint.textContent = msg;
      el.lobbyHint.className = "online-msg";
    }
  }

  function showGame() {
    el.connectScreen.hidden = true;
    el.lobbyScreen.hidden = true;
    el.gameScreen.hidden = false;
  }

  /* ------------------------------------------------------------------ *
   * 消息分发
   * ------------------------------------------------------------------ */

  function handleMessage(msg) {
    switch (msg.type) {
      case "room_state": return onRoomState(msg);
      case "game_started": return onGameStarted(msg);
      case "round_state": return onRoundState(msg);
      case "move_received": return onMoveReceived(msg);
      case "player_left": return onPlayerLeft(msg);
      case "player_reconnected": return onPlayerReconnected(msg);
      case "gameover": return onGameover(msg);
      case "notice":
        showAdminDialog("提示", msg.msg || "", [{ label: "确定" }]);
        return;
      case "room_closed":
        roomCode = "";
        reconnectToken = "";
        intentionallyLeft = true;
        clearSession();
        showConnect("房间已关闭。");
        return;
      case "save_ok":
        if (el.onlineSaveMsg) {
          el.onlineSaveMsg.textContent = "已保存：" + (msg.file || "");
          el.onlineSaveMsg.className = "online-msg ok";
        }
        if (el.onlineEnd.hidden && el.onlineChoiceHint) {
          el.onlineChoiceHint.textContent = "已保存：" + (msg.file || "");
        }
        return;
      case "error":
        if (msg.code === "RECONNECT_FAIL") {
          reconnectToken = "";
          roomCode = "";
          reconnectAttempts = MAX_RECONNECT;
          clearSession();
          showConnect(msg.msg || "重连失败，请重新加入。");
          return;
        }
        if (!el.lobbyScreen.hidden) {
          el.lobbyHint.textContent = msg.msg || "出错了";
          el.lobbyHint.className = "online-msg";
        } else {
          el.connectMsg.textContent = msg.msg || "出错了";
          el.connectMsg.className = "online-msg";
        }
        return;
      default:
        return;
    }
  }

  function onRoomState(msg) {
    ruleset = msg.ruleset || "standard";
    document.getElementById("lobbyRuleset").textContent = ruleset === "melee" ? "肉搏模式" : "标准模式";
    roomCode = msg.code;
    isOwner = !!msg.isOwner;
    mySeat = msg.seat;
    if (msg.token) reconnectToken = msg.token;
    saveSession();
    intentionallyLeft = false;
    reconnectAttempts = 0;
    started = false;
    gameover = false;
    adminMode = !!msg.adminMode;
    adminSuper = !!msg.adminSuper;
    modifyHp = msg.modifyHp !== false;
    modifySkill = msg.modifySkill !== false;
    slots = msg.slots || [];
    el.roomCode.textContent = roomCode;
    el.gameRoomCode.textContent = roomCode;
    renderLobby();
    showLobby();
  }

  function onGameStarted() {
    started = true;
    gameover = false;
    replayData = null;
    logRounds.length = 0;
    loggedRounds.clear();
    el.onlineLog.innerHTML = '<div class="empty-log">出招后，这里会显示每一步结算。</div>';
    showGame();
  }

  function onRoundState(msg) {
    ruleset = msg.ruleset || "standard";
    document.getElementById("gameRuleset").textContent = ruleset === "melee" ? "肉搏模式" : "标准模式";
    started = true;
    gameover = !!msg.gameover;
    if (msg.isOwner !== undefined) isOwner = !!msg.isOwner;
    adminMode = !!msg.adminMode;
    spectatorMode = !!msg.spectatorMode;
    adminSuper = !!msg.adminSuper;
    modifyHp = msg.modifyHp !== false;
    modifySkill = msg.modifySkill !== false;
    round = msg.round;
    ruleset = msg.ruleset === "melee" ? "melee" : "standard";
    players = msg.players || [];
    mySeat = msg.seat == null ? null : msg.seat;
    adminSeats = Array.isArray(msg.adminSeats) ? msg.adminSeats.slice() : [];
    intentionallyLeft = false;
    reconnectAttempts = 0;
    saveSession();
    selectedOption = null;
    selectedTarget = null;
    selectedTargets = [];
    movedSeats = new Set(msg.submittedSeats || []);

    const controlled = [];
    if (mySeat != null) controlled.push(mySeat);
    adminSeats.forEach(function (seat) {
      if (controlled.indexOf(seat) < 0) controlled.push(seat);
    });
    // 管理员可以操作所有“管理”类座位
    if (isOwner) {
      players.forEach(function (p, seat) {
        if (p.role === "manager" && controlled.indexOf(seat) < 0) controlled.push(seat);
      });
    }
    if (pendingControlSeat != null && controlled.indexOf(pendingControlSeat) >= 0) {
      controlSeat = pendingControlSeat;
      pendingControlSeat = null;
    } else if (controlSeat == null || controlled.indexOf(controlSeat) < 0) {
      controlSeat = mySeat != null ? mySeat : (adminSeats.length ? adminSeats[0] : null);
    }

    submitted = controlSeat != null && movedSeats.has(controlSeat);
    myTurn = !gameover &&
      controlSeat != null &&
      players[controlSeat] &&
      players[controlSeat].alive;

    if (msg.lastRound && !loggedRounds.has(msg.lastRound.round)) {
      loggedRounds.add(msg.lastRound.round);
      logRounds.push(msg.lastRound);
      lastRound = msg.lastRound;
    } else {
      lastRound = null;
    }

    showGame();
    renderBoard();
    renderLog();
    renderChoice();
    renderAdmin();

    if (lastRound) showReveal(lastRound, false);
  }

  function onMoveReceived(msg) {
    movedSeats.add(msg.seat);
    if (msg.seat === controlSeat) submitted = true;
    renderBoard();
    renderChoice();
  }

  function onPlayerLeft(msg) {
    if (players[msg.seat]) {
      players[msg.seat].connected = false;
      players[msg.seat].isAI = true;
      players[msg.seat].name = msg.name || players[msg.seat].name;
    }
    renderBoard();
  }

  function onPlayerReconnected(msg) {
    if (players[msg.seat]) {
      players[msg.seat].connected = true;
      players[msg.seat].isAI = false;
      players[msg.seat].name = msg.name || players[msg.seat].name;
    }
    renderBoard();
  }

  function onGameover(msg) {
    gameover = true;
    started = false;
    if (msg.isOwner !== undefined) isOwner = !!msg.isOwner;
    if (msg.adminMode !== undefined) adminMode = !!msg.adminMode;
    if (msg.adminSuper !== undefined) adminSuper = !!msg.adminSuper;
    adminSuper = false;
    myTurn = false;
    submitted = false;
    if (msg.lastRound && !loggedRounds.has(msg.lastRound.round)) {
      loggedRounds.add(msg.lastRound.round);
      logRounds.push(msg.lastRound);
      renderLog();
    }
    if (msg.players) players = msg.players;
    if (msg.initialPlayers && Array.isArray(msg.snapshots) && msg.snapshots.length) {
      replayData = {
        room: roomCode,
        winner: msg.winner,
        ranking: msg.ranking,
        initialPlayers: msg.initialPlayers,
        snapshots: msg.snapshots,
        history: msg.history || [],
        maxRounds: msg.maxRounds
      };
    }
    renderBoard();
    renderChoice();
    renderAdmin();

    if (msg.lastRound) {
      pendingEnd = msg;
      showReveal(msg.lastRound, true);
    } else {
      renderEnd(msg);
    }
  }

  /* ------------------------------------------------------------------ *
   * 大厅
   * ------------------------------------------------------------------ */

  function renderLobby() {
    el.roomCode.textContent = roomCode;
    el.closeRoomBtn.hidden = !isOwner;
    el.slotList.innerHTML = "";
    slots.forEach(function (slot, index) {
      const row = document.createElement("div");
      row.className = "slot-row";

      let tag = "";
      let tagClass = "";
      if (slot.type === "ai") {
        tag = "机器"; tagClass = "ai";
      } else if (slot.taken && index === 0) {
        tag = "房主"; tagClass = "owner";
      } else if (slot.taken) {
        tag = "已加入"; tagClass = "ready";
      } else {
        tag = "等待加入"; tagClass = "empty";
      }

      const canRemove = isOwner && slot.id !== "s0" &&
        !(slot.type === "player" && slot.taken);
      row.innerHTML =
        '<div class="slot-seat">' + (index + 1) + "</div>" +
        '<div class="slot-main">' +
          '<div class="slot-name">' + escapeHtml(slot.name) + "</div>" +
          '<div class="slot-meta">' + (slot.type === "ai" ? "服务器 AI · " + (slot.personalityName || "默认") : "人类玩家") + "</div>" +
        "</div>" +
        '<span class="slot-tag ' + tagClass + '">' + tag + "</span>" +
        (isOwner && slot.type === "ai" ? '<button class="slot-load" data-seat="' + index + '" title="随机名字">⭯</button>' : "") +
        (canRemove ? '<button class="slot-remove" data-slot="' + escapeHtml(slot.id) + '">移除</button>' : "");
      el.slotList.appendChild(row);
    });

    el.slotList.querySelectorAll(".slot-remove").forEach(function (btn) {
      btn.addEventListener("click", function () {
        send({ type: "remove_slot", slotId: btn.getAttribute("data-slot") });
      });
    });

    el.slotList.querySelectorAll(".slot-load").forEach(function (btn) {
      btn.addEventListener("click", function () {
        send({ type: "admin_rename_ai", seat: Number(btn.getAttribute("data-seat")) });
      });
    });

    el.slotActions.hidden = !isOwner;
    el.startBtn.hidden = !isOwner;
    el.addAiBtn.disabled = slots.length >= 8;
    el.addPlayerBtn.disabled = slots.length >= 8;
    el.startBtn.disabled = slots.length < 2 ||
      slots.some(function (s) { return s.type === "player" && !s.taken; });

    if (isOwner) {
      el.lobbyHint.textContent = slots.length < 2
        ? "至少添加 2 个座位。"
        : (slots.some(function (s) { return s.type === "player" && !s.taken; })
          ? "还有玩家空位没有加入，等待玩家用房间号加入。"
          : "可以开始了。");
      el.lobbyHint.className = "online-msg ok";
    } else {
      el.lobbyHint.textContent = "等待房主开始游戏。";
      el.lobbyHint.className = "online-msg ok";
    }
  }

  /* ------------------------------------------------------------------ *
   * 对局渲染
   * ------------------------------------------------------------------ */

  function renderAdmin() {
    if (!el.adminToggleBtn || !el.adminPanel) return;

    el.adminToggleBtn.hidden = !isOwner;
    el.adminToggleBtn.textContent = adminMode ? "管理员模式：开" : "管理员模式：关";
    el.adminPanel.hidden = !(isOwner && adminMode);
    if (el.adminSuperTag) el.adminSuperTag.hidden = !adminSuper;
    if (el.adminToggleGrid) {
      el.adminToggleGrid.querySelectorAll("[data-mod]").forEach(function (btn) {
        const on = btn.getAttribute("data-value") === "true";
        const active = btn.getAttribute("data-mod") === "hp" ? (modifyHp === on) : (modifySkill === on);
        btn.classList.toggle("is-on", active);
      });
    }
  }

  /* ------------------------------------------------------------------ *
   * 管理员头像交互：角色环、右键菜单、Shift+左键
   * ------------------------------------------------------------------ */

  const ROLE_LABEL = { manager: "管理", player: "玩家", machine: "机器" };

  function roleOfSeat(seat) {
    if (players[seat] && players[seat].role) return players[seat].role;
    if (slots[seat] && slots[seat].role) return slots[seat].role;
    return "player";
  }

  let adminMenuCleanup = null;

  function closeAdminMenu() {
    if (adminMenuCleanup) {
      adminMenuCleanup();
      adminMenuCleanup = null;
    }
    const old = document.getElementById("adminContextMenu");
    if (old) old.remove();
    const picker = document.getElementById("adminSkillPicker");
    if (picker) picker.remove();
  }

  function showAdminDialog(title, text, actions) {
    if (!el.adminDialog) return;
    el.adminDialogTitle.textContent = title || "提示";
    el.adminDialogText.textContent = text || "";
    el.adminDialogActions.innerHTML = "";
    (actions || [{ label: "确定" }]).forEach(function (action) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = action.primary ? "primary-btn" : "ghost-btn";
      if (action.dark) btn.classList.add("ghost-btn-dark");
      btn.textContent = action.label;
      btn.addEventListener("click", function () {
        el.adminDialog.hidden = true;
        if (action.onClick) action.onClick();
      });
      el.adminDialogActions.appendChild(btn);
    });
    el.adminDialog.hidden = false;
  }

  /* Shift+左键：管理 ↔ 机器；玩家先做在线检验 */
  function handleAdminShiftClick(seat) {
    if (!adminMode || !isOwner) return;
    const p = players[seat];
    if (!p) return;
    const role = roleOfSeat(seat);

    if (role === "player") {
      if (p.connected !== false) {
        if (!adminSuper) {
          showAdminDialog("无法切换", "该玩家在线，不能直接切换。", [{ label: "确定" }]);
        } else {
          showAdminDialog("无法切换", "该玩家在线。超级管理员可以强制接管。", [
            { label: "取消" },
            {
              label: "仍要接管", primary: true,
              onClick: function () { send({ type: "admin_switch_role", seat: seat, force: true }); }
            }
          ]);
        }
        return;
      }
      send({ type: "admin_switch_role", seat: seat });
      return;
    }

    if (role === "machine") {
      send({ type: "admin_switch_role", seat: seat });
      return;
    }

    // 管理 → 机器：选择人格（继承 / 随机 / 具体）
    const actions = [
      { label: "取消" },
      { label: "继承", onClick: function () { send({ type: "admin_switch_role", seat: seat, mode: "inherit" }); } },
      { label: "随机", onClick: function () { send({ type: "admin_switch_role", seat: seat, mode: "random" }); } }
    ];
    PERSONALITIES.forEach(function (t) {
      actions.push({
        label: t.name,
        onClick: function () { send({ type: "admin_switch_role", seat: seat, mode: t.id }); }
      });
    });
    showAdminDialog("切换为机器", "选择这个座位恢复为机器后的人格：", actions);
  }

  function openAdminContextMenu(seat, event) {
    if (!adminMode || !isOwner) return;
    const p = players[seat];
    if (!p) return;
    closeAdminMenu();

    const role = roleOfSeat(seat);
    const menu = document.createElement("div");
    menu.id = "adminContextMenu";
    menu.className = "admin-context";

    const hpDisabled = !modifyHp;
    menu.innerHTML =
      '<div class="admin-context-head">' +
        '<span class="admin-context-name">' + escapeHtml(p.name) + '</span>' +
        '<span class="admin-role-chip role-' + role + '">' + ROLE_LABEL[role] + '</span>' +
      '</div>' +
      (hpDisabled ? '<div class="admin-context-note">攒&HP 修改已关闭</div>' : '') +
      '<div class="admin-context-row' + (hpDisabled ? " is-disabled" : "") + '">' +
        '<span>攒</span>' +
        '<button class="admin-step" data-step="zan-1" type="button">−</button>' +
        '<input type="number" min="0" max="' + Engine.maxZan(ruleset) + '" value="' + p.zan + '" data-field="zan">' +
        '<button class="admin-step" data-step="zan+1" type="button">＋</button>' +
      '</div>' +
      '<div class="admin-context-row' + (hpDisabled ? " is-disabled" : "") + '">' +
        '<span>HP</span>' +
        '<button class="admin-step" data-step="hp-1" type="button">−</button>' +
        '<input type="number" min="0" max="999" value="' + p.hp + '" data-field="hp">' +
        '<button class="admin-step" data-step="hp+1" type="button">＋</button>' +
      '</div>' +
      '<div class="admin-context-row admin-context-skill">' +
        '<span>技能</span>' +
        (role === "manager"
          ? '<button class="admin-skill-btn" type="button" data-role="skill"' + (modifySkill ? "" : " disabled") + '>修改技能</button>'
          : '<span class="admin-context-hint">' + (role === "machine" ? "先 Shift+左键切换为管理" : "玩家角色不可修改") + '</span>') +
      '</div>' +
      (role === "machine"
        ? '<div class="admin-context-row"><span>名字</span><button class="admin-skill-btn" type="button" data-role="rename" title="随机名字">⭯</button></div>'
        : "");

    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    let left = event.clientX;
    let top = event.clientY;
    left = Math.max(8, Math.min(left, window.innerWidth - rect.width - 8));
    top = Math.max(8, Math.min(top, window.innerHeight - rect.height - 8));
    menu.style.left = left + "px";
    menu.style.top = top + "px";

    menu.querySelectorAll("[data-step]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (!modifyHp) return;
        const step = btn.getAttribute("data-step");
        const field = step.indexOf("hp") === 0 ? "hp" : "zan";
        const delta = step.indexOf("+") >= 0 ? 1 : -1;
        const input = menu.querySelector('[data-field="' + field + '"]');
        const base = input ? (Number(input.value) || 0) : (field === "hp" ? p.hp : p.zan);
        const value = Math.max(0, Math.min(field === "hp" ? 999 : Engine.maxZan(ruleset), base + delta));
        send(field === "hp"
          ? { type: "admin_set_hp", seat: seat, hp: value }
          : { type: "admin_set_zan", seat: seat, zan: value });
        if (input) input.value = value;
      });
    });

    menu.querySelectorAll("input[data-field]").forEach(function (input) {
      input.addEventListener("change", function () {
        if (!modifyHp) return;
        const field = input.getAttribute("data-field");
        const value = Math.max(0, Math.min(Number(input.max), Number(input.value) || 0));
        input.value = value;
        send(field === "hp"
          ? { type: "admin_set_hp", seat: seat, hp: value }
          : { type: "admin_set_zan", seat: seat, zan: value });
      });
    });

    const skillBtn = menu.querySelector('[data-role="skill"]');
    if (skillBtn) {
      skillBtn.addEventListener("click", function () {
        if (!modifySkill) return;
        openSkillPicker(seat, menu);
      });
    }
    const renameBtn = menu.querySelector('[data-role="rename"]');
    if (renameBtn) {
      renameBtn.addEventListener("click", function () {
        send({ type: "admin_rename_ai", seat: seat });
        closeAdminMenu();
      });
    }

    // 点击菜单/技能小窗外关闭
    setTimeout(function () {
      function onDoc(event2) {
        if (menu.contains(event2.target)) return;
        const picker = document.getElementById("adminSkillPicker");
        if (picker && picker.contains(event2.target)) return;
        closeAdminMenu();
      }
      document.addEventListener("mousedown", onDoc);
      adminMenuCleanup = function () {
        document.removeEventListener("mousedown", onDoc);
      };
    }, 0);
  }

  /* 技能小窗口：四行分类 + 悬浮说明 */
  function openSkillPicker(seat, anchor) {
    const old = document.getElementById("adminSkillPicker");
    if (old) old.remove();
    const p = players[seat];
    if (!p) return;

    const picker = document.createElement("div");
    picker.id = "adminSkillPicker";
    picker.className = "admin-skill-picker";

    const engineState = {
      players: players.map(function (x) {
        return {
          id: x.id, name: x.name, hp: x.hp, zan: x.zan, infinity: !!x.infinity,
          flaw: x.flaw || 0, pendingFlaw: x.pendingFlaw || 0, alive: !!x.alive
        };
      }),
      ruleset: ruleset,
      phase: "choosing"
    };
    const legal = Engine.getLegalActions(engineState, p.id).map(function (o) { return o.type; });
    const groups = [
      { title: "攒类", types: Engine.ACTION_GROUPS[0].types },
      { title: "攻击类", types: Engine.ACTION_GROUPS[1].types.concat(Engine.ACTION_GROUPS[2].types) },
      { title: "防御类", types: Engine.ACTION_GROUPS[3].types },
      { title: "其它类", types: Engine.ACTION_GROUPS[4].types }
    ];

    picker.innerHTML = '<div class="skill-picker-title">' + escapeHtml(p.name) + ' · 选择本回合技能</div>' +
      groups.map(function (group) {
        return '<div class="skill-group"><span class="skill-group-label">' + group.title + '</span>' +
          '<div class="skill-chips">' + group.types.map(function (type) {
            const def = Engine.ACTIONS[type];
            if (!def || !Engine.allowedInRuleset(ruleset, type)) return "";
            const ok = legal.indexOf(type) >= 0;
            return '<button type="button" class="skill-chip' + (ok ? "" : " is-locked") +
              '" data-type="' + type + '"' + (ok ? "" : " disabled") + ">" + escapeHtml(def.name) + "</button>";
          }).join("") + "</div></div>";
      }).join("") +
      '<div class="skill-desc" id="adminSkillDesc">悬浮在技能上查看说明。</div>';

    document.body.appendChild(picker);
    if (anchor) {
      const rect = anchor.getBoundingClientRect();
      let left = rect.right + 10;
      let top = rect.top;
      const pr = picker.getBoundingClientRect();
      left = Math.max(8, Math.min(left, window.innerWidth - pr.width - 8));
      top = Math.max(8, Math.min(top, window.innerHeight - pr.height - 8));
      picker.style.left = left + "px";
      picker.style.top = top + "px";
    }

    const desc = picker.querySelector("#adminSkillDesc");
    let hoverTimer = null;
    picker.querySelectorAll(".skill-chip").forEach(function (chip) {
      chip.addEventListener("mouseenter", function () {
        const type = chip.getAttribute("data-type");
        const def = Engine.ACTIONS[type];
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(function () {
          desc.textContent = def ? def.desc : "";
        }, 550);
      });
      chip.addEventListener("mouseleave", function () {
        clearTimeout(hoverTimer);
      });
      chip.addEventListener("click", function () {
        if (chip.disabled) return;
        send({ type: "admin_set_move", seat: seat, action: { type: chip.getAttribute("data-type") } });
        closeAdminMenu();
      });
    });
  }
  function onlineHistory(seat) {
    const p = players[seat];
    if (!p) return "";
    const rows = [];
    logRounds.slice(-5).forEach(function (r) {
      const a = (r.actions || []).find(function (x) { return x.playerId === p.id; });
      if (!a) return;
      let target = "";
      if (a.targets && a.targets.length) target = " → " + a.targets.map(nameOf).join("、");
      else if (a.target) target = " → " + nameOf(a.target);
      else if (a.category === "defense") target = " → 自身";
      else if (a.type === "selfdestruct") target = " → 邻位";
      rows.push('<div class="history-row"><b>第' + r.round + "回合</b> " +
        escapeHtml(a.name) + escapeHtml(target) + "</div>");
    });
    if (!rows.length) rows.push('<div class="history-row muted">还没有历史出招。</div>');
    return '<div class="history-title">' + escapeHtml(p.name) + " · 最近出招</div>" + rows.join("");
  }

  /* 依次按 S U P E R 进入超级管理员（仅管理员模式 + 房主） */
  let superBuffer = "";
  let superTimer = null;
  function trackSuperKeys(key) {
    if (!adminMode || !isOwner || adminSuper) return;
    const k = String(key || "").toLowerCase();
    if (!/^[a-z]$/.test(k)) { superBuffer = ""; return; }
    if (superBuffer === "" && k !== "s") return;
    if (k === "super"[superBuffer.length]) {
      superBuffer += k;
      clearTimeout(superTimer);
      superTimer = setTimeout(function () { superBuffer = ""; }, 2500);
      if (superBuffer === "super") {
        superBuffer = "";
        send({ type: "admin_super", enabled: true });
        selectedOption = null;
        selectedTarget = null;
        selectedTargets = [];
        renderChoice();
        renderBoard();
        el.onlineChoiceHint.textContent = "已进入超级管理员模式（本局结束后自动退出）。";
      }
    } else {
      superBuffer = "";
    }
  }
  function handleSeatClick(seat, event) {
    const p = players[seat];
    if (!p) return;

    // Shift+左键：管理 ↔ 机器 / 玩家在线检验
    if (adminMode && isOwner && event && event.shiftKey) {
      handleAdminShiftClick(seat);
      return;
    }

    if (selectedOption && selectedOption.needsTarget &&
        p.alive && seat !== controlSeat) {
      if (selectedOption.needsTwoTargets) {
        const idx = selectedTargets.indexOf(p.id);
        if (idx >= 0) selectedTargets.splice(idx, 1);
        else {
          if (selectedTargets.length >= 2) selectedTargets.shift();
          selectedTargets.push(p.id);
        }
      } else {
        selectedTarget = p.id;
      }
      renderChoice();
      renderBoard();
      return;
    }

    if (adminMode && isOwner) {
      // 左键不再弹出“接管”，只切换“管理”座位的当前操作目标
      const role = roleOfSeat(seat);
      if (seat === mySeat || role === "manager") {
        setControlSeat(seat);
      } else {
        el.onlineChoiceHint.textContent = "Shift+左键切换角色，右键修改攒/HP/技能。";
      }
      return;
    }

    el.onlineChoiceHint.textContent = selectedOption
      ? "这个技能不需要目标。"
      : "先选择一个需要目标的技能，再点击头像。";
  }

  function handleSeatContextMenu(seat, event) {
    openAdminContextMenu(seat, event);
  }
  function renderCircleBoard() {
    let centerMode = "选择技能：点击卡牌或按字母键";
    let centerHint = "Enter 确认 / Esc 取消";
    if (adminMode && isOwner) {
      centerHint = "Shift+左键切换角色 · 右键修改攒/HP/技能 · Esc 关闭";
    }
    if (selectedOption && selectedOption.disabled) {
      centerMode = "技术性爆炸警戒";
      centerHint = "Enter 确认，立刻出局 / Esc 取消";
    } else if (selectedOption && selectedOption.needsTarget) {
      centerMode = "选择目标：点击头像或数字键";
      centerHint = "已选「" + selectedOption.name + "」 · Esc 取消";
    } else if (adminMode && controlSeat != null && controlSeat !== mySeat) {
      centerMode = "管理员操作：" + (players[controlSeat] ? players[controlSeat].name : controlSeat);
      centerHint = "Shift+左键切换角色 · 右键修改 · Esc 返回";
    }

    const roles = {};
    players.forEach(function (x, i) { roles[i] = x.role || roleOfSeat(i); });

    BoBoZanBoard.render(el.onlineArena, players, {
      mySeat: controlSeat,
      activeSeat: controlSeat,
      round: round,
      selectedTarget: selectedTarget,
      selectedTargets: selectedTargets,
      adminSeats: adminSeats,
      adminMode: adminMode,
      roles: roles,
      centerTitle: "",
      centerMode: centerMode,
      centerHint: centerHint,
      history: onlineHistory,
      onSeatClick: handleSeatClick,
      onSeatContextMenu: handleSeatContextMenu
    });
  }

  function renderBoard() {
    if (el.onlineSaveTopBtn) {
      el.onlineSaveTopBtn.hidden = !(roomCode && (started || gameover));
    }
    if (el.onlineEndTopBtn) {
      el.onlineEndTopBtn.hidden = !(isOwner && started && !gameover);
    }
    if (el.onlineNextRoundBtn) {
      el.onlineNextRoundBtn.hidden = !(spectatorMode && !gameover);
    }
    if (el.onlineSpectatorExitBtn) {
      el.onlineSpectatorExitBtn.hidden = !(spectatorMode && !gameover);
      el.onlineSpectatorExitBtn.textContent = isOwner ? "强制结束本局" : "退出观战";
    }
    if (!players.length) return;
    if (window.BoBoZanBoard && BoBoZanBoard.getSettings().layout === "circle") {
      renderCircleBoard();
      return;
    }
    el.onlineArena.className = "arena arena-" + players.length;
    el.onlineArena.innerHTML = "";

    const arenaOrder = players.map(function (_, i) { return i; }).sort(function (a, b) {
      const aliveA = players[a].alive ? 0 : 1;
      const aliveB = players[b].alive ? 0 : 1;
      return (aliveA - aliveB) || (a - b);
    });
    arenaOrder.forEach(function (index) {
      const p = players[index];
      const card = document.createElement("article");
      const isMe = index === controlSeat;
      const active = isMe && myTurn && !submitted && !gameover;
      card.className = "player-card" +
        (p.alive ? "" : " is-dead") +
        (active ? " is-turn" : "");

      let hpPips = "";
      for (let i = 0; i < 6; i++) {
        hpPips += '<span class="hp-pip' + (i < p.hp ? " is-full" : "") + '"></span>';
      }

      const chips = [];
      if (!p.alive) chips.push('<span class="status-chip status-dead">已倒下</span>');
      if (p.infinity) chips.push('<span class="status-chip status-inf">无限攒</span>');
      if (p.fistsReceived) chips.push('<span class="status-chip">' + (p.hasFist ? "👊 持拳" : "已用拳") + "</span>");
      if (p.flaw > 0) chips.push('<span class="status-chip status-flaw">破绽 ×' + p.flaw + "</span>");
      if (p.pendingFlaw > 0) chips.push('<span class="status-chip status-flaw-pending">破绽待生效 ×' + p.pendingFlaw + "</span>");
      if (!chips.length) chips.push('<span class="status-chip status-none">正常</span>');

      let secret = "";
      if (p.connected === false) secret = "离线 · AI 托管";
      else if (movedSeats.has(index) || (isMe && submitted)) secret = "已出招";
      else if (p.isAI && !gameover) secret = "电脑";

      const role = p.isAI
        ? (p.connected === false ? "OFFLINE · AI" : ("CPU" + (p.personalityName ? " · " + p.personalityName : "")))
        : (isMe ? "YOU" : "PLAYER " + (index + 1));

      card.innerHTML =
        '<div class="player-head">' +
          '<div class="avatar avatar-' + (index % 4) + '">' + escapeHtml(p.name.slice(0, 1)) + "</div>" +
          '<div class="player-id">' +
            '<div class="player-name">' + escapeHtml(p.name) + "</div>" +
            '<div class="player-role">' + role + "</div>" +
          "</div>" +
          '<div class="zan-badge' + (p.infinity ? " is-inf" : "") + '">' +
            '<span class="zan-coin"></span><span class="zan-num">' + (p.infinity ? "∞" : p.zan) + "</span>" +
          "</div>" +
        "</div>" +
        '<div class="hp-row"><span class="hp-label">HP</span><div class="hp-pips">' + hpPips + '</div><span class="hp-num">' + p.hp + "/6</span></div>" +
        '<div class="status-row">' + chips.join("") + "</div>" +
        '<div class="card-foot"><span class="secret-tag">' + secret + "</span><span class=\"defense-tag\"></span></div>";

      if (adminMode) card.className += " role-" + (p.role || (p.isAI ? "machine" : "player"));
      const avatar = card.querySelector(".avatar");
      if (avatar) {
        avatar.addEventListener("click", function (event) { handleSeatClick(index, event); });
        avatar.addEventListener("contextmenu", function (event) {
          if (adminMode && isOwner) {
            event.preventDefault();
            handleSeatContextMenu(index, event);
          }
        });
      }

      el.onlineArena.appendChild(card);
    });

    if (el.onlineRoundHeading) el.onlineRoundHeading.textContent = "第 " + round + " 回合";
    el.onlinePhase.textContent = gameover ? "对局结束" : (submitted ? "等待其他玩家" : "选择操作");
  }

  function renderLog() {
    if (!logRounds.length) {
      el.onlineLog.innerHTML = '<div class="empty-log">出招后，这里会显示每一步结算。</div>';
      el.onlineLogTag.textContent = "等待出招";
      return;
    }
    el.onlineLog.innerHTML = logRounds.map(function (r) {
      return '<div class="log-round">' +
        '<div class="log-round-head"><span>第 ' + r.round + ' 回合</span>' +
        '<span class="log-round-actions">' + escapeHtml((r.actions || []).map(function (a) { return a.name; }).join(" / ")) + "</span></div>" +
        (r.log || []).map(function (line) {
          return '<div class="log-line kind-' + (line.kind || "info") + '">' + escapeHtml(line.text) + "</div>";
        }).join("") +
      "</div>";
    }).join("");
    el.onlineLogTag.textContent = "共 " + logRounds.length + " 回合";
    el.onlineLog.scrollTop = el.onlineLog.scrollHeight;
  }

  /* ------------------------------------------------------------------ *
   * 操作面板
   * ------------------------------------------------------------------ */

  function mirrorState() {
    return {
      phase: "choosing",
      round: round,
      ruleset: ruleset,
      players: players.map(function (p) {
        return {
          id: p.id, name: p.name, hp: p.hp, maxHp: 6, zan: p.zan,
          infinity: p.infinity, flaw: p.flaw, pendingFlaw: p.pendingFlaw,
          hasFist: !!p.hasFist, fistsReceived: Number(p.fistsReceived) || 0,
          chargedRound: p.chargedRound == null ? null : p.chargedRound,
          alive: p.alive, defense: null
        };
      }),
      history: []
    };
  }

  function currentPlayer() {
    return controlSeat != null ? players[controlSeat] : null;
  }

  function deadTargetSelected(p) {
    if (!selectedOption || selectedOption.disabled || selectedOption.needsTwoTargets ||
      !selectedOption.needsTarget || !selectedTarget || !p) return false;
    const target = players.find(function (x) { return x.id === selectedTarget; });
    return !!target && target.id !== p.id && !target.alive;
  }

  function technicalSelection(p) {
    return !!selectedOption && (selectedOption.disabled || deadTargetSelected(p));
  }

  function setControlSeat(seat) {
    controlSeat = seat;
    submitted = seat != null && movedSeats.has(seat);
    myTurn = !gameover && seat != null && players[seat] && players[seat].alive;
    selectedOption = null;
    selectedTarget = null;
    selectedTargets = [];
    renderChoice();
    renderBoard();
    renderAdmin();
  }

  function buildDisplayOptions(p, legal) {
    const legalMap = new Map();
    legal.forEach(function (opt) { legalMap.set(opt.type + (opt.dual ? ":dual" : ""), opt); });
    const others = players.filter(function (x) { return x.alive && x.id !== p.id; });
    const list = [];

    function add(type, extra) {
      extra = extra || {};
      const def = Engine.ACTIONS[type];
      if (!def) return;
      if (extra.dual && players.length < 3) return;
      if (extra.dual && others.length < 2) return;
      if (!Engine.allowedInRuleset(ruleset, type)) return;
      if (type === "zanInf" && p.infinity) return;
      const legalOpt = legalMap.get(type + (extra.dual ? ":dual" : ""));
      list.push({
        type: type,
        name: def.name,
        category: def.category,
        brief: def.brief,
        desc: def.desc,
        cost: legalOpt ? legalOpt.cost : (p.infinity ? 0 : (extra.cost != null ? extra.cost : def.cost)),
        needsTarget: legalOpt ? legalOpt.needsTarget : def.target === "enemy",
        needsTwoTargets: !!extra.needTwoTargets,
        dual: !!extra.dual,
        disabled: !legalOpt,
        order: Engine.UI_ORDER.indexOf(type) + (extra.dual ? 0.5 : 0)
      });
    }

    if (p.flaw > 0) { add("selfdestruct"); add("noop"); return list; }
    add("zan"); add("zan10"); add("zanInf");
    add("dian"); add("dao"); add("qiang");
    add("qiang", { dual: true, needTwoTargets: true, cost: 2 });
    add("buyFist"); add("chargeFist"); add("punch"); add("taunt");
    add("fireball"); add("haixiao"); add("chui"); add("sheshen"); add("nuke");
    add("defense"); add("reflect"); add("dodge"); add("gaofang"); add("wave"); add("xiwang"); add("closure"); add("barrier");
    add("absorb"); add("selfdestruct"); add("noop");
    add("buyFist"); add("chargeFist"); add("punch"); add("taunt");
    return list.sort(function (a, b) { return a.order - b.order; });
  }

  function renderChoice() {
    const choicePanel = el.onlineActionGrid.closest(".choice-panel");
    el.onlineSelected.classList.remove("is-warning");
    el.onlineConfirm.classList.remove("is-technical");
    el.onlineConfirm.textContent = "确认出招";
    if (choicePanel) choicePanel.classList.remove("is-danger");

    if (spectatorMode && started && !gameover) {
      el.onlineChoiceTitle.textContent = "观看模式";
      el.onlineChoiceHint.textContent = "所有真人已阵亡，AI 会继续对局；点击「下一回合」或按 Enter 观看。";
      el.onlineChoiceTag.textContent = "观看";
      el.onlineActionGrid.innerHTML = "";
      el.onlineTargetArea.hidden = true;
      el.onlineSelected.textContent = "—";
      el.onlineConfirm.disabled = true;
      return;
    }

    if (gameover || started === false) {
      el.onlineChoiceTitle.textContent = gameover ? "对局结束" : "等待房主开始";
      el.onlineChoiceHint.textContent = gameover ? "本局已经结束。" : "房主开始后进入对局。";
      el.onlineChoiceTag.textContent = "联机";
      el.onlineActionGrid.innerHTML = "";
      el.onlineTargetArea.hidden = true;
      el.onlineSelected.textContent = "—";
      el.onlineConfirm.disabled = true;
      return;
    }

    if (controlSeat == null) {
      el.onlineChoiceTitle.textContent = "观察者模式";
      el.onlineChoiceHint.textContent = "你把控制权交给了 AI。可以从管理员面板接管某个机器座位。";
      el.onlineChoiceTag.textContent = "管理员";
      el.onlineActionGrid.innerHTML = "";
      el.onlineTargetArea.hidden = true;
      el.onlineSelected.textContent = "—";
      el.onlineConfirm.disabled = true;
      return;
    }

    const p = currentPlayer();
    if (!p) {
      el.onlineChoiceTitle.textContent = "等待中";
      el.onlineChoiceHint.textContent = "正在等待本回合信息。";
      el.onlineActionGrid.innerHTML = "";
      el.onlineTargetArea.hidden = true;
      el.onlineSelected.textContent = "—";
      el.onlineConfirm.disabled = true;
      return;
    }

    if (!p.alive) {
      el.onlineChoiceTitle.textContent = "你已倒下";
      el.onlineChoiceHint.textContent = "等待其他玩家结束对局。";
      el.onlineActionGrid.innerHTML = "";
      el.onlineTargetArea.hidden = true;
      el.onlineSelected.textContent = "—";
      el.onlineConfirm.disabled = true;
      return;
    }

    if (submitted) {
      el.onlineChoiceTitle.textContent = "已出招";
      el.onlineChoiceHint.textContent = "等待其他玩家出招，服务器结算后会公布结果。";
      el.onlineChoiceTag.textContent = "等待";
      el.onlineActionGrid.innerHTML = '<div class="empty-log">已锁定，等待结算…</div>';
      el.onlineTargetArea.hidden = true;
      el.onlineSelected.textContent = "—";
      el.onlineConfirm.disabled = true;
      return;
    }

    el.onlineChoiceTitle.textContent = "你的回合";
    el.onlineChoiceHint.textContent = p.flaw > 0
      ? "你处于破绽：本回合只能自爆或无行动。"
      : "点击操作卡；需要目标的技能会弹出目标选择。";
    el.onlineChoiceTag.textContent = "你的座位 " + (mySeat + 1);

    const mirror = mirrorState();
    const legal = Engine.getLegalActions(mirror, p.id);
    const options = buildDisplayOptions(p, legal);
    displayedOptions = options;

    if (selectedOption && !legal.some(function (o) {
      return o.type + (o.dual ? ":dual" : "") === selectedOption.type + (selectedOption.dual ? ":dual" : "");
    }) && !technicalSelection(p)) {
      selectedOption = null;
      selectedTarget = null;
      selectedTargets = [];
    }

    el.onlineActionGrid.innerHTML = "";
    const groups = (Engine.ACTION_GROUPS || []).slice();
    const groupOf = {};
    groups.forEach(function (g) { g.types.forEach(function (t) { groupOf[t] = g.key; }); });
    const rows = {};
    groups.forEach(function (g) { rows[g.key] = []; });
    options.forEach(function (opt) {
      const key = groupOf[opt.type] || "utility";
      if (!rows[key]) rows[key] = [];
      rows[key].push(opt);
    });
    groups.forEach(function (g) {
      if (!rows[g.key] || !rows[g.key].length) return;
      const row = document.createElement("div");
      row.className = "action-row";
      row.innerHTML = '<div class="action-row-label">' + escapeHtml(g.name) + "</div>" +
        '<div class="action-row-cards"></div>';
      const cardBox = row.querySelector(".action-row-cards");
      rows[g.key].forEach(function (opt) {
        const btn = document.createElement("button");
        const selected = selectedOption && opt.type === selectedOption.type && opt.dual === selectedOption.dual;
        btn.type = "button";
        btn.className = "action-card cat-" + opt.category +
          (selected ? " is-selected" : "");
        btn.disabled = opt.disabled;
        btn.dataset.actionType = opt.type;
        btn.dataset.actionName = opt.name;
        btn.setAttribute("aria-label", opt.name + "，快捷键 Shift+" +
          ((window.BoBoZanHotkeys && window.BoBoZanHotkeys.keyFor(opt.type, opt.dual)) || ""));
        btn.innerHTML =
          '<span class="action-top"><span class="action-name"><span class="action-key">' +
            escapeHtml((window.BoBoZanHotkeys && window.BoBoZanHotkeys.shortcutFor(opt.type, opt.dual)) || "") +
            "</span>" + escapeHtml(opt.name) + "</span>" +
          '<span class="action-cost">' + (opt.cost === 0 ? "免费" : opt.cost + " 攒") + "</span></span>" +
          '<span class="action-brief">' + escapeHtml(opt.brief || "") + "</span>" +
          '<span class="action-desc">' + escapeHtml(opt.desc || "") + "</span>";
        btn.addEventListener("click", function () {
          if (opt.disabled) return;
          selectDisplayedOption(opt, p);
        });
        if (window.BoBoZanSkillTooltip) {
          window.BoBoZanSkillTooltip.attach(btn, opt);
        }
        cardBox.appendChild(btn);
      });
      el.onlineActionGrid.appendChild(row);
    });

    renderTargetArea(p);
    renderSelectedLine();
    el.onlineConfirm.disabled = !canConfirm();
  }

  function selectDisplayedOption(opt, p) {
    selectedOption = opt;
    selectedTarget = null;
    selectedTargets = [];
    const targetPool = opt.needsTwoTargets ? othersFor(p) :
      (p ? players.filter(function (x) { return x.id !== p.id; }) : []);
    if (opt.disabled) {
      selectedTarget = null;
      selectedTargets = [];
    } else if (opt.needsTwoTargets) {
      selectedTargets = targetPool.slice(0, 2).map(function (x) { return x.id; });
    } else if (opt.needsTarget) {
      selectedTarget = targetPool.length === 1 ? targetPool[0].id : null;
    }
    renderChoice();
    renderBoard();
  }

  function othersFor(p) {
    return players.filter(function (x) { return x.alive && x.id !== p.id; });
  }

  function renderTargetArea(p) {
    if (!selectedOption || selectedOption.disabled || !selectedOption.needsTarget) {
      el.onlineTargetArea.hidden = true;
      return;
    }
    const others = selectedOption.needsTwoTargets
      ? othersFor(p)
      : players.filter(function (x) { return x.id !== p.id; });
    if (!others.length) { el.onlineTargetArea.hidden = true; return; }

    if (!selectedOption.needsTwoTargets && others.length === 1) {
      selectedTarget = others[0].id;
    }

    const multi = selectedOption.needsTwoTargets;
    el.onlineTargetArea.hidden = false;
    el.onlineTargetArea.innerHTML =
      '<div class="target-label">' + (multi ? "选择两名目标（当前 " + selectedTargets.length + "/2）" : "选择目标") + "</div>" +
      '<div class="target-list">' +
        others.map(function (t) {
          const on = multi ? selectedTargets.indexOf(t.id) >= 0 : selectedTarget === t.id;
          const fixedNumber = players.indexOf(t) + 1;
          const targetKey = multi ? String(fixedNumber) : "⇧" + fixedNumber;
          return '<button type="button" class="target-btn' + (on ? " is-selected" : "") +
            (t.alive ? "" : " is-dead") + '" data-target="' + escapeHtml(t.id) + '"' +
            (t.alive ? "" : " disabled") +
            '><span class="target-key">' + targetKey + "</span>" + escapeHtml(t.name) +
            (t.alive ? "" : "<small>已阵亡</small>") + "</button>";
        }).join("") +
      "</div>";

    el.onlineTargetArea.querySelectorAll(".target-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.getAttribute("data-target");
        if (multi) {
          const idx = selectedTargets.indexOf(id);
          if (idx >= 0) selectedTargets.splice(idx, 1);
          else {
            if (selectedTargets.length >= 2) selectedTargets.shift();
            selectedTargets.push(id);
          }
        } else {
          selectedTarget = id;
        }
        renderChoice();
        renderBoard();
      });
    });
  }

  function renderSelectedLine() {
    if (!selectedOption) {
      el.onlineSelected.textContent = "尚未选择操作";
      return;
    }
    const choicePanel = el.onlineActionGrid.closest(".choice-panel");
    if (selectedOption.disabled) {
      el.onlineChoiceHint.textContent = "⚠ 已选择不可用技能。再按 Enter 或点击右侧按钮将触发技术性爆炸并立即出局。";
      el.onlineSelected.textContent = "⚠ 技术性爆炸：原技能「" +
        selectedOption.name + "」不可用，确认后立即出局";
      el.onlineSelected.classList.add("is-warning");
      el.onlineConfirm.classList.add("is-technical");
      el.onlineConfirm.textContent = "技术性爆炸";
      if (choicePanel) choicePanel.classList.add("is-danger");
      return;
    }
    if (technicalSelection(currentPlayer())) {
      el.onlineChoiceHint.textContent = "⚠ 单体技能指向了已阵亡玩家。再按 Enter 或点击右侧按钮将触发技术性爆炸。";
      el.onlineSelected.textContent = "⚠ 技术性爆炸：目标「" + nameOf(selectedTarget) +
        "」已阵亡，确认后立即出局";
      el.onlineSelected.classList.add("is-warning");
      el.onlineConfirm.classList.add("is-technical");
      el.onlineConfirm.textContent = "技术性爆炸";
      if (choicePanel) choicePanel.classList.add("is-danger");
      return;
    }
    let line = "已选：" + selectedOption.name + (selectedOption.cost === 0 ? " · 免费" : " · " + selectedOption.cost + " 攒");
    if (selectedOption.needsTwoTargets) {
      line += selectedTargets.length === 2
        ? " · 目标 " + selectedTargets.map(nameOf).join("、")
        : " · 还需选两名目标";
    } else if (selectedOption.needsTarget) {
      line += selectedTarget ? " · 目标 " + nameOf(selectedTarget) : " · 还需选目标";
    }
    el.onlineSelected.textContent = line;
  }

  function nameOf(id) {
    const p = players.find(function (x) { return x.id === id; });
    return p ? p.name : id;
  }

  function canConfirm() {
    if (!selectedOption) return false;
    if (technicalSelection(currentPlayer())) return true;
    if (selectedOption.needsTwoTargets) return selectedTargets.length === 2;
    if (selectedOption.needsTarget) return !!selectedTarget;
    return true;
  }

  function confirmMove() {
    if (!canConfirm() || submitted) return;
    if (!connected) {
      el.onlineChoiceHint.textContent = "连接已断开，正在尝试重连…";
      return;
    }
    const technicalExplosion = technicalSelection(currentPlayer());
    const action = technicalExplosion
      ? { type: "technicalExplosion" }
      : { type: selectedOption.type };
    if (!technicalExplosion && selectedOption.needsTwoTargets) action.targets = selectedTargets.slice();
    else if (!technicalExplosion && selectedOption.needsTarget) action.target = selectedTarget;

    send({ type: "move", seat: controlSeat, action: action });
    submitted = true;
    selectedOption = null;
    selectedTarget = null;
    selectedTargets = [];
    renderBoard();
    renderChoice();
  }

  /* ------------------------------------------------------------------ *
   * 揭晓 / 结束
   * ------------------------------------------------------------------ */

  function showReveal(roundData, isFinal) {
    revealFinal = !!isFinal;
    el.onlineRevealTitle.textContent = "第 " + roundData.round + " 回合 · 揭晓";
    el.onlineRevealPhase.textContent = isFinal ? "最终回合" : "结算完成";
    el.onlineRevealActions.className = "reveal-actions reveal-" + players.length;

    const order = (roundData.actions || []).map(function (action, index) { return index; }).sort(function (a, b) {
      const aliveA = roundData.actions[a].aliveAtStart !== false;
      const aliveB = roundData.actions[b].aliveAtStart !== false;
      if (aliveA !== aliveB) return aliveA ? -1 : 1;
      return a - b;
    });

    el.onlineRevealActions.innerHTML = order.map(function (index) {
      const action = roundData.actions[index];
      const p = players[index];
      const dead = action.aliveAtStart === false;
      return '<div class="reveal-action cat-' + (dead ? "special" : action.category) + '">' +
        '<div class="reveal-player">' + escapeHtml(p ? p.name : ("座位 " + (index + 1))) + "</div>" +
        '<div class="reveal-name">' + escapeHtml(dead ? "死亡" : action.name) + "</div>" +
        '<div class="reveal-target">' + escapeHtml(dead ? "—" : targetText(action)) + "</div>" +
      "</div>";
    }).join("");

    el.onlineRevealLog.innerHTML = (roundData.log || []).map(function (line) {
      return '<div class="log-line kind-' + (line.kind || "info") + '">' + escapeHtml(line.text) + "</div>";
    }).join("");
    el.onlineRevealBtn.textContent = isFinal ? "查看结果" : (spectatorMode ? "继续下一回合" : "继续");
    if (el.onlineRevealExitBtn) {
      const show = spectatorMode && !isFinal;
      el.onlineRevealExitBtn.hidden = !show;
      el.onlineRevealExitBtn.textContent = isOwner ? "强制结束本局" : "退出观战";
    }
    el.onlineReveal.hidden = false;
  }

  function targetText(action) {
    if (action.targets && action.targets.length) return "目标 " + action.targets.map(nameOf).join("、");
    if (action.target) return "目标 " + nameOf(action.target);
    if (action.category === "defense") return "自身";
    if (action.type === "selfdestruct") return "邻位";
    if (action.type === "haixiao" || action.type === "chui" ||
        action.type === "sheshen" || action.type === "nuke") {
      return action.aoeForm === "single" ? "单体（唯一敌人）" : "全体敌人";
    }
    return "—";
  }

  function renderEnd(msg) {
    const winner = msg.winner ? (players.find(function (p) { return p.id === msg.winner; }) || null) : null;
    if (!winner) {
      el.onlineEndTitle.textContent = "并列";
      el.onlineEndSub.textContent = (msg.ranking || []).some(row => row.alive)
        ? "达到回合上限，存活玩家先比较血量，血量相同再比较攒数，两项相同则并列。" : "无人独占胜出。";
    } else if (winner.id === (currentPlayer() ? currentPlayer().id : "")) {
      el.onlineEndTitle.textContent = "你赢了";
      el.onlineEndSub.textContent = "你活到了最后。";
    } else {
      el.onlineEndTitle.textContent = winner.name + " 获胜";
      el.onlineEndSub.textContent = "后倒下的人更接近胜利。";
    }

    el.onlineEndRanking.innerHTML = (msg.ranking || []).map(function (row) {
      return '<div class="rank-row' + (row.rank === 1 ? " is-first" : "") + '">' +
        '<div class="rank-index">' + row.rank + "</div>" +
        '<div class="rank-name">' + escapeHtml(row.name) + "</div>" +
        '<div class="rank-meta">' + (row.alive ? "存活 · HP " + row.hp : "第 " + row.deathRound + " 回合倒下") + "</div>" +
      "</div>";
    }).join("");

    el.onlineRestartBtn.hidden = !isOwner;
    el.onlineCloseBtn.hidden = !isOwner;
    el.onlineReplayBtn.hidden = !replayData;
    el.onlineSaveBtn.hidden = false;
    if (el.onlineSaveMsg) {
      el.onlineSaveMsg.textContent = "";
      el.onlineSaveMsg.className = "online-msg ok";
    }
    el.onlineEnd.hidden = false;
  }

  function escapeHtml(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ------------------------------------------------------------------ *
   * 键盘快捷键
   * ------------------------------------------------------------------ */

  function handleHotkey(event) {
    const tag = (event.target && event.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const settingsOverlay = document.querySelector("#settingsOverlay");
    if (settingsOverlay && !settingsOverlay.hidden) return;

    // 房间界面：房主按 Enter 直接开始游戏
    if (!el.lobbyScreen.hidden) {
      if (event.key === "Enter" && isOwner) {
        if (el.startBtn && !el.startBtn.disabled) {
          event.preventDefault();
          el.startBtn.click();
        }
      }
      return;
    }

    if (!connected || gameover || submitted || !myTurn) return;

    const p = currentPlayer();
    if (!p || !p.alive) return;

    if (event.key === "Enter") {
      if (!el.onlineConfirm.disabled) {
        event.preventDefault();
        confirmMove();
      }
      return;
    }
    if (event.key === "Escape") {
      if (selectedTarget != null || selectedTargets.length) {
        selectedTarget = null;
        selectedTargets = [];
        renderChoice();
        renderBoard();
        return;
      }
      if (selectedOption) {
        selectedOption = null;
        renderChoice();
        renderBoard();
        return;
      }
      if (adminMode && controlSeat != null && controlSeat !== mySeat) {
        const managerSeat = players.findIndex(function (p) { return p.role === "manager"; });
        controlSeat = managerSeat >= 0 ? managerSeat : (mySeat != null ? mySeat : null);
        renderChoice();
        renderBoard();
        renderAdmin();
      }
      return;
    }

    const hotkeys = window.BoBoZanHotkeys;
    if (hotkeys) {
      const opt = hotkeys.actionByKey(displayedOptions, event.key,
        selectedOption ? (selectedOption.type + (selectedOption.dual ? ":dual" : "")) : "",
        event);
      if (opt) {
        event.preventDefault();
        selectDisplayedOption(opt, p);
        return;
      }
    }

    if (!selectedOption || selectedOption.disabled || !selectedOption.needsTarget) return;
    const others = selectedOption.needsTwoTargets
      ? othersFor(p)
      : players.filter(function (x) { return x.id !== p.id; });
    const num = hotkeys.targetIndexFromEvent(event);
    if (!(num >= 1 && num <= 9)) return;
    if (!selectedOption.needsTwoTargets && others.length > 1 && !event.shiftKey) return;
    const target = players[num - 1];
    if (!target || target.id === p.id) return;
    if (selectedOption.needsTwoTargets && !target.alive) return;

    event.preventDefault();
    if (selectedOption.needsTwoTargets) {
      const idx = selectedTargets.indexOf(target.id);
      if (idx >= 0) selectedTargets.splice(idx, 1);
      else {
        if (selectedTargets.length >= 2) selectedTargets.shift();
        selectedTargets.push(target.id);
      }
    } else {
      selectedTarget = target.id;
    }
    renderChoice();
  }

  /* ------------------------------------------------------------------ *
   * 事件
   * ------------------------------------------------------------------ */

  function init() {
    document.addEventListener("keydown", handleHotkey);
    document.addEventListener("bobozan:settingschange", function () {
      if (!players.length) return;
      renderChoice();
      renderBoard();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        closeAdminMenu();
        if (el.adminDialog && !el.adminDialog.hidden) el.adminDialog.hidden = true;
      }
      if (event.key === "Enter") {
        if (el.adminDialog && !el.adminDialog.hidden) {
          const target = el.adminDialogActions.querySelector(".primary-btn") ||
            el.adminDialogActions.querySelector("button");
          if (target) { event.preventDefault(); target.click(); return; }
        }
        if (!el.onlineReveal.hidden) {
          event.preventDefault();
          el.onlineRevealBtn.click();
          return;
        }
        if (!el.onlineEnd.hidden && isOwner) {
          event.preventDefault();
          el.onlineRestartBtn.click();
          return;
        }
        if (spectatorMode && !gameover && el.onlineReveal.hidden) {
          event.preventDefault();
          send({ type: "next_round" });
          return;
        }
      }
      if (!event.shiftKey) trackSuperKeys(event.key);
    });

    if (location.protocol === "file:") {
      setConn("需通过服务器打开", false);
      showConnect("当前是直接双击打开文件，WebSocket 无法连接。请先在 ver26.11.09 目录运行 node server.js，然后访问 http://localhost:5173/online.html。");
      setConnectHelp(false, true);
      return;
    }

    loadSession();
    connect();

    el.retryBtn.addEventListener("click", function () {
      el.retryBtn.hidden = true;
      el.connectMsg.textContent = "正在重新连接…";
      el.connectMsg.className = "online-msg";
      connect();
    });

    function submitCreate() {
      if (!connected) return showConnect("正在连接服务器…");
      el.connectMsg.textContent = "";
      intentionallyLeft = false;
      clearSession();
      roomCode = "";
      reconnectToken = "";
      send({
        type: "create",
        ruleset: document.getElementById("ruleset").value,
        name: displayName(),
        code: (el.createCodeInput.value || "").trim().toUpperCase(),
        password: (el.passwordInput.value || "").trim(),
        ruleset: window.BoBoZanBoard ? BoBoZanBoard.getSettings().ruleset : "standard"
      });
    }

    function submitJoin() {
      if (!connected) return showConnect("正在连接服务器…");
      const code = (el.codeInput.value || "").trim().toUpperCase();
      if (!code) {
        el.connectMsg.textContent = "请输入房间号。";
        return;
      }
      el.connectMsg.textContent = "";
      intentionallyLeft = false;
      clearSession();
      roomCode = "";
      reconnectToken = "";
      send({
        type: "join",
        code: code,
        name: displayName(),
        password: (el.joinPasswordInput.value || "").trim()
      });
    }

    el.createBtn.addEventListener("click", submitCreate);
    el.joinBtn.addEventListener("click", submitJoin);
    el.tabCreate.addEventListener("click", function () { setConnectTab("create"); });
    el.tabJoin.addEventListener("click", function () { setConnectTab("join"); });

    function enterTo(input, action) {
      if (!input) return;
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          action();
        }
      });
    }
    enterTo(el.nameInput, submitCreate);
    enterTo(el.createCodeInput, submitCreate);
    enterTo(el.passwordInput, submitCreate);
    enterTo(el.joinNameInput, submitJoin);
    enterTo(el.codeInput, submitJoin);
    enterTo(el.joinPasswordInput, submitJoin);

    el.addAiBtn.addEventListener("click", function () {
      send({
        type: "add_slot",
        slotType: "ai",
        personality: el.aiPersonality ? el.aiPersonality.value : "default"
      });
    });
    el.addPlayerBtn.addEventListener("click", function () { send({ type: "add_slot", slotType: "player" }); });
    el.startBtn.addEventListener("click", function () { send({ type: "start" }); });
    function leaveRoomAndReset() {
      send({ type: "leave" });
      intentionallyLeft = true;
      reconnectToken = "";
      roomCode = "";
      clearSession();
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      showConnect();
    }

    el.leaveBtn.addEventListener("click", leaveRoomAndReset);
    el.onlineLeaveBtn.addEventListener("click", leaveRoomAndReset);

    function spectatorExitAction() {
      if (isOwner) {
        if (window.confirm("确定强制结束本局吗？会按当前血量/攒判定名次。")) {
          send({ type: "end_game" });
        }
        return;
      }
      if (window.confirm("确定退出观战并离开房间吗？")) {
        leaveRoomAndReset();
      }
    }
    if (el.onlineSpectatorExitBtn) el.onlineSpectatorExitBtn.addEventListener("click", spectatorExitAction);
    if (el.onlineRevealExitBtn) el.onlineRevealExitBtn.addEventListener("click", spectatorExitAction);

    el.onlineConfirm.addEventListener("click", confirmMove);

    el.onlineRevealBtn.addEventListener("click", function () {
      el.onlineReveal.hidden = true;
      if (spectatorMode && !revealFinal) {
        send({ type: "next_round" });
        return;
      }
      if (revealFinal && pendingEnd) {
        revealFinal = false;
        const msg = pendingEnd;
        pendingEnd = null;
        renderEnd(msg);
      }
    });

    if (el.onlineNextRoundBtn) {
      el.onlineNextRoundBtn.addEventListener("click", function () {
        send({ type: "next_round" });
      });
    }

    el.onlineRestartBtn.addEventListener("click", function () {
      send({ type: "restart" });
      el.onlineEnd.hidden = true;
      showLobby("已请求重开，等待房主开始。");
    });

    function sendCloseRoom() {
      if (!window.confirm("确定关闭房间吗？所有玩家都会被移出房间。")) return;
      send({ type: "close_room" });
      intentionallyLeft = true;
      reconnectToken = "";
      roomCode = "";
      clearSession();
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      showConnect("已关闭房间。");
    }
    el.closeRoomBtn.addEventListener("click", sendCloseRoom);
    el.onlineCloseBtn.addEventListener("click", sendCloseRoom);

    el.adminToggleBtn.addEventListener("click", function () {
      send({ type: "admin_mode", enabled: !adminMode });
    });

    if (el.adminToggleGrid) {
      el.adminToggleGrid.addEventListener("click", function (event) {
        const btn = event.target.closest("[data-mod]");
        if (!btn) return;
        const mod = btn.getAttribute("data-mod");
        const value = btn.getAttribute("data-value") === "true";
        send(mod === "hp"
          ? { type: "admin_set_modify", hp: value }
          : { type: "admin_set_modify", skill: value });
      });
    }

    el.adminForceBtn.addEventListener("click", function () {
      send({ type: "admin_force_resolve" });
    });

    if (el.onlineReplayBtn) {
      el.onlineReplayBtn.addEventListener("click", function () {
        if (replayData && window.BoBoZanReplay) BoBoZanReplay.open(replayData);
      });
    }

    if (el.openReplayBtn) {
      el.openReplayBtn.addEventListener("click", function () {
        if (window.BoBoZanReplay) BoBoZanReplay.openUpload();
      });
    }

    el.onlineSaveBtn.addEventListener("click", function () {
      send({ type: "save_game" });
    });

    el.onlineSaveTopBtn.addEventListener("click", function () {
      send({ type: "save_game" });
    });

    el.onlineEndTopBtn.addEventListener("click", function () {
      if (window.confirm("确定直接结束本局吗？会按当前血量/攒判定名次。")) {
        send({ type: "end_game" });
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
