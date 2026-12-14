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
    onlineRound: $("#onlineRound"),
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
  let scheduledClose=false, closedAtEnd=false;
  let replayData = null;
  let adminSuper = false;
  let modifyHp = true;
  let modifySkill = true;
  let round = 1;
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
    window.BoBoZanMotion?.stop(el.onlineReveal);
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
    window.BoBoZanMotion?.stop(el.onlineReveal);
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
      case "close_schedule":
        scheduledClose=!!msg.enabled;
        isOwner=!!msg.isOwner;
        spectatorMode=!!msg.spectatorMode;
        if(!el.onlineReveal.hidden) {
          if(el.onlineActionGrid.closest(".watching")) watchRound();
        } else { renderBoard(); renderChoice(); }
        return;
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
    closedAtEnd=scheduledClose=false;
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
    delete el.onlineActionGrid.dataset.invalid;
    const before = msg.beforeRound || players;
    ruleset = msg.ruleset || "standard";
    document.getElementById("gameRuleset").textContent = ruleset === "melee" ? "肉搏模式" : "标准模式";
    started = true;
    gameover = !!msg.gameover;
    if (msg.isOwner !== undefined) isOwner = !!msg.isOwner;
    adminMode = !!msg.adminMode;
    spectatorMode = !!msg.spectatorMode;
    scheduledClose=!!msg.closeAfterGame;
    adminSuper = !!msg.adminSuper;
    modifyHp = msg.modifyHp !== false;
    modifySkill = msg.modifySkill !== false;
    round = msg.round;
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
    if (lastRound?.events?.length) {
      showReveal(lastRound, false, before);
      return;
    }
    if (!el.onlineReveal.hidden) return;
    renderBoard();
    renderLog();
    renderChoice();
    renderAdmin();
    if (lastRound) showReveal(lastRound, false, before);
  }

  function onMoveReceived(msg) {
    movedSeats.add(msg.seat);
    if(watching() && el.onlineReveal.classList.contains("motion-complete") && !el.onlineReveal.hidden) watchRound();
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
    const before = players;
    BoBoZanMotion.stop(el.onlineReveal);
    if (msg.ruleset) ruleset = msg.ruleset;
    if (msg.seat !== undefined) mySeat = msg.seat;
    document.getElementById("gameRuleset").textContent = ruleset === "melee" ? "肉搏模式" : "标准模式";
    gameover = true;
    started = false;
    closedAtEnd=!!msg.roomClosed;
    if(closedAtEnd) {
      intentionallyLeft=true;
      reconnectToken="";
      clearSession();
      el.onlineSaveTopBtn.hidden=true;
      el.onlineEndTopBtn.hidden=true;
    }
    if (msg.isOwner !== undefined) isOwner = !!msg.isOwner;
    if (msg.adminMode !== undefined) adminMode = !!msg.adminMode;
    if (msg.adminSuper !== undefined) adminSuper = !!msg.adminSuper;
    adminSuper = false;
    myTurn = false;
    submitted = false;
    if (msg.lastRound && !loggedRounds.has(msg.lastRound.round)) {
      loggedRounds.add(msg.lastRound.round);
      logRounds.push(msg.lastRound);
    }
    if (msg.players) players = msg.players;
    if (msg.archive && msg.initialPlayers && Array.isArray(msg.snapshots)) {
      replayData = {...msg.archive, initialPlayers:msg.initialPlayers, snapshots:msg.snapshots, history:msg.history};
    } else if (msg.initialPlayers && Array.isArray(msg.snapshots) && (msg.snapshots.length || closedAtEnd)) {
      replayData = {
        room: roomCode,
        ruleset: msg.ruleset || ruleset, slots: msg.slots, players: msg.players,
        winner: msg.winner,
        ranking: msg.ranking,
        initialPlayers: msg.initialPlayers,
        snapshots: msg.snapshots,
        history: msg.history || [],
        maxRounds: msg.maxRounds
      };
    }
    // 终局重连包含本人座位。直接恢复战绩，避免在未打开的圆桌中等待揭晓。
    if (msg.seat !== undefined) {
      pendingEnd = null;
      return renderEnd(msg);
    }
    if (!msg.lastRound?.events?.length) {
      renderBoard();
      renderChoice();
      renderLog();
      renderAdmin();
    }
    if (msg.lastRound) {
      pendingEnd = msg;
      showReveal(msg.lastRound, true, before);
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
    if (!el.onlineReveal.hidden) return;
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

  /* 管理员技能小窗口 */
  function openSkillPicker(seat, anchor) {
    const old = document.getElementById("adminSkillPicker");
    if (old) old.remove();
    const p = players[seat];
    if (!p) return;

    const picker = document.createElement("div");
    picker.id = "adminSkillPicker";
    picker.className = "admin-skill-picker";

    const options = Engine.getLegalActions(mirrorState(), p.id);
    const legal = options.map(o => o.type);
    const temporary = options.find(option => option.type === "useTemporary");
    const groups = BoBoZanSkills.getGroups();

    picker.innerHTML = '<div class="skill-picker-title">' + escapeHtml(p.name) + ' · 选择本回合技能</div>' +
      groups.map(function (group) {
        return '<div class="skill-group"><span class="skill-group-label">' + escapeHtml(group.name) + '</span>' +
          '<div class="skill-chips">' + group.types.map(function (type) {
            const def = Engine.ACTIONS[type];
            if (!def || !Engine.allowedInRuleset(ruleset, type)) return "";
            const ok = legal.indexOf(type) >= 0;
            return '<button type="button" class="skill-chip' + (ok ? "" : " is-locked") +
              '" data-type="' + type + '"' + (ok ? "" : " disabled") + ">" + escapeHtml(def.name) + "</button>";
          }).join("") + "</div></div>";
      }).join("") +
      (temporary ? '<button type="button" class="skill-chip" data-type="useTemporary">' + escapeHtml(temporary.name) + "</button>" : "") +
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
        const def = BoBoZanSkills.getSkill(type);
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
      pickTarget(p.id);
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
    let centerMode = "选择技能：单击或按 " + BoBoZanHotkeys.modifierLabel("skillModifier") + "技能键";
    let centerHint = BoBoZanHotkeys.modifierLabel("confirmModifier") + "Enter 确认 / Esc 取消";
    if (adminMode && isOwner) {
      centerHint = "Shift+左键切换角色 · 右键修改攒/HP/技能 · Esc 关闭";
    }
    if (watching()) {
      centerMode="观战中";
      centerHint=spectatorMode?"点击下一回合观看电脑对局":"等待其他玩家出招";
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
      round: round,
      ruleset: ruleset,
      mySeat: controlSeat,
      activeSeat: controlSeat,
      option: submitted ? null : selectedOption,
      selectedTarget: selectedTarget,
      selectedTargets: selectedTargets,
      adminSeats: adminSeats,
      adminMode: adminMode,
      movedSeats,
      roles: roles,
      centerMode: centerMode,
      centerHint: centerHint,
      history: onlineHistory,
      onSeatClick: handleSeatClick,
      onSeatContextMenu: handleSeatContextMenu
    });
  }

  function renderBoard() {
    if (!el.onlineReveal.hidden) return;
    el.gameScreen.classList.toggle("duel-layout", players.length === 2);
    if (el.onlineSaveTopBtn) {
      el.onlineSaveTopBtn.hidden = closedAtEnd || !(roomCode && (started || gameover));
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
    renderCircleBoard();
    el.onlineRound.textContent = "第 " + round + " 回合";
    el.onlinePhase.textContent = gameover ? "对局结束" : watching() ? "观战中" : (submitted ? "等待其他玩家" : "选择操作");
  }

  function renderLog() {
    if (!el.onlineReveal.hidden) return;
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
          hasFist: p.hasFist, fistsReceived: p.fistsReceived, chargedRound: p.chargedRound,
          temporarySkill: p.temporarySkill,
          alive: p.alive, defense: null
        };
      }),
      history: []
    };
  }

  function currentPlayer() {
    return controlSeat != null ? players[controlSeat] : null;
  }

  function setControlSeat(seat) {
    delete el.onlineActionGrid.dataset.invalid;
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

  function watching() {
    return started && !gameover && currentPlayer()?.alive===false && controlSeat===mySeat;
  }

  function watchRound() {
    if(!watching()) return;
    el.onlineConfirm.disabled=true;
    const waiting=players.filter((p,i)=>p.alive && !p.isAI && !movedSeats.has(i)).length;
    BoBoZanPicker.watch(el.onlineActionGrid,players,mySeat,{
      leave:()=>el.onlineLeaveBtn.click(),
      scheduled:scheduledClose,
      changeSchedule:isOwner ? enabled=>send({type:"schedule_close",enabled}) : null,
      waiting:!el.onlineReveal.hidden && !el.onlineReveal.classList.contains("motion-complete")?"正在播放回合结算":spectatorMode?"点击下一回合继续观看电脑对局":
        waiting?"等待 "+waiting+" 名玩家出招":"等待结算"
    });
  }

  function renderChoice() {
    if (!el.onlineReveal.hidden) return;
    el.onlineActionGrid.inert = false;
    el.onlineActionGrid.closest(".choice-panel").classList.remove("watching");
    if(watching()) return watchRound();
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
      el.onlineActionGrid.inert = true;
      el.onlineTargetArea.hidden = true;
      el.onlineSelected.textContent = "—";
      el.onlineConfirm.disabled = true;
      return;
    }

    el.onlineChoiceTitle.textContent = "你的回合";
    el.onlineChoiceHint.textContent = p.flaw > 0
      ? "你处于破绽：本回合只能自爆或无行动。"
      : BoBoZanHotkeys.desktop()
        ? BoBoZanHotkeys.modifierLabel("skillModifier") + "技能键或方向键选招 · 数字选人 · Esc 取消 · " +
          BoBoZanHotkeys.modifierLabel("confirmModifier") + "Enter 确认"
        : "点击技能，需要目标时再选择玩家。";
    el.onlineChoiceTag.textContent = "你的座位 " + (mySeat + 1);

    const mirror = mirrorState();
    displayedOptions = BoBoZanPicker.optionsFor(mirror,p);
    const legal = displayedOptions.filter(opt=>!opt.disabled);

    if (selectedOption && !legal.some(function (o) {
      return o.type + (o.dual ? ":dual" : "") === selectedOption.type + (selectedOption.dual ? ":dual" : "");
    })) {
      selectedOption = null;
      selectedTarget = null;
      selectedTargets = [];
    }

    BoBoZanPicker.render(el.onlineActionGrid, displayedOptions, p, selectedOption,
      ruleset === "melee", opt => selectDisplayedOption(opt, p));

    if (el.onlineActionGrid.dataset.invalid) {
      el.onlineChoiceHint.textContent = "预选位置不可用，换招后再确认";
    }
    renderTargetArea(p);
    renderSelectedLine();
    el.onlineConfirm.disabled = !canConfirm();
  }

  function selectDisplayedOption(opt, p) {
    selectedOption = opt;
    selectedTarget = null;
    selectedTargets = [];
    if (opt?.needsTarget) {
      const others = othersFor(p);
      selectedTarget = others.length === 1 ? others[0].id : null;
    }
    renderChoice();
    renderBoard();
  }

  function othersFor(p) {
    return players.filter(function (x) { return x.alive && x.id !== p.id; });
  }

  function pickTarget(id) {
    if (selectedOption.type!=="qiang") {
      selectedTarget=id;
      return;
    }
    const ids=selectedTarget ? [selectedTarget] : selectedTargets;
    const gun=BoBoZanPicker.gunTargets(displayedOptions,ids,id);
    selectedOption=gun.option;
    selectedTarget=gun.option.dual ? null : gun.targets[0] || null;
    selectedTargets=gun.option.dual ? gun.targets : [];
  }

  function renderTargetArea(p) {
    if (!selectedOption || !selectedOption.needsTarget) {
      el.onlineTargetArea.hidden = true;
      return;
    }
    const others = othersFor(p);
    if (!others.length) { el.onlineTargetArea.hidden = true; return; }

    if (!selectedOption.needsTwoTargets && others.length === 1 && selectedTarget) {
      selectedTarget = others[0].id;
      el.onlineTargetArea.hidden = true;
      return;
    }

    const multi = selectedOption.needsTwoTargets;
    const canAdd = selectedOption.type==="qiang" && displayedOptions.some(o=>o.dual && !o.disabled);
    el.onlineTargetArea.hidden = false;
    el.onlineTargetArea.innerHTML =
      '<div class="target-label">' + (canAdd ? "选择一至两名目标 · 再选取消" : "选择目标") + "</div>" +
      '<div class="target-list">' +
        others.map(function (t) {
          const on = multi ? selectedTargets.indexOf(t.id) >= 0 : selectedTarget === t.id;
          return '<button type="button" class="target-btn' + (on ? " is-selected" : "") + '" data-target="' + escapeHtml(t.id) + '"><span class="target-key">' + (players.indexOf(t) + 1) + "</span>" + escapeHtml(t.name) + "</button>";
        }).join("") +
      "</div>";

    el.onlineTargetArea.querySelectorAll(".target-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.getAttribute("data-target");
        pickTarget(id);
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
    const action = { type: selectedOption.type };
    if (selectedOption.needsTwoTargets) action.targets = selectedTargets.slice();
    else if (selectedOption.needsTarget) action.target = selectedTarget;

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

  function showReveal(roundData, isFinal, before) {
    revealFinal = !!isFinal;
    el.gameScreen.classList.toggle("duel-layout", players.length === 2);
    el.onlineRound.textContent = "第 " + roundData.round + " 回合";
    el.onlineRevealBtn.textContent = isFinal ? "查看结果" : (spectatorMode ? "继续下一回合" : "继续");
    if (el.onlineRevealExitBtn) {
      const show = spectatorMode && !isFinal;
      el.onlineRevealExitBtn.hidden = !show;
      el.onlineRevealExitBtn.textContent = isOwner ? "强制结束本局" : "退出观战";
    }
    window.BoBoZanSlogans?.show($("#onlineRevealSlogan"), players, mySeat, roundData.round);
    const plan={seat:controlSeat, watch:watchRound, finished:()=>{
      if(!watching()) return;
      watchRound();
      if (!spectatorMode) {
        el.onlinePhase.textContent="等待其他玩家出招";
        el.onlineRevealBtn.textContent="查看当前局面";
      }
    }, next:()=>isFinal || gameover || spectatorMode || submitted ? null : mirrorState()};
    BoBoZanMotion.play(el.onlineReveal, roundData, players, mySeat, {before, ruleset, plan,
      autoContinue:()=>{ if(!isFinal && !gameover) el.onlineRevealBtn.click(); }
    });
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

    el.onlineRestartBtn.hidden = !isOwner || closedAtEnd;
    el.onlineCloseBtn.hidden = !isOwner || closedAtEnd;
    if (closedAtEnd) el.onlineEndSub.textContent+=" 房间已关闭，可查看复盘或下载对局。";
    el.onlineSaveBtn.textContent=closedAtEnd?"下载对局":"保存对局";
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
    const settingsOverlay = document.getElementById("settingsOverlay");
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

    const hotkeys = window.BoBoZanHotkeys;
    if (event.defaultPrevented || event.isComposing || event.target?.isContentEditable) return;
    if (!el.onlineReveal.hidden || (el.adminDialog && !el.adminDialog.hidden) || hotkeys.reserveModifier(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.repeat || !hotkeys.matchesModifier(event, "confirmModifier")) return;
      if (!el.onlineConfirm.disabled) {
        confirmMove();
      }
      return;
    }
    if (event.key === "Escape") {
      if (selectedOption || el.onlineActionGrid.dataset.invalid) {
        delete el.onlineActionGrid.dataset.invalid;
        selectedTarget = null;
        selectedTargets = [];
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

    if (BoBoZanPicker.navigate(event, el.onlineActionGrid)) return;
    if (hotkeys) {
      const opt = hotkeys.actionByKey(displayedOptions, event.key,
        selectedOption ? (selectedOption.type + (selectedOption.dual ? ":dual" : "")) : "", event);
      if (opt) {
        event.preventDefault();
        if (event.repeat) return;
        selectDisplayedOption(opt, p);
        BoBoZanPicker.reveal(el.onlineActionGrid);
        return;
      }
    }

    if (!selectedOption || !selectedOption.needsTarget) return;
    const num = hotkeys.targetIndexFromEvent(event);
    if (!(num >= 1 && num <= 9)) return;

    const target = players[num - 1];
    if (!target || !target.alive || target.id === p.id) return;

    event.preventDefault();
    pickTarget(target.id);
    renderChoice();
    renderBoard();
  }

  /* ------------------------------------------------------------------ *
   * 事件
   * ------------------------------------------------------------------ */

  function init() {
    document.addEventListener("keydown", handleHotkey);
    document.addEventListener("bobozan:settingschange", function () {
      if (started) {
        renderBoard();
        renderChoice();
      }
    });
    document.addEventListener("bobozan:skillschange", function () {
      renderBoard();
      renderChoice();
    });
    document.addEventListener("bobozan:hotkeyschange", renderChoice);
    document.addEventListener("keydown", function (event) {
      if (document.body.classList.contains("settings-open") || event.isComposing) return;
      if (event.key === "Enter" && (event.defaultPrevented || event.repeat)) return;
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
        if (!el.onlineEnd.hidden && isOwner && !closedAtEnd) {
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
      trackSuperKeys(event.key);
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
        password: (el.passwordInput.value || "").trim()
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
      const draft=window.BoBoZanMotion?.stop(el.onlineReveal);
      el.onlineReveal.hidden = true;
      const restored=!gameover && !spectatorMode && !submitted && myTurn &&
        BoBoZanPicker.restore(el.onlineActionGrid,draft,mirrorState(),controlSeat);
      if(restored) {
        selectedOption=restored.option;
        if(selectedOption.dual) selectedTargets=restored.targets;
        else selectedTarget=restored.targets[0] || null;
      }
      renderBoard();
      renderLog();
      renderChoice();
      BoBoZanPicker.reveal(el.onlineActionGrid);
      renderAdmin();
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
      if (closedAtEnd && replayData) {
        const a=document.createElement("a");
        a.download="波波攒_"+roomCode+"_"+Date.now()+".json";
        a.href=URL.createObjectURL(new Blob([BoBoZanFiles.stringify({...replayData,savedAt:new Date().toISOString()})],{type:"application/json"}));
        a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),1000);
        return;
      }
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

  window.BoBoZanSettings.ready.then(init);
})();
