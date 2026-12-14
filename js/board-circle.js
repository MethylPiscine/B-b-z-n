/*
 * 波波攒 · 新版圆形棋盘（MVP 0.4）
 *
 * 玩家围成一圈；HP / 攒支持两种显示：
 *   count: 图标 + 数字
 *   pips : 一颗颗排布
 *
 * 设置存在 localStorage（bobozan_ui），首页和联机页共用。
 */
(function (root) {
  "use strict";

  const KEY = "bobozan_ui";
  // 页面启动时由 settings-ui.js 载入 js/data/settings.json。
  const DEFAULTS = {};

  /* 线路编号 1–8 对应座位 1–8；色值来自 Wikidata P465（sRGB）。 */
  const SEAT_PALETTES = {
    beijing: {
      name: "北京地铁",
      colors: ["#A12830", "#00529B", "#D90627", "#008193", "#AE005F", "#BB8900", "#FFC66E", "#00997A"]
    },
    tianjin: {
      name: "天津地铁",
      colors: ["#BD0016", "#ECE114", "#128BBE", "#1C7736", "#FB6F14", "#9F216F", "#B17833", "#602E7C"]
    }
  };

  function getSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
      const settings = { ...DEFAULTS };
      const aliases = { qinghua: "tsinghua", beiyang: "peiyang" };
      if (Object.hasOwn(aliases, saved?.theme)) saved.theme = aliases[saved.theme];
      for (const key of Object.keys(DEFAULTS)) {
        if (Object.hasOwn(saved || {}, key) && root.BoBoZanSettings.validSetting(key,saved[key])) {
          settings[key] = saved[key];
        }
      }
      return settings;
    } catch (error) {
      return Object.assign({}, DEFAULTS);
    }
  }

  // 导入设置只能引用已授权的本地句柄或项目发布目录内的单个 JSON。
  function validStrategyRef(ref) {
    if (ref === null) return true;
    if (typeof ref === "string") {
      return /^training\/outputs\/releases\/[a-zA-Z0-9_(),. -]{1,240}\.json$/i.test(ref);
    }
    return !!ref && Object.keys(ref).length === 2 && typeof ref.id === "string" &&
      /^[0-9a-f-]{36}$/.test(ref.id) && typeof ref.name === "string" &&
      ref.name.length <= 255 && !/[\\/]/.test(ref.name) && /\.json$/i.test(ref.name);
  }

  function validTemperature(value) {
    return typeof value === "number" && Number.isInteger(value * 10) && value >= 1 && value <= 3;
  }

  function validModifier(code) {
    return typeof code === "string" && /^(Space|AltLeft|AltRight|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Period|Slash|Digit0|Numpad0|NumpadAdd|NumpadSubtract|NumpadMultiply|NumpadDivide|NumpadDecimal|CapsLock|Tab|F[1-9]|F1[0-2])$/.test(code);
  }

  function saveSettings(patch) {
    const next = Object.assign(getSettings(), patch || {});
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (error) { /* 忽略 */ }
    return next;
  }

  function contrastText(hex) {
    const value = String(hex || "").replace("#", "");
    if (value.length !== 6) return "#fffaf0";
    const channels = [0, 2, 4].map(function (index) {
      const channel = parseInt(value.slice(index, index + 2), 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
    });
    const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    return luminance > 0.56 ? "#20262e" : "#fffaf0";
  }

  function seatColor(seat, paletteId) {
    const paletteKey = paletteId || getSettings().seatPalette;
    const palette = SEAT_PALETTES[paletteKey] || SEAT_PALETTES.beijing;
    return palette.colors[((seat % palette.colors.length) + palette.colors.length) % palette.colors.length];
  }

  function seatTextColor(seat, paletteId) {
    return contrastText(seatColor(seat, paletteId));
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function hexHpHtml(p, seat) {
    const hp = Math.max(0, Number(p.hp) || 0);
    const maxHp = Math.max(1, Number(p.maxHp) || 6);
    const filled = Math.max(0, Math.min(6, Math.ceil((hp / maxHp) * 6)));
    const centerX = 32;
    const centerY = 32;
    const radius = 27;
    let sectors = "";
    let outline = "";

    for (let i = 0; i < 6; i += 1) {
      const a1 = -Math.PI / 2 + (i * Math.PI) / 3;
      const a2 = -Math.PI / 2 + ((i + 1) * Math.PI) / 3;
      const x1 = centerX + Math.cos(a1) * radius;
      const y1 = centerY + Math.sin(a1) * radius;
      const x2 = centerX + Math.cos(a2) * radius;
      const y2 = centerY + Math.sin(a2) * radius;
      const isFull = i >= 6 - filled;
      sectors += '<path class="hex-hp-seg ' + (isFull ? "is-full" : "is-empty") +
        '" d="M' + centerX + " " + centerY + " L" + x1.toFixed(2) + " " + y1.toFixed(2) +
        " L" + x2.toFixed(2) + " " + y2.toFixed(2) + ' Z"/>';
    }

    for (let i = 0; i < 6; i += 1) {
      const angle = -Math.PI / 2 + (i * Math.PI) / 3;
      outline += (i ? " " : "") + (centerX + Math.cos(angle) * radius).toFixed(2) + "," +
        (centerY + Math.sin(angle) * radius).toFixed(2);
    }

    return '<span class="res-line hex-hp-line">' +
      '<svg class="hex-hp" style="color:' + seatColor(seat || 0) + '" viewBox="0 0 64 64" role="img" aria-label="血量 ' +
      hp + " / " + maxHp + '">' +
      sectors +
      '<polygon class="hex-hp-outline" points="' + outline + '"/>' +
      '<text class="hex-hp-value" x="32" y="33">' + hp + "</text>" +
      "</svg></span>";
  }

  function hpHtml(p, mode, seat) {
    const hp = Math.max(0, p.hp);
    if (mode === "hex") return hexHpHtml(p, seat);
    if (mode === "count" || p.maxHp > 30) {
      return '<span class="res-line">' +
        '<svg class="hp-heart" viewBox="0 0 24 24" aria-hidden="true">' +
          '<path d="M12 21.2 10.4 19.8C5.2 15.2 2 12.3 2 8.7 2 5.8 4.2 3.6 7.1 3.6c1.7 0 3.3.8 4.3 2.1 1-1.3 2.6-2.1 4.3-2.1 2.9 0 5.1 2.2 5.1 5.1 0 3.6-3.2 6.5-8.4 11.1L12 21.2Z"/>' +
        "</svg>" +
        '<span class="res-num">' + hp + "</span></span>";
    }
    let pips = "";
    for (let i = 0; i < (p.maxHp || 6); i++) {
      pips += '<span class="mini-hp' + (i < hp ? " is-full" : "") + '"></span>';
    }
    return '<span class="res-line"><span class="mini-hp-row">' + pips + '</span><span class="res-num small">' + hp + "</span></span>";
  }

  function zanHtml(p, mode) {
    if (p.infinity) {
      return '<span class="res-line"><span class="zan-icon"></span><span class="res-num">∞</span></span>';
    }
    if (mode === "count") {
      return '<span class="res-line"><span class="zan-icon"></span><span class="res-num">' + p.zan + "</span></span>";
    }
    const shown = Math.min(p.zan, 12);
    let pips = "";
    for (let i = 0; i < shown; i++) pips += '<span class="mini-zan"></span>';
    if (p.zan > shown) pips += '<span class="mini-more">+' + (p.zan - shown) + "</span>";
    if (!shown) pips = '<span class="mini-none">0</span>';
    return '<span class="res-line"><span class="mini-zan-row">' + pips + "</span></span>";
  }

  function statusHtml(p, moved) {
    const chips = [];
    if (p.alive && p.connected === false) chips.push('<span class="mini-status">离线 · AI 托管</span>');
    if (p.alive && moved) chips.push('<span class="mini-status def">已出招</span>');
    if (p.flaw > 0) chips.push('<span class="mini-status flaw">破绽×' + p.flaw + "</span>");
    if (p.pendingFlaw > 0) chips.push('<span class="mini-status flaw-next">破绽待生效×' + p.pendingFlaw + "</span>");
    if (p.infinity) chips.push('<span class="mini-status inf">无限攒</span>');
    if (p.alive && p.silenced) chips.push('<span class="mini-status silence">沉默</span>');
    if (p.defense) chips.push('<span class="mini-status def">防御</span>');
    if (!p.alive) {
      chips.push('<span class="mini-status dead">已阵亡</span>');
      chips.push('<span class="mini-status silence">沉默</span>');
    }
    return chips.length ? chips.join("") : '<span class="mini-status normal">正常</span>';
  }

  function fistBadgeHtml(p, round) {
    const hasFist = !!p.hasFist;
    const received = Number(p.fistsReceived) || 0;
    const chargedRound = p.chargedRound == null ? null : Number(p.chargedRound);
    const currentRound = round == null ? null : Number(round);
    let state = "none";
    let label = "";
    let title = "没有拳";
    if (hasFist && chargedRound != null && currentRound != null &&
        (chargedRound === currentRound || chargedRound === currentRound - 1)) {
      state = "ready";
      label = "💪";
      title = chargedRound === currentRound ? "已蓄力，下一回合可以出拳" : "已蓄力，本回合可以出拳";
    } else if (hasFist) {
      state = "owned";
      label = "✊";
      title = "持有一拳，尚未完成蓄力";
    } else if (received > 0) {
      state = "used";
      label = "✊";
      title = "本局的一拳已经用完";
    }
    return '<span class="fist-badge fist-' + state + '" title="' + title + '" aria-label="' + title + '">' +
      label + "</span>";
  }

  function absorbHtml(p, opts) {
    if (!opts.absorbedSkills) return "";
    const names = opts.absorbedSkills(p.id) || [];
    if (!names.length) return "";
    const text = names.join("、");
    return '<div class="circle-absorb" title="上一回合吸到的技能">' +
      '<span class="circle-absorb-label">吸</span>' +
      '<b>' + escapeHtml(text) + "</b></div>";
  }

  function render(container, players, opts) {
    opts = opts || {};
    const settings = getSettings();
    const n = players.length;
    const horizontalPair = n === 2;
    root.BoBoZanMotion?.clearPreview(container);
    container.innerHTML = "";
    container.dataset.seats = n;
    container.className = "circle-board" + (opts.className ? " " + opts.className : "");

    // 座位固定按 1 → 2 → … → n 顺时针排列，阵亡后也不改变位置。
    const order = players.map(function (_, i) { return i; });

    const radius = n <= 2 ? 33 : n <= 4 ? 34 : n <= 6 ? 35 : 36;

    order.forEach(function (seat, pos) {
      const p = players[seat];
      const angle = -Math.PI / 2 + (pos * Math.PI * 2) / n;
      const x = horizontalPair ? (pos === 0 ? 25 : 75) : 50 + Math.cos(angle) * radius;
      const y = horizontalPair ? 50 : 50 + Math.sin(angle) * radius;

      const node = document.createElement("div");
      const isMe = opts.mySeat === seat;
      const isActive = opts.activeSeat === seat;
      const isTarget = (opts.selectedTargets || []).indexOf(p.id) >= 0 ||
        opts.selectedTarget === p.id;
      const controlled = (opts.adminSeats || []).indexOf(seat) >= 0;

      node.className = "circle-node" +
        (p.alive ? "" : " is-dead") +
        (isActive ? " is-turn" : "") +
        (isTarget ? " is-target" : "") +
        (isMe ? " is-me" : "") +
        (controlled ? " is-controlled" : "") +
        (opts.adminMode && opts.roles && opts.roles[seat] ? " role-" + opts.roles[seat] : "");
      node.style.left = x + "%";
      node.style.top = y + "%";
      node.dataset.seat = seat;

      node.innerHTML =
        '<div class="circle-node-hp">' + hpHtml(p, settings.hpMode, seat) + "</div>" +
        '<div class="circle-avatar" style="background:' + seatColor(seat) +
          ';color:' + seatTextColor(seat) + '">' +
          fistBadgeHtml(p, opts.round) +
          (opts.ruleset === "melee" ? "" : temporaryBadgeHtml(p)) +
          '<span class="circle-seat-no">' + (seat + 1) + "</span>" +
          (isMe ? '<i class="you-dot">你</i>' : "") +
          (controlled && !isMe ? '<i class="ctrl-dot">控</i>' : "") +
        "</div>" +
        '<div class="circle-name">' + escapeHtml(p.name) + "</div>" +
        '<div class="circle-res">' + zanHtml(p, settings.zanMode) + absorbHtml(p, opts) + "</div>" +
        '<div class="circle-status">' + statusHtml(p, opts.movedSeats?.has(seat)) + "</div>";

      node.addEventListener("click", function (event) {
        event.stopPropagation();
        if (opts.onSeatClick) opts.onSeatClick(seat, event);
      });

      node.addEventListener("contextmenu", function (event) {
        if (!opts.onSeatContextMenu) return;
        event.preventDefault();
        opts.onSeatContextMenu(seat, event);
      });

      if (opts.history) {
        node.addEventListener("mouseenter", function () {
          const html = opts.history(seat);
          if (!html) return;
          tip.innerHTML = html;
          tip.hidden = false;
          // 沿“圆心 → 头像”的方向向外弹出，避免盖住头像或跑到圆圈中心。
          // 头像中心直接用 CSS 百分比换算（offsetLeft/Top 会被 transform 干扰）。
          const lPct = parseFloat(node.style.left) || 50;
          const tPct = parseFloat(node.style.top) || 50;
          const nx = (lPct / 100) * container.clientWidth;
          const ny = (tPct / 100) * container.clientHeight;
          const cx = container.clientWidth / 2;
          const cy = container.clientHeight / 2;
          const dx = nx - cx;
          const dy = ny - cy;
          const len = Math.hypot(dx, dy) || 1;
          const ux = dx / len;
          const uy = dy / len;
          const halfW = tip.offsetWidth / 2;
          const halfH = tip.offsetHeight / 2;
          // 距离 = 节点半径 + 提示框半径 + 间隙，保证完全错开头像
          const dist = node.offsetHeight / 2 + halfH + 14;

          // 优先放“向外”，若会出屏则翻到“向内”；最后按可视区收边
          const br = container.getBoundingClientRect();
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const minX = halfW + 8 - br.left;
          const maxX = vw - halfW - 8 - br.left;
          const minY = halfH + 8 - br.top;
          const maxY = vh - halfH - 8 - br.top;
          function fits(x, y) {
            return x >= minX && x <= maxX && y >= minY && y <= maxY;
          }
          let posX = nx + ux * dist;
          let posY = ny + uy * dist;
          if (!fits(posX, posY)) {
            const flipX = nx - ux * dist;
            const flipY = ny - uy * dist;
            if (fits(flipX, flipY)) { posX = flipX; posY = flipY; }
          }
          posX = Math.max(minX, Math.min(posX, maxX));
          posY = Math.max(minY, Math.min(posY, maxY));
          tip.style.left = posX + "px";
          tip.style.top = posY + "px";
        });
        node.addEventListener("mouseleave", function () {
          tip.hidden = true;
        });
      }

      container.appendChild(node);
    });

    container.querySelectorAll(".temporary-badge").forEach((badge, seat) => {
      const skill = players[seat].temporarySkill;
      if (skill) root.BoBoZanHotkeys.paint(badge, "exclusive", skill);
    });
    if (opts.option) root.BoBoZanMotion?.preview(container, players, opts);

    const center = document.createElement("div");
    center.className = "circle-center";
    center.innerHTML =
      (opts.centerTitle ? '<div class="center-round">' + escapeHtml(opts.centerTitle) + "</div>" : "") +
      '<div class="center-mode">' + escapeHtml(opts.centerMode || "") + "</div>" +
      '<div class="center-hint">' + escapeHtml(opts.centerHint || "") + "</div>";
    container.appendChild(center);

    const tip = document.createElement("div");
    tip.className = "seat-history";
    tip.hidden = true;
    container.appendChild(tip);
  }

  function temporaryIcon(skill) {
    return skill ? (root.BoBoZanSkills?.getSkill(skill).emoji ?? "") : "";
  }

  function temporaryTitle(player) {
    const skill = player.temporarySkill;
    return skill ? "临时" + window.BoBoZan.ACTIONS[skill].name : "临时槽为空";
  }

  function temporaryBadgeHtml(player) {
    return '<span class="temporary-badge" title="' + temporaryTitle(player) + '">' +
      escapeHtml(temporaryIcon(player.temporarySkill)) + "</span>";
  }

  function renderTemporarySlot(container, player, option, selected, onSelect) {
    const slot = document.createElement("div");
    slot.className = "temporary-action-slot";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "temporary-slot-button" + (selected ? " is-selected" : "");
    if (player.temporarySkill) root.BoBoZanHotkeys.paint(button, "exclusive", player.temporarySkill);
    button.dataset.action = "useTemporary";
    button.disabled = !option || !!option.disabled;
    button.title = temporaryTitle(player);
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-pressed", String(selected));
    button.textContent = temporaryIcon(player.temporarySkill);
    if (option) root.BoBoZanSkillTooltip?.attach(button, option);
    if (option) button.addEventListener("click", onSelect);
    const label = document.createElement("span");
    const key = root.BoBoZanHotkeys?.shortcutFor("useTemporary");
    label.textContent = option && !option.disabled ? [option.name, "免费", key].filter(Boolean).join(" · ") : temporaryTitle(player);
    slot.append(button, label);
    container.appendChild(slot);
  }

  // 结算沿用原座位和头像，更新资源时不替换点击目标。
  function updateSeat(node, player, round, settings, hpOnly = false) {
    const seat = Number(node.dataset.seat);
    node.querySelector(".circle-node-hp").innerHTML = hpHtml(player, settings.hpMode, seat);
    if (hpOnly) return;
    node.classList.toggle("is-dead", !player.alive);
    node.querySelector(".circle-res").innerHTML = zanHtml(player, settings.zanMode);
    node.querySelector(".circle-status").innerHTML = statusHtml(player, false);
    node.querySelector(".fist-badge").outerHTML = fistBadgeHtml(player, round);
    const slot = node.querySelector(".temporary-badge");
    if (slot) {
      slot.outerHTML = temporaryBadgeHtml(player);
      if (player.temporarySkill) root.BoBoZanHotkeys.paint(node.querySelector(".temporary-badge"), "exclusive", player.temporarySkill);
    }
  }

  root.BoBoZanBoard = {
    updateSeat,
    getSettings: getSettings,
    saveSettings: saveSettings,
    render: render,
    seatColor: seatColor,
    seatTextColor: seatTextColor,
    SEAT_PALETTES: SEAT_PALETTES,
    renderTemporarySlot: renderTemporarySlot,
    validModifier,
    validTemperature,
    validStrategyRef,
    DEFAULTS: DEFAULTS
  };
})(typeof window !== "undefined" ? window : this);
