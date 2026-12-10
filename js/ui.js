/*
 * 波波攒 · 页面交互（支持 2–4 人）
 */
(function () {
  "use strict";

  const Engine = window.BoBoZan;
  const AI = window.BoBoZanAI;
  if (!Engine || !AI) {
    console.error("波波攒：引擎或 AI 未加载。");
    return;
  }

  // 2 人局优先使用训练策略表；表未加载/状态未覆盖时自动回退到原 AI。
  AI.setLevel("table");

  const cfrFile = document.getElementById("cfrFile");
  const cfrStatus = document.getElementById("cfrStatus");
  const rulesetSelect = document.getElementById("ruleset");
  const selectedTables = new Map();
  const temperature = document.getElementById("cfrTemperature");
  function applyTemperature() {
    AI.strategies.table.setTemperature(temperature.valueAsNumber);
    document.getElementById("cfrTempValue").value = temperature.valueAsNumber.toFixed(1);
  }
  temperature.addEventListener("input", applyTemperature);
  applyTemperature();
  rulesetSelect.addEventListener("change", function () {
    cfrStatus.textContent = "当前使用" + (selectedTables.get(rulesetSelect.value) || "默认策略");
  });
  let selection = 0;
  cfrFile.addEventListener("change", async function () {
    const file = cfrFile.files[0];
    if (!file) return;
    cfrFile.value = "";
    const current = ++selection;
    const play = document.querySelector('[data-mode="ai"]');
    play.disabled = true;
    rulesetSelect.disabled = true;
    cfrStatus.textContent = "正在校验 " + file.name + "…";
    try {
      if (!/\.json$/i.test(file.name)) throw new Error("请选择 .json 文件");
      const count = await AI.strategies.table.importFile(file, rulesetSelect.value, fraction => {
        if (current !== selection) throw new Error("已切换文件");
        cfrStatus.textContent = "正在校验 " + file.name + " · " + Math.floor(100 * fraction) + "%";
      });
      const selectedTable = file.name + "（" + count.toLocaleString() + " 条状态）";
      selectedTables.set(rulesetSelect.value, selectedTable);
      cfrStatus.textContent = "已启用 " + selectedTable;
    } catch (error) {
      if (current === selection) {
        cfrStatus.textContent = "文件已拒绝：格式错误或读取失败，" +
          error.message + "。当前使用" + (selectedTables.get(rulesetSelect.value) || "默认策略") + "。";
      }
    } finally {
      if (current === selection) {
        play.disabled = false;
        rulesetSelect.disabled = false;
      }
    }
  });

  const $ = function (selector) { return document.querySelector(selector); };

  const els = {
    startScreen: $("#startScreen"),
    gameScreen: $("#gameScreen"),
    gameRoundHeading: $("#gameRoundHeading"),
    phasePill: $("#phasePill"),
    arena: $("#arena"),
    logList: $("#logList"),
    logTag: $("#logTag"),
    choiceTitle: $("#choiceTitle"),
    choiceHint: $("#choiceHint"),
    choiceTag: $("#choiceTag"),
    actionGrid: $("#actionGrid"),
    targetArea: $("#targetArea"),
    selectedLine: $("#selectedLine"),
    confirmBtn: $("#confirmBtn"),
    privacyOverlay: $("#privacyOverlay"),
    privacyTitle: $("#privacyTitle"),
    privacyBtn: $("#privacyBtn"),
    revealOverlay: $("#revealOverlay"),
    revealTitle: $("#revealTitle"),
    revealPhase: $("#revealPhase"),
    revealRelations: $("#revealRelations"),
    revealActions: $("#revealActions"),
    revealLog: $("#revealLog"),
    revealContinueBtn: $("#revealContinueBtn"),
    endOverlay: $("#endOverlay"),
    endTitle: $("#endTitle"),
    endSub: $("#endSub"),
    endRanking: $("#endRanking"),
    endHomeBtn: $("#endHomeBtn"),
    endReplayBtn: $("#endReplayBtn"),
    endSaveBtn: $("#endSaveBtn"),
    endRestartBtn: $("#endRestartBtn"),
    rulesOverlay: $("#rulesOverlay"),
    rulesBtn: $("#rulesBtn"),
    rulesCloseBtn: $("#rulesCloseBtn"),
    restartBtn: $("#restartBtn"),
    saveBtn: $("#saveBtn"),
    homeBtn: $("#homeBtn")
  };

  const MODE_CONFIG = {
    ai: { players: [{ name: "你" }, { name: "电脑" }], aiSeats: [1], maxRounds: Engine.MAX_ROUNDS },
    hotseat: { players: [{ name: "玩家 1" }, { name: "玩家 2" }], aiSeats: [], maxRounds: null },
    ai3: { players: [{ name: "你" }, { name: "电脑A", personality: "selfish" }, { name: "电脑B", personality: "collective" }], aiSeats: [1, 2], maxRounds: Engine.MAX_ROUNDS },
    hotseat3: { players: [{ name: "玩家 1" }, { name: "玩家 2" }, { name: "玩家 3" }], aiSeats: [], maxRounds: null },
    hotseat4: { players: [{ name: "玩家 1" }, { name: "玩家 2" }, { name: "玩家 3" }, { name: "玩家 4" }], aiSeats: [], maxRounds: null }
  };

  let game = null;
  let replayInitial = null;
  let replaySnapshots = [];
  let mode = "ai";
  let lastMode = "ai";
  let aiSeats = [];
  let chooser = 0;
  let pending = [];
  let displayedOptions = [];
  let selectedOption = null;
  let selectedTarget = null;
  let selectedTargets = [];
  let busy = false;
  let aiTimer = null;

  /* ------------------------------------------------------------------ *
   * 基础工具
   * ------------------------------------------------------------------ */

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[ch];
    });
  }

  const ACTION_EMOJI = {
    zan: "🤝",
    zan10: "👏",
    zanInf: "👏",
    fireball: "👐",
    dian: "☝",
    defense: "🙅",
    wave: "🙏",
    xiwang: "🙏",
    absorb: "🫳",
    buyFist: "👊", chargeFist: "💪", punch: "👊", taunt: "🙌",
    qiang: "👉",
    reflect: "🤷",
    dao: "👋",
    gaofang: "🙆",
    sheshen: "🧏",
    dodge: "👇",
    selfdestruct: "💁",
    haixiao: "🌊",
    nuke: "🚀",
    chui: "🔨",
    taunt: "🙌",
    buyFist: "👊",
    chargeFist: "💪",
    punch: "👊"
  };

  function skillNameHtml(type, name) {
    return escapeHtml(name) + skillEmojiHtml(type);
  }

  function skillEmojiHtml(type) {
    const emoji = ACTION_EMOJI[type];
    return emoji ? ' <span class="skill-emoji" aria-hidden="true">' + emoji + "</span>" : "";
  }

  function skillNameText(type, name) {
    return name + (ACTION_EMOJI[type] ? " " + ACTION_EMOJI[type] : "");
  }

  function playerName(id) {
    const p = game && Engine.getPlayer(game, id);
    return p ? p.name : id;
  }

  function isAiSeat(index) {
    return aiSeats.indexOf(index) >= 0;
  }

  function phaseText() {
    if (!game) return "等待开始";
    if (game.phase === "gameover") return "对局结束";
    if (game.phase === "resolved") return "结算完成";
    if (game.phase === "choosing") return "选择操作";
    return "等待开始";
  }

  function hideOverlays() {
    els.privacyOverlay.hidden = true;
    els.revealOverlay.hidden = true;
    els.endOverlay.hidden = true;
    els.rulesOverlay.hidden = true;
  }

  function clearSelection() {
    selectedOption = null;
    selectedTarget = null;
    selectedTargets = [];
  }

  /* ------------------------------------------------------------------ *
   * 开局 / 首页
   * ------------------------------------------------------------------ */

  function showStart() {
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
    game = null;
    busy = false;
    pending = [];
    clearSelection();
    hideOverlays();
    els.startScreen.hidden = false;
    els.gameScreen.hidden = true;
    els.restartBtn.hidden = true;
    els.saveBtn.hidden = true;
    els.actionGrid.innerHTML = "";
    els.targetArea.hidden = true;
    els.confirmBtn.disabled = true;
    els.selectedLine.textContent = "尚未选择操作";
    els.arena.innerHTML = "";
    els.logList.innerHTML = '<div class="empty-log">出招后，这里会显示每一步结算。</div>';
    if (els.revealRelations) els.revealRelations.innerHTML = "";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startGame(nextMode) {
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
    const config = MODE_CONFIG[nextMode];
    if (!config) return;

    mode = nextMode;
    lastMode = nextMode;
    aiSeats = config.aiSeats.slice();

    const players = config.players.map(function (cfg, index) {
      return {
        id: "p" + (index + 1),
        name: cfg.name,
        isAI: isAiSeat(index),
        personality: cfg.personality || null
      };
    });

    replayInitial = null;
    replaySnapshots = [];
    game = Engine.createGame({
      mode: nextMode,
      players: players,
      ruleset: window.BoBoZanBoard ? BoBoZanBoard.getSettings().ruleset : "standard",
      maxRounds: config.maxRounds
    });
    replayInitial = game.players.map(function (p) { return Object.assign({}, p); });
    chooser = 0;
    pending = new Array(players.length).fill(null);
    busy = false;
    clearSelection();
    hideOverlays();

    els.startScreen.hidden = true;
    els.gameScreen.hidden = false;
    els.restartBtn.hidden = false;
    els.saveBtn.hidden = false;
    els.logList.innerHTML = '<div class="empty-log">出招后，这里会显示每一步结算。</div>';

    beginSelectionPhase();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* 进入一个新的选择阶段：跳过阵亡玩家；若没有存活人类，则由 AI 自动打完 */
  function beginSelectionPhase() {
    if (!game || game.phase !== "choosing") return;
    const n = game.players.length;

    for (let i = 0; i < n; i++) {
      if (!game.players[i].alive && !pending[i]) pending[i] = { type: "noop" };
    }

    const firstHuman = game.players.findIndex(function (p, i) {
      return p.alive && !isAiSeat(i);
    });

    if (firstHuman >= 0) {
      chooser = firstHuman;
      busy = false;
      renderAll();
      return;
    }

    // 人类已全部阵亡（例如 1 人 + 2 电脑的混战），剩余电脑自动对局
    runAllAiSeats();
  }

  function runAllAiSeats() {
    const seats = [];
    game.players.forEach(function (p, i) {
      if (p.alive && isAiSeat(i) && !pending[i]) seats.push(i);
    });
    if (!seats.length) {
      resolveNow();
      return;
    }

    busy = true;
    let idx = 0;
    const step = function () {
      if (idx >= seats.length) {
        resolveNow();
        return;
      }
      const seat = seats[idx++];
      pending[seat] = AI.choose(game, game.players[seat].id);
      renderAll();
      aiTimer = setTimeout(step, 320);
    };
    step();
  }

  /* ------------------------------------------------------------------ *
   * 渲染
   * ------------------------------------------------------------------ */

  function renderAll() {
    if (!game) return;
    els.gameRoundHeading.textContent = "第 " + game.round + " 回合";
    els.phasePill.textContent = phaseText();
    renderArena();
    renderLog();
    renderChoice();
  }

  function circleMode() {
    return window.BoBoZanBoard && BoBoZanBoard.getSettings().layout === "circle";
  }

  function refreshBoardIfCircle() {
    if (circleMode()) renderArena();
  }

  function arenaHistory(seat) {
    const p = game.players[seat];
    const rows = [];
    game.history.slice(-5).forEach(function (round) {
      const action = (round.actions || []).find(function (a) { return a.playerId === p.id; });
      if (!action) return;
      let target = "";
      if (action.targets && action.targets.length) target = " → " + action.targets.map(playerName).join("、");
      else if (action.target) target = " → " + playerName(action.target);
      else if (action.category === "defense") target = " → 自身";
      else if (action.type === "selfdestruct") target = " → 邻位";
      rows.push('<div class="history-row"><b>第' + round.round + "回合</b> " +
        skillNameHtml(action.type, action.name) + escapeHtml(target) + "</div>");
    });
    if (!rows.length) rows.push('<div class="history-row muted">还没有历史出招。</div>');
    return '<div class="history-title">' + escapeHtml(p.name) + " · 最近出招</div>" + rows.join("");
  }

  function actionTargetIds(action) {
    if (!action) return [];
    if (action.targets && action.targets.length) return action.targets.slice();
    return action.target ? [action.target] : [];
  }

  /* “吸”只持续本回合；这里从上一回合动作推导，给演示画面保留可见结果。 */
  function latestAbsorbedSkills(playerId) {
    if (!game || !game.history.length) return [];
    const round = game.history[game.history.length - 1];
    const myAction = (round.actions || []).find(function (action) {
      return action.playerId === playerId;
    });
    if (!myAction || myAction.type !== "absorb" || !myAction.target) return [];

    const targetId = myAction.target;
    const names = [];
    const ownAbsorbable = new Set(["dian", "qiang", "fireball", "selfdestruct"]);
    const inboundAttacks = new Set(["dian", "qiang", "fireball"]);
    const targetAction = (round.actions || []).find(function (action) {
      return action.playerId === targetId;
    });

    if (targetAction && ownAbsorbable.has(targetAction.type)) {
      names.push(skillNameText(targetAction.type, targetAction.name));
    }
    (round.actions || []).forEach(function (action) {
      if (action.playerId === playerId || action.playerId === targetId) return;
      if (!inboundAttacks.has(action.type)) return;
      if (actionTargetIds(action).indexOf(targetId) >= 0) names.push(skillNameText(action.type, action.name));
    });

    return names.filter(function (name, index) {
      return names.indexOf(name) === index;
    });
  }

  function absorbedChipHtml(playerId) {
    const names = latestAbsorbedSkills(playerId);
    if (!names.length) return "";
    return '<span class="status-chip status-absorb" title="上一回合吸到的技能">吸：' +
      escapeHtml(names.join("、")) + "</span>";
  }

  function renderCircleArena() {
    const p = game.players[chooser];
    let centerMode = "选择技能：点击卡牌或同时按Shift和字母键";
    let centerHint = "Esc 取消 / Enter 确认";
    if (selectedOption && selectedOption.disabled) {
      centerMode = "技术性爆炸警戒";
      centerHint = "Enter 确认，立刻出局 / Esc 取消";
    } else if (selectedOption && selectedOption.needsTarget) {
      centerMode = "选择目标：点击头像或按数字键";
      centerHint = "已选「" + skillNameText(selectedOption.type, selectedOption.name) + "」 · Esc 取消";
    }
    if (!p || !p.alive) centerHint = "等待其他玩家…";

    BoBoZanBoard.render(els.arena, game.players, {
      mySeat: chooser,
      activeSeat: chooser,
      round: game.round,
      selectedTarget: selectedTarget,
      selectedTargets: selectedTargets,
      adminSeats: [],
      centerTitle: "",
      centerMode: centerMode,
      centerHint: centerHint,
      history: arenaHistory,
      absorbedSkills: latestAbsorbedSkills,
      onSeatClick: function (seat) {
        if (!game || game.phase !== "choosing" || busy) return;
        const me = game.players[chooser];
        if (!me || !me.alive) return;
        const target = game.players[seat];
        if (!target || !target.alive || target.id === me.id) return;

        if (!selectedOption || !selectedOption.needsTarget) {
          els.choiceHint.textContent = "先选择一个需要目标的技能，再点击头像。";
          return;
        }
        if (selectedOption.needsTwoTargets && !target.alive) return;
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
        renderArena();
      }
    });
  }

  function renderArena() {
    if (circleMode()) {
      renderCircleArena();
      return;
    }

    els.arena.className = "arena arena-" + game.players.length;
    els.arena.innerHTML = "";
    const arenaOrder = game.players.map(function (_, i) { return i; }).sort(function (a, b) {
      const aliveA = game.players[a].alive ? 0 : 1;
      const aliveB = game.players[b].alive ? 0 : 1;
      return (aliveA - aliveB) || (a - b);
    });
    arenaOrder.forEach(function (index) {
      const p = game.players[index];
      const card = document.createElement("article");
      card.className = "player-card" +
        (p.alive ? "" : " is-dead") +
        (isCurrentTurn(index) ? " is-turn" : "");
      card.dataset.playerId = p.id;

      const role = aiSeats.length
        ? (index === 0 ? "YOU" : "CPU")
        : "PLAYER " + (index + 1);

      let hpDisplay = "";
      for (let i = 0; i < p.maxHp; i++) {
        hpDisplay += '<span class="hp-pip' + (i < p.hp ? " is-full" : "") + '"></span>';
      }
      if (window.BoBoZanBoard && BoBoZanBoard.hexHpHtml) {
        hpDisplay = BoBoZanBoard.hexHpHtml(p, index);
      }

      const chips = [];
      if (!p.alive) chips.push('<span class="status-chip status-dead">已倒下</span>');
      if (p.infinity) chips.push('<span class="status-chip status-inf">无限攒</span>');
      if (p.fistsReceived) chips.push('<span class="status-chip">' + (p.hasFist ? "👊 持拳" : "已用拳") + "</span>");
      if (p.flaw > 0) chips.push('<span class="status-chip status-flaw">破绽 ×' + p.flaw + "</span>");
      if (p.pendingFlaw > 0) chips.push('<span class="status-chip status-flaw-pending">破绽待生效 ×' + p.pendingFlaw + "</span>");
      if (p.defense) chips.push('<span class="status-chip status-defense">' + skillNameHtml(p.defense, Engine.ACTIONS[p.defense].name) + "</span>");
      if (!chips.length) chips.push('<span class="status-chip status-none">正常</span>');
      const absorbedChip = absorbedChipHtml(p.id);
      if (absorbedChip) chips.push(absorbedChip);
      const avatarColor = window.BoBoZanBoard
        ? BoBoZanBoard.seatColor(index)
        : RELATION_COLORS[index % RELATION_COLORS.length];
      const avatarTextColor = window.BoBoZanBoard
        ? BoBoZanBoard.seatTextColor(index)
        : "#fffaf0";

      let secret = "";
      if (pending[index]) {
        if (isAiSeat(index)) secret = "已出招";
        else if (!(chooser === index && game.phase === "choosing" && !busy)) secret = "已秘密出招";
      } else if (isAiSeat(index) && busy) {
        secret = "思考中…";
      }

      card.innerHTML =
        '<div class="player-head">' +
          '<div class="avatar" style="background:' + avatarColor + ';color:' + avatarTextColor + '">' +
            '<span>' + escapeHtml(p.name.slice(0, 1)) + '</span><b class="avatar-seat-no">' + (index + 1) + "</b>" +
          "</div>" +
          '<div class="player-id">' +
            '<div class="player-name">' + escapeHtml(p.name) + "</div>" +
            '<div class="player-role">' + role + "</div>" +
          "</div>" +
          '<div class="player-side">' +
            '<div class="zan-badge' + (p.infinity ? " is-inf" : "") + '" title="攒">' +
              '<span class="zan-coin"></span>' +
              '<span class="zan-num">' + (p.infinity ? "∞" : p.zan) + "</span>" +
            "</div>" +
            '<div class="hp-corner" title="血量 ' + p.hp + " / " + p.maxHp + '">' +
              '<span class="hp-corner-label">HP</span>' + hpDisplay +
            "</div>" +
          "</div>" +
        "</div>" +
        '<div class="status-row">' + chips.join("") + "</div>" +
        '<div class="card-foot">' +
          '<span class="secret-tag">' + secret + "</span>" +
          '<span class="defense-tag">' + (p.defense ? "本回合防御：" + skillNameHtml(p.defense, Engine.ACTIONS[p.defense].name) : "") + "</span>" +
        "</div>";

      els.arena.appendChild(card);
    });
  }

  function isCurrentTurn(index) {
    return game &&
      game.phase === "choosing" &&
      chooser === index &&
      !busy &&
      game.players[index].alive &&
      !isAiSeat(index);
  }

  function logLines(lines) {
    if (!lines || !lines.length) {
      return '<div class="empty-log">本回合没有产生效果。</div>';
    }
    return lines.map(function (line) {
      return '<div class="log-line kind-' + (line.kind || "info") + '">' + escapeHtml(line.text) + "</div>";
    }).join("");
  }

  function renderLog() {
    if (!game) return;
    if (!game.history.length) {
      els.logList.innerHTML = '<div class="empty-log">出招后，这里会显示每一步结算。</div>';
      els.logTag.textContent = "等待出招";
      return;
    }
    els.logList.innerHTML = game.history.map(function (round) {
      const actions = round.actions.map(function (a) { return a.name; }).join(" / ");
      return '<div class="log-round">' +
        '<div class="log-round-head">' +
          "<span>第 " + round.round + " 回合</span>" +
          '<span class="log-round-actions">' + escapeHtml(actions) + "</span>" +
        "</div>" +
        logLines(round.log) +
      "</div>";
    }).join("");
    els.logTag.textContent = game.phase === "gameover"
      ? "对局结束"
      : "共 " + game.history.length + " 回合";
    els.logList.scrollTop = els.logList.scrollHeight;
  }

  /* ------------------------------------------------------------------ *
   * 操作面板
   * ------------------------------------------------------------------ */

  function buildDisplayOptions(p, legal) {
    const legalMap = new Map();
    legal.forEach(function (opt) {
      legalMap.set(opt.type + (opt.dual ? ":dual" : ""), opt);
    });

    const others = game.players.filter(function (x) {
      return x.alive && x.id !== p.id;
    });
    const list = [];

    function add(type, extra) {
      extra = extra || {};
      const def = Engine.ACTIONS[type];
      if (!def) return;
      if (extra.dual && game.players.length < 3) return;
      if (extra.dual && others.length < 2) return;
      if (!Engine.allowedInRuleset(game.ruleset, type)) return;
      if (type === "zanInf" && p.infinity) return;

      const key = type + (extra.dual ? ":dual" : "");
      const legalOpt = legalMap.get(key);
      const baseCost = extra.cost != null ? extra.cost : def.cost;

      list.push({
        type: type,
        name: def.name,
        category: def.category,
        brief: def.brief,
        desc: def.desc,
        cost: legalOpt ? legalOpt.cost : (p.infinity ? 0 : baseCost),
        needsTarget: legalOpt ? legalOpt.needsTarget : def.target === "enemy",
        needsTwoTargets: !!extra.needTwoTargets,
        dual: !!extra.dual,
        disabled: !legalOpt,
        order: Engine.UI_ORDER.indexOf(type) + (extra.dual ? 0.5 : 0)
      });
    }

    if (p.flaw > 0) {
      add("selfdestruct");
      add("noop");
      return list;
    }

    add("zan");
    add("zan10");
    add("zanInf");
    add("dian");
    add("dao");
    add("qiang");
    add("qiang", { dual: true, needTwoTargets: true, cost: 2 });
    add("buyFist"); add("chargeFist"); add("punch"); add("taunt");
    add("fireball");
    add("haixiao");
    add("chui");
    add("sheshen");
    add("nuke");
    add("defense");
    add("reflect");
    add("dodge");
    add("gaofang");
    add("wave");
    add("xiwang");
    add("closure");
    add("barrier");
    add("absorb");
    add("selfdestruct");
    add("noop");
    add("buyFist");
    add("chargeFist");
    add("punch");
    add("taunt");

    return list.sort(function (a, b) { return a.order - b.order; });
  }

  function optionKey(opt) {
    return opt ? opt.type + (opt.dual ? ":dual" : "") : "";
  }

  function deadTargetSelected(p) {
    if (!selectedOption || selectedOption.disabled || selectedOption.needsTwoTargets ||
      !selectedOption.needsTarget || !selectedTarget) return false;
    const target = game && Engine.getPlayer(game, selectedTarget);
    return !!target && target.id !== p.id && !target.alive;
  }

  function technicalSelection(p) {
    return !!selectedOption && (selectedOption.disabled || deadTargetSelected(p));
  }

  function renderChoice() {
    if (!game) return;
    const choicePanel = els.actionGrid.closest(".choice-panel");
    els.selectedLine.classList.remove("is-warning");
    els.confirmBtn.classList.remove("is-technical");
    els.confirmBtn.textContent = "确认出招";
    if (choicePanel) choicePanel.classList.remove("is-danger");

    if (game.phase !== "choosing") {
      els.choiceTitle.textContent = game.phase === "gameover" ? "对局结束" : "等待下一回合";
      els.choiceHint.textContent = game.phase === "gameover"
        ? "本局已经结束，可以返回首页或再来一局。"
        : "上一回合已经结算，点击继续进入下一回合。";
      els.choiceTag.textContent = phaseText();
      els.actionGrid.innerHTML = "";
      els.targetArea.hidden = true;
      els.selectedLine.textContent = "—";
      els.confirmBtn.disabled = true;
      return;
    }

    if (busy) {
      els.choiceTitle.textContent = "出招收集中";
      els.choiceHint.textContent = aiSeats.length
        ? "电脑正在思考，请稍候。"
        : "请把设备交给下一位玩家。";
      els.choiceTag.textContent = "等待结算";
      els.actionGrid.innerHTML = '<div class="empty-log">等待结算…</div>';
      els.targetArea.hidden = true;
      els.selectedLine.textContent = "—";
      els.confirmBtn.disabled = true;
      return;
    }

    const p = game.players[chooser];
    if (!p || !p.alive) return;

    els.choiceTitle.textContent = mode === "ai" || mode === "ai3"
      ? "你的回合"
      : "玩家 " + (chooser + 1) + "，请秘密选择";
    els.choiceTag.textContent = mode === "ai" || mode === "ai3" ? "VS 电脑" : "秘密选择";
    els.choiceHint.textContent = p.flaw > 0
      ? "你处于破绽：本回合只能自爆或无行动。"
      : "点击操作卡；需要目标的技能会弹出目标选择。灰掉的操作表示攒不足。";

    const legal = Engine.getLegalActions(game, p.id);
    const options = buildDisplayOptions(p, legal);
    displayedOptions = options;

    if (selectedOption && !legal.some(function (opt) {
      return optionKey(opt) === optionKey(selectedOption);
    }) && !selectedOption.disabled) {
      clearSelection();
    }

    els.actionGrid.innerHTML = "";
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
        const selected = optionKey(selectedOption) === optionKey(opt);
        btn.type = "button";
        btn.className = "action-card cat-" + opt.category +
          (selected ? " is-selected" : "");
        btn.disabled = opt.disabled;
        btn.dataset.actionType = opt.type;
        btn.dataset.actionName = opt.name;
        btn.setAttribute("aria-label", opt.name + "，快捷键 Shift+" +
          ((window.BoBoZanHotkeys && window.BoBoZanHotkeys.keyFor(opt.type, opt.dual)) || ""));
        if (opt.disabled) btn.title = "攒不足或当前不可用";
        btn.innerHTML =
          '<span class="action-top">' +
            '<span class="action-name"><span class="action-key">' +
              escapeHtml((window.BoBoZanHotkeys && window.BoBoZanHotkeys.shortcutFor(opt.type, opt.dual)) || "") +
              "</span>" + skillNameHtml(opt.type, opt.name) + "</span>" +
            '<span class="action-cost">' + (opt.cost === 0 ? "免费" : opt.cost + " 攒") + "</span>" +
          "</span>" +
          '<span class="action-brief">' + escapeHtml(opt.brief || "") + "</span>" +
          '<span class="action-desc">' + escapeHtml(opt.desc || "") + "</span>";
        btn.addEventListener("click", function () {
          if (opt.disabled) return;
          selectOption(opt, p);
        });
        if (window.BoBoZanSkillTooltip) {
          window.BoBoZanSkillTooltip.attach(btn, opt);
        }
        cardBox.appendChild(btn);
      });
      els.actionGrid.appendChild(row);
    });

    renderTargetArea(p);

    const technicalExplosion = technicalSelection(p);
    if (!selectedOption) {
      els.selectedLine.textContent = "尚未选择操作";
    } else if (technicalExplosion && selectedOption.disabled) {
      els.choiceHint.textContent = "⚠ 已选择不可用技能。再按 Enter 或点击右侧按钮将触发技术性爆炸并立即出局。";
      els.selectedLine.textContent = "⚠ 技术性爆炸：原技能「" +
        skillNameText(selectedOption.type, selectedOption.name) + "」不可用，确认后立即出局";
      els.selectedLine.classList.add("is-warning");
      els.confirmBtn.classList.add("is-technical");
      els.confirmBtn.textContent = "技术性爆炸";
      if (choicePanel) choicePanel.classList.add("is-danger");
    } else if (technicalExplosion) {
      els.choiceHint.textContent = "⚠ 单体技能指向了已阵亡玩家。再按 Enter 或点击右侧按钮将触发技术性爆炸。";
      els.selectedLine.textContent = "⚠ 技术性爆炸：目标「" + playerName(selectedTarget) +
        "」已阵亡，确认后立即出局";
      els.selectedLine.classList.add("is-warning");
      els.confirmBtn.classList.add("is-technical");
      els.confirmBtn.textContent = "技术性爆炸";
      if (choicePanel) choicePanel.classList.add("is-danger");
    } else {
      let line = "已选：" + skillNameText(selectedOption.type, selectedOption.name) +
        (selectedOption.cost === 0 ? " · 免费" : " · " + selectedOption.cost + " 攒");
      if (selectedOption.needsTwoTargets) {
        line += selectedTargets.length
          ? " · 目标 " + selectedTargets.map(playerName).join("、")
          : " · 还需选择两名目标";
      } else if (selectedOption.needsTarget) {
        line += selectedTarget ? " · 目标 " + playerName(selectedTarget) : " · 还需选择目标";
      }
      els.selectedLine.textContent = line;
    }

    const targetReady = technicalExplosion ? true
      : !selectedOption ? false
      : selectedOption.needsTwoTargets ? selectedTargets.length === 2
      : selectedOption.needsTarget ? !!selectedTarget
      : true;
    els.confirmBtn.disabled = !selectedOption || !targetReady;
  }

  function renderTargetArea(p) {
    if (!selectedOption || selectedOption.disabled || !selectedOption.needsTarget) {
      els.targetArea.hidden = true;
      return;
    }

    const others = selectedOption.needsTwoTargets
      ? game.players.filter(function (x) { return x.alive && x.id !== p.id; })
      : game.players.filter(function (x) { return x.id !== p.id; });
    if (!others.length) {
      els.targetArea.hidden = true;
      return;
    }

    if (!selectedOption.needsTwoTargets && others.length === 1) {
      selectedTarget = others[0].id;
    }

    const multi = selectedOption.needsTwoTargets;
    els.targetArea.hidden = false;
    els.targetArea.innerHTML =
      '<div class="target-label">' + (multi ? "选择两名目标（当前 " + selectedTargets.length + "/2）" : "选择目标") + "</div>" +
      '<div class="target-list">' +
        others.map(function (t) {
          const isSelected = multi
            ? selectedTargets.indexOf(t.id) >= 0
            : selectedTarget === t.id;
          const fixedNumber = game.players.indexOf(t) + 1;
          const targetKey = multi ? String(fixedNumber) : "⇧" + fixedNumber;
          return '<button type="button" class="target-btn' + (isSelected ? " is-selected" : "") +
            (t.alive ? "" : " is-dead") + '" data-target="' + escapeHtml(t.id) + '"' +
            (t.alive ? "" : " disabled") +
            '><span class="target-key">' + targetKey + "</span>" + escapeHtml(t.name) +
            (t.alive ? "" : '<small>已阵亡</small>') + "</button>";
        }).join("") +
      "</div>";

    els.targetArea.querySelectorAll(".target-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.getAttribute("data-target");
        if (multi) {
          const index = selectedTargets.indexOf(id);
          if (index >= 0) {
            selectedTargets.splice(index, 1);
          } else {
            if (selectedTargets.length >= 2) selectedTargets.shift();
            selectedTargets.push(id);
          }
        } else {
          selectedTarget = id;
        }
        renderChoice();
        refreshBoardIfCircle();
      });
    });
  }

  function selectOption(opt, p) {
    if (busy || game.phase !== "choosing") return;
    selectedOption = opt;
    selectedTarget = null;
    selectedTargets = [];

    const others = opt.needsTwoTargets
      ? game.players.filter(function (x) { return x.alive && x.id !== p.id; })
      : game.players.filter(function (x) { return x.id !== p.id; });

    if (opt.disabled) {
      selectedTarget = null;
      selectedTargets = [];
    } else if (opt.needsTwoTargets) {
      selectedTargets = others.slice(0, 2).map(function (x) { return x.id; });
    } else if (opt.needsTarget) {
      selectedTarget = others.length === 1 ? others[0].id : null;
    }

    renderChoice();
    refreshBoardIfCircle();
  }

  function confirmChoice() {
    if (!game || game.phase !== "choosing" || busy || !selectedOption) return;

    const p = game.players[chooser];
    if (!p || !p.alive) return;

    if (!selectedOption.disabled) {
      if (selectedOption.needsTwoTargets && selectedTargets.length !== 2) return;
      if (selectedOption.needsTarget && !selectedTarget) return;
    }

    const technicalExplosion = technicalSelection(p);
    const action = technicalExplosion
      ? { type: "technicalExplosion" }
      : { type: selectedOption.type };
    if (!technicalExplosion && selectedOption.needsTwoTargets) {
      action.targets = selectedTargets.slice();
    } else if (!technicalExplosion && selectedOption.needsTarget) {
      action.target = selectedTarget;
    }

    pending[chooser] = action;
    clearSelection();
    advanceAfterHuman();
  }

  function showPrivacyFor(index) {
    els.privacyTitle.textContent = "请把设备交给 " + game.players[index].name;
    els.privacyBtn.textContent = "我是" + game.players[index].name;
    els.privacyOverlay.hidden = false;
  }

  /* 人类确认后：先安排 AI / 阵亡玩家，再交棒下一位人类或结算 */
  function advanceAfterHuman() {
    const n = game.players.length;

    // 阵亡玩家自动无行动
    for (let i = 0; i < n; i++) {
      if (!game.players[i].alive && !pending[i]) pending[i] = { type: "noop" };
    }

    const aiPending = [];
    for (let i = 0; i < n; i++) {
      if (isAiSeat(i) && game.players[i].alive && !pending[i]) aiPending.push(i);
    }

    const nextHuman = (function () {
      for (let i = chooser + 1; i < n; i++) {
        if (!isAiSeat(i) && game.players[i].alive) return i;
      }
      return -1;
    })();

    if (!aiPending.length) {
      if (nextHuman < 0) {
        resolveNow();
      } else {
        chooser = nextHuman;
        busy = true;
        renderAll();
        showPrivacyFor(nextHuman);
      }
      return;
    }

    // 有电脑座位：逐个“思考”，结束后交棒或结算
    busy = true;
    let idx = 0;
    const step = function () {
      if (idx >= aiPending.length) {
        if (nextHuman < 0) {
          resolveNow();
        } else {
          chooser = nextHuman;
          busy = false;
          renderAll();
          showPrivacyFor(nextHuman);
        }
        return;
      }
      const seat = aiPending[idx++];
      pending[seat] = AI.choose(game, game.players[seat].id);
      renderAll();
      aiTimer = setTimeout(step, 320);
    };
    step();
  }

  /* ------------------------------------------------------------------ *
   * 结算与揭晓
   * ------------------------------------------------------------------ */

  function resolveNow() {
    if (!game || game.phase !== "choosing") return;

    const actions = pending.slice();
    pending = new Array(game.players.length).fill(null);
    chooser = 0;
    busy = false;
    clearSelection();

    try {
      Engine.resolveRound(game, actions);
      replaySnapshots.push({
        round: game.round,
        players: game.players.map(function (p) { return Object.assign({}, p); })
      });
    } catch (error) {
      console.error(error);
      els.selectedLine.textContent = "结算出错：" + error.message;
      renderAll();
      return;
    }

    renderAll();
    showReveal();
  }

  function actionTargetText(action) {
    if (action.targets && action.targets.length) {
      return "目标 " + action.targets.map(playerName).join("、");
    }
    if (action.target) {
      return "目标 " + playerName(action.target);
    }
    if (action.category === "defense") return "自身";
    if (action.type === "selfdestruct") return "邻位";
    if (action.type === "haixiao" || action.type === "chui" ||
        action.type === "sheshen" || action.type === "nuke") {
      return action.aoeForm === "single" ? "单体（唯一敌人）" : "全体敌人";
    }
    return "—";
  }

  const RELATION_SVG_NS = "http://www.w3.org/2000/svg";
  const RELATION_COLORS = [
    "#e25b54", "#42a99b", "#8d70c2", "#d3a33f",
    "#e27f42", "#5d91cf", "#c86692", "#72aa61"
  ];
  const RELATION_AOE = new Set(["haixiao", "chui", "sheshen", "nuke"]);

  function relationColor(seat) {
    if (window.BoBoZanBoard && BoBoZanBoard.seatColor) return BoBoZanBoard.seatColor(seat);
    return RELATION_COLORS[seat % RELATION_COLORS.length];
  }

  function relationTextColor(seat) {
    if (window.BoBoZanBoard && BoBoZanBoard.seatTextColor) return BoBoZanBoard.seatTextColor(seat);
    return "#fffaf0";
  }

  function relationSvgNode(name, attrs, text) {
    const node = document.createElementNS(RELATION_SVG_NS, name);
    Object.keys(attrs || {}).forEach(function (key) {
      node.setAttribute(key, attrs[key]);
    });
    if (text != null) node.textContent = text;
    return node;
  }

  function relationPositions(count) {
    if (count === 2) {
      return [{ x: 320, y: 70 }, { x: 320, y: 258 }];
    }
    const positions = [];
    const centerX = 320;
    const centerY = 164;
    const radius = count <= 3 ? 108 : count === 4 ? 112 : 120;
    for (let i = 0; i < count; i += 1) {
      const angle = -Math.PI / 2 + (i * Math.PI * 2) / count;
      positions.push({
        x: centerX + Math.cos(angle) * radius,
        y: centerY + Math.sin(angle) * radius
      });
    }
    return positions;
  }

  function relationTargets(action, seat, actions) {
    const aliveEnemies = actions.map(function (item, index) {
      return item.aliveAtStart !== false && index !== seat ? index : -1;
    }).filter(function (index) { return index >= 0; });

    if (action.type === "selfdestruct") {
      if (actions.length === 2) return [1 - seat];
      return [
        (seat - 1 + actions.length) % actions.length,
        (seat + 1) % actions.length
      ];
    }
    if (RELATION_AOE.has(action.type)) {
      return action.aoeForm === "single" ? aliveEnemies.slice(0, 1) : aliveEnemies;
    }
    return actionTargetIds(action).map(function (id) {
      return actions.findIndex(function (item) { return item.playerId === id; });
    }).filter(function (index) { return index >= 0; });
  }

  function renderRevealRelations(round) {
    if (!els.revealRelations || !round) return;
    els.revealRelations.innerHTML = "";

    const actions = round.actions || [];
    const count = actions.length;
    const positions = relationPositions(count);
    const center = {
      x: positions.reduce(function (sum, point) { return sum + point.x; }, 0) / count,
      y: positions.reduce(function (sum, point) { return sum + point.y; }, 0) / count
    };
    const svg = relationSvgNode("svg", {
      class: "relation-graph",
      viewBox: "0 0 640 330",
      role: "img",
      "aria-label": "第 " + round.round + " 回合技能指向关系"
    });
    const title = relationSvgNode("title", {}, "第 " + round.round + " 回合技能指向关系");
    svg.appendChild(title);

    const defs = relationSvgNode("defs", {});
    for (let i = 0; i < count; i += 1) {
      const marker = relationSvgNode("marker", {
        id: "relation-arrow-" + i,
        viewBox: "0 0 12 12",
        refX: "10",
        refY: "6",
        markerWidth: "8",
        markerHeight: "8",
        orient: "auto",
        markerUnits: "userSpaceOnUse"
      });
      marker.appendChild(relationSvgNode("path", {
        d: "M1 1 L11 6 L1 11 Z",
        fill: relationColor(i)
      }));
      defs.appendChild(marker);
    }
    svg.appendChild(defs);

    const edges = [];
    const selfActions = {};
    actions.forEach(function (action, seat) {
      if (action.aliveAtStart === false) return;
      if (action.category === "defense" || action.category === "zan" || action.type === "noop") {
        selfActions[seat] = skillNameText(action.type, action.name);
      }
      if (action.type === "selfdestruct") selfActions[seat] = skillNameText(action.type, "自爆") + " · 自己";

      relationTargets(action, seat, actions).forEach(function (targetSeat) {
        edges.push({
          source: seat,
          target: targetSeat,
          label: skillNameText(action.type, action.name),
          kind: action.category
        });
      });
    });

    const edgePair = function (source, target) {
      return edges.some(function (edge) {
        return edge.source === target && edge.target === source;
      });
    };

    edges.forEach(function (edge) {
      const source = positions[edge.source];
      const target = positions[edge.target];
      if (!source || !target) return;
      const dx = target.x - source.x;
      const dy = target.y - source.y;
      const length = Math.hypot(dx, dy) || 1;
      const ux = dx / length;
      const uy = dy / length;
      const nx = -uy;
      const ny = ux;
      const midX = (source.x + target.x) / 2;
      const midY = (source.y + target.y) / 2;
      const mutual = edgePair(edge.source, edge.target);
      let side = 1;
      let normalX = nx;
      let normalY = ny;
      if (count > 2) {
        // 互指箭头共享同一条基准法线；顺时针座位号更大的线弯得更外。
        const lowSeat = Math.min(edge.source, edge.target);
        const highSeat = Math.max(edge.source, edge.target);
        const chordX = positions[highSeat].x - positions[lowSeat].x;
        const chordY = positions[highSeat].y - positions[lowSeat].y;
        const chordLength = Math.hypot(chordX, chordY) || 1;
        normalX = -chordY / chordLength;
        normalY = chordX / chordLength;
        const outward = normalX * (midX - center.x) + normalY * (midY - center.y);
        const outwardSide = Math.abs(outward) > 0.5 ? Math.sign(outward) : 1;
        // 互指时一条线走外侧、一条线走内侧，保证 A→B 与 B→A 明显分开。
        side = mutual
          ? (edge.source < edge.target ? -outwardSide : outwardSide)
          : outwardSide;
      } else {
        side = edge.source < edge.target ? 1 : -1;
      }
      const bend = mutual ? 25 : 12 + edge.source * 4;
      const startX = source.x + ux * 30;
      const startY = source.y + uy * 30;
      const endX = target.x - ux * 30;
      const endY = target.y - uy * 30;
      const controlX = midX + normalX * side * bend;
      const controlY = midY + normalY * side * bend;
      const color = relationColor(edge.source);

      const path = relationSvgNode("path", {
        class: "relation-edge",
        d: "M" + startX.toFixed(1) + " " + startY.toFixed(1) +
          " Q" + controlX.toFixed(1) + " " + controlY.toFixed(1) +
          " " + endX.toFixed(1) + " " + endY.toFixed(1),
        stroke: color,
        "marker-end": "url(#relation-arrow-" + edge.source + ")"
      });
      path.appendChild(relationSvgNode("title", {}, actions[edge.source].name + " 对 " +
        (game.players[edge.target] ? game.players[edge.target].name : (edge.target + 1) + "号") +
        " 使用「" + edge.label + "」"));
      svg.appendChild(path);

      const t = mutual ? 0.3 : 0.52;
      const labelX = (1 - t) * (1 - t) * startX + 2 * (1 - t) * t * controlX + t * t * endX;
      const labelY = (1 - t) * (1 - t) * startY + 2 * (1 - t) * t * controlY + t * t * endY;
      const labelWidth = Math.max(42, edge.label.length * 14 + 14);
      const label = relationSvgNode("g", {
        class: "relation-edge-label",
        transform: "translate(" + labelX.toFixed(1) + " " + labelY.toFixed(1) + ")"
      });
      label.appendChild(relationSvgNode("rect", {
        x: -labelWidth / 2,
        y: -13,
        width: labelWidth,
        height: 26,
        rx: 8,
        stroke: color
      }));
      label.appendChild(relationSvgNode("text", {
        x: 0,
        y: 1,
        "text-anchor": "middle",
        "dominant-baseline": "middle"
      }, edge.label));
      svg.appendChild(label);
    });

    positions.forEach(function (point, seat) {
      const player = game.players[seat];
      const color = relationColor(seat);
      const group = relationSvgNode("g", {
        class: "relation-seat" + (player && player.alive ? "" : " is-dead"),
        transform: "translate(" + point.x.toFixed(1) + " " + point.y.toFixed(1) + ")",
        style: "color:" + color
      });
      group.appendChild(relationSvgNode("circle", {
        class: "relation-seat-ring",
        cx: 0,
        cy: 0,
        r: 25,
        fill: color
      }));
      group.appendChild(relationSvgNode("text", {
        class: "relation-seat-number",
        x: 0,
        y: 1,
        "text-anchor": "middle",
        "dominant-baseline": "middle",
        style: "fill:" + relationTextColor(seat)
      }, seat + 1));
      group.appendChild(relationSvgNode("text", {
        class: "relation-seat-name",
        x: 0,
        y: 43,
        "text-anchor": "middle"
      }, player ? player.name : (seat + 1) + "号"));
      if (selfActions[seat]) {
        const width = Math.max(66, selfActions[seat].length * 14 + 16);
        let selfX = 0;
        let selfY = 0;
        if (count === 2) {
          selfX = seat === 0 ? -72 : 72;
        } else {
          const dx = point.x - center.x;
          const dy = point.y - center.y;
          const distance = Math.hypot(dx, dy) || 1;
          selfX = (dx / distance) * 70;
          selfY = (dy / distance) * 34;
        }
        group.appendChild(relationSvgNode("rect", {
          class: "relation-self-bg",
          x: selfX - width / 2,
          y: selfY - 12,
          width: width,
          height: 24,
          rx: 8,
          stroke: color
        }));
        group.appendChild(relationSvgNode("text", {
          class: "relation-self-text",
          x: selfX,
          y: selfY + 1,
          "text-anchor": "middle",
          "dominant-baseline": "middle"
        }, selfActions[seat]));
      }
      svg.appendChild(group);
    });

    els.revealRelations.appendChild(svg);
  }

  function showReveal() {
    const round = game.lastRound;
    if (!round) return;

    els.revealTitle.textContent = "第 " + round.round + " 回合 · 揭晓";
    els.revealPhase.textContent = game.phase === "gameover" ? "对局结束" : "结算完成";

    els.revealActions.className = "reveal-actions reveal-" + game.players.length;
    renderRevealRelations(round);

    const order = round.actions.map(function (action, index) { return index; }).sort(function (a, b) {
      const aliveA = round.actions[a].aliveAtStart !== false;
      const aliveB = round.actions[b].aliveAtStart !== false;
      if (aliveA !== aliveB) return aliveA ? -1 : 1;
      return a - b;
    });

    els.revealActions.innerHTML = order.map(function (index) {
      const action = round.actions[index];
      const p = game.players[index];
      const dead = action.aliveAtStart === false;
      return '<div class="reveal-action cat-' + (dead ? "special" : action.category) + '">' +
        '<div class="reveal-player">' + escapeHtml(p.name) + "</div>" +
        '<div class="reveal-name">' + (dead ? "死亡" : skillNameHtml(action.type, action.name)) + "</div>" +
        '<div class="reveal-target">' + escapeHtml(dead ? "—" : actionTargetText(action)) + "</div>" +
      "</div>";
    }).join("");

    els.revealLog.innerHTML = logLines(round.log);
    els.revealLog.scrollTop = 0;
    els.revealContinueBtn.textContent = game.phase === "gameover" ? "查看结果" : "继续下一回合";
    els.revealOverlay.hidden = false;
  }

  function continueReveal() {
    els.revealOverlay.hidden = true;
    if (!game) return;

    if (game.phase === "gameover") {
      showEnd();
      return;
    }

    Engine.beginRound(game);
    chooser = 0;
    pending = new Array(game.players.length).fill(null);
    busy = false;
    clearSelection();
    beginSelectionPhase();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showEnd() {
    els.revealOverlay.hidden = true;

    const winnerId = game.winner;
    const winner = winnerId ? Engine.getPlayer(game, winnerId) : null;

    if (!winner) {
      els.endTitle.textContent = "并列";
      els.endSub.textContent = game.players.some(p => p.alive) ? "达到回合上限，存活玩家先比较血量，血量相同再比较攒数，两项相同则并列。" : "最后的玩家同时倒下。";
    } else if (game.players.length > 2) {
      els.endTitle.textContent = winner.name + " 获胜";
      els.endSub.textContent = "后倒下的人更接近胜利。";
    } else if (mode === "ai" || mode === "ai3") {
      els.endTitle.textContent = winner.id === game.players[0].id ? "你赢了" : "你输了";
      els.endSub.textContent = winner.id === game.players[0].id ? "你活到了最后。" : "电脑活到了最后。";
    } else {
      els.endTitle.textContent = winner.name + " 获胜";
      els.endSub.textContent = "后倒下的人更接近胜利。";
    }

    els.endRanking.innerHTML = game.ranking.map(function (row) {
      return '<div class="rank-row' + (row.rank === 1 ? " is-first" : "") + '">' +
        '<div class="rank-index">' + row.rank + "</div>" +
        '<div class="rank-name">' + escapeHtml(row.name) + "</div>" +
        '<div class="rank-meta">' +
          (row.alive
            ? "存活 · HP " + row.hp + " · 攒 " + (Engine.getPlayer(game, row.playerId) ? Engine.getPlayer(game, row.playerId).zan : 0)
            : "第 " + row.deathRound + " 回合 · 速度 " + row.deathTier + " 倒下") +
        "</div>" +
      "</div>";
    }).join("");

    if (els.endReplayBtn) els.endReplayBtn.hidden = !replaySnapshots.length;
    els.endOverlay.hidden = false;
  }

  /* ------------------------------------------------------------------ *
   * 键盘快捷键
   * ------------------------------------------------------------------ */

  function handleHotkey(event) {
    const tag = (event.target && event.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const settingsOverlay = document.querySelector("#settingsOverlay");
    if (settingsOverlay && !settingsOverlay.hidden) return;
    if (!game || game.phase !== "choosing" || busy) return;

    const p = game.players[chooser];
    if (!p || !p.alive) return;

    if (event.key === "Enter") {
      if (!els.confirmBtn.disabled) {
        event.preventDefault();
        confirmChoice();
      }
      return;
    }
    if (event.key === "Escape") {
      clearSelection();
      renderChoice();
      refreshBoardIfCircle();
      return;
    }

    const hotkeys = window.BoBoZanHotkeys;
    if (hotkeys) {
      const opt = hotkeys.actionByKey(displayedOptions, event.key,
        selectedOption ? (selectedOption.type + (selectedOption.dual ? ":dual" : "")) : "",
        event);
      if (opt) {
        event.preventDefault();
        selectOption(opt, p);
        return;
      }
    }

    if (!selectedOption || selectedOption.disabled || !selectedOption.needsTarget) return;
    const others = selectedOption.needsTwoTargets
      ? game.players.filter(function (x) { return x.alive && x.id !== p.id; })
      : game.players.filter(function (x) { return x.id !== p.id; });
    const num = hotkeys.targetIndexFromEvent(event);
    if (!(num >= 1 && num <= 9)) return;
    if (!selectedOption.needsTwoTargets && others.length > 1 && !event.shiftKey) return;
    const target = game.players[num - 1];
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
    refreshBoardIfCircle();
  }

  /* ------------------------------------------------------------------ *
   * 事件绑定
   * ------------------------------------------------------------------ */

  function decorateStaticSkillNames() {
    const typeByName = {};
    Object.keys(Engine.ACTIONS).forEach(function (type) {
      typeByName[Engine.ACTIONS[type].name] = type;
    });
    document.querySelectorAll(".rule-table td:first-child").forEach(function (cell) {
      if (cell.querySelector(".skill-emoji")) return;
      const type = typeByName[cell.textContent.trim()];
      if (type) cell.insertAdjacentHTML("beforeend", skillEmojiHtml(type));
    });
  }

  function init() {
    document.addEventListener("keydown", handleHotkey);
    decorateStaticSkillNames();
    document.addEventListener("bobozan:settingschange", function () {
      if (game) renderAll();
    });

    document.querySelectorAll(".mode-card[data-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (btn.disabled) return;
        startGame(btn.getAttribute("data-mode"));
      });
    });

    els.rulesBtn.addEventListener("click", function () {
      els.rulesOverlay.hidden = false;
    });
    els.rulesCloseBtn.addEventListener("click", function () {
      els.rulesOverlay.hidden = true;
    });
    els.rulesOverlay.addEventListener("click", function (event) {
      if (event.target === els.rulesOverlay) els.rulesOverlay.hidden = true;
    });

    els.confirmBtn.addEventListener("click", confirmChoice);
    els.privacyBtn.addEventListener("click", function () {
      els.privacyOverlay.hidden = true;
      busy = false;
      clearSelection();
      renderAll();
    });
    els.revealContinueBtn.addEventListener("click", continueReveal);
    els.endRestartBtn.addEventListener("click", function () {
      startGame(lastMode);
    });
    els.endHomeBtn.addEventListener("click", showStart);
    els.homeBtn.addEventListener("click", showStart);
    els.restartBtn.addEventListener("click", function () {
      startGame(lastMode);
    });

    // 单机/同屏模式：把当前对局保存为一个 JSON 文件下载到本地
    function saveLocalGame() {
      if (!game) return;
      const pad = function (n) { return n < 10 ? "0" + n : String(n); };
      const now = new Date();
      const data = {
        app: "波波攒",
        version: "ver26.11.08",
        mode: mode + "（单机）",
        ruleset: game.ruleset,
        savedAt: now.toISOString(),
        round: game.round,
        phase: game.phase,
        initialPlayers: replayInitial,
        snapshots: replaySnapshots,
        players: game.players.map(function (p) {
          return {
            name: p.name, ai: !!p.ai, personality: p.personality || null,
            hp: p.hp, zan: p.zan, buff: p.buff || null, alive: p.alive
          };
        }),
        history: game.history
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "波波攒_" + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
        "_" + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + ".json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
    els.saveBtn.addEventListener("click", saveLocalGame);
    els.endSaveBtn.addEventListener("click", saveLocalGame);
    if (els.endReplayBtn) {
      els.endReplayBtn.addEventListener("click", function () {
        if (window.BoBoZanReplay) {
          BoBoZanReplay.open({
            room: "单机",
            initialPlayers: replayInitial || [],
            snapshots: replaySnapshots,
            history: game ? game.history : []
          });
        }
      });
    }

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !els.rulesOverlay.hidden) {
        els.rulesOverlay.hidden = true;
      }
      if (event.key !== "Enter") return;
      if (!els.revealOverlay.hidden) {
        event.preventDefault();
        continueReveal();
        return;
      }
      if (!els.endOverlay.hidden) {
        event.preventDefault();
        startGame(lastMode);
        return;
      }
      if (!els.rulesOverlay.hidden) {
        event.preventDefault();
        els.rulesOverlay.hidden = true;
      }
    });

    showStart();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
