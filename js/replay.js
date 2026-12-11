/*
 * 波波攒 · 对局复盘
 *
 * 数据格式（ver26.11.09 新存档）：
 *   { initialPlayers, snapshots: [{round, players}], history: [{round, actions, log}] }
 *
 * 用法：
 *   BoBoZanReplay.open(saveJson)     // 从结束页打开
 *   BoBoZanReplay.openUpload()       // 让用户上传 JSON
 */
(function (root) {
  "use strict";

  function $(id) { return document.getElementById(id); }

  let data = null;
  let frames = [];
  let index = 0;
  let timer = null;
  let playing = false;

  function buildFrames(source) {
    const out = [];
    if (Array.isArray(source.initialPlayers) && source.initialPlayers.length) {
      out.push({ round: 0, players: source.initialPlayers, entry: null });
    }
    (source.snapshots || []).forEach(function (snap, i) {
      out.push({
        round: snap.round,
        players: snap.players || [],
        entry: (source.history || [])[i] || null
      });
    });
    return out;
  }

  function speed() {
    const sel = $("replaySpeed");
    return sel ? Number(sel.value) || 1400 : 1400;
  }

  function stopTimer() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    playing = false;
    const btn = $("replayPlayBtn");
    if (btn) btn.textContent = "▶";
  }

  function startTimer() {
    stopTimer();
    playing = true;
    const btn = $("replayPlayBtn");
    if (btn) btn.textContent = "⏸";
    timer = setInterval(function () {
      if (index >= frames.length - 1) {
        stopTimer();
        return;
      }
      index++;
      renderFrame();
    }, speed());
  }

  function togglePlay() {
    if (playing) stopTimer();
    else startTimer();
  }

  function renderFrame() {
    if (!frames.length) return;
    index = Math.max(0, Math.min(index, frames.length - 1));
    const frame = frames[index];

    const board = $("replayBoard");
    if (board) {
      if (root.BoBoZanBoard && frame.players.length) {
        root.BoBoZanBoard.render(board, frame.players, {
          round: frame.round || 0,
          ruleset: data.ruleset,
          centerTitle: frame.round ? "第 " + frame.round + " 回合" : "开局",
          centerMode: "复盘",
          centerHint: "用下方按钮或进度条查看每一回合",
          adminMode: false
        });
      } else {
        board.innerHTML = '<div class="replay-empty">这个存档没有可显示的玩家快照。</div>';
      }
    }

    const meta = $("replayMeta");
    if (meta) {
      if (frame.entry) {
        const acts = (frame.entry.actions || []).map(function (a) {
          const target = a.targets && a.targets.length ? " → " + a.targets.join("、")
            : (a.target ? " → " + a.target : "");
          return (a.name || a.type) + target;
        }).join(" ｜ ");
        meta.textContent = "第 " + frame.round + " 回合：" + acts;
      } else {
        meta.textContent = "开局状态";
      }
    }

    const log = $("replayLog");
    if (log) {
      if (frame.entry && frame.entry.log && frame.entry.log.length) {
        log.innerHTML = frame.entry.log.map(function (line) {
          return '<div class="log-line kind-' + (line.kind || "info") + '">' +
            escapeHtml(line.text) + "</div>";
        }).join("");
      } else {
        log.innerHTML = '<div class="empty-log">开局状态，还没有结算记录。</div>';
      }
    }

    const slider = $("replaySlider");
    if (slider) {
      slider.max = String(Math.max(0, frames.length - 1));
      slider.value = String(index);
    }
    const progress = $("replayProgress");
    if (progress) progress.textContent = (index + 1) + " / " + frames.length;

    const title = $("replayTitle");
    if (title) {
      title.textContent = data && data.room
        ? "对局复盘 · 房间 " + data.room
        : "对局复盘";
    }
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function open(source) {
    if (!source || !Array.isArray(source.snapshots) || !source.snapshots.length) {
      alert("这个存档缺少回合快照，无法精确复盘。请使用 ver26.11.09 之后保存的 JSON。");
      return false;
    }
    data = source;
    frames = buildFrames(source);
    index = 0;
    const overlay = $("replayOverlay");
    if (overlay) overlay.hidden = false;
    renderFrame();
    return true;
  }

  function openUpload() {
    const overlay = $("replayOverlay");
    if (overlay) overlay.hidden = false;
    const board = $("replayBoard");
    if (board) board.innerHTML = '<div class="replay-empty">点击下方「上传 JSON」选择一份新存档。</div>';
    const meta = $("replayMeta");
    if (meta) meta.textContent = "等待上传存档…";
    const log = $("replayLog");
    if (log) log.innerHTML = "";
    const slider = $("replaySlider");
    if (slider) { slider.max = "0"; slider.value = "0"; }
    const progress = $("replayProgress");
    if (progress) progress.textContent = "0 / 0";
    const file = $("replayFile");
    if (file) file.click();
  }

  function close() {
    stopTimer();
    const overlay = $("replayOverlay");
    if (overlay) overlay.hidden = true;
  }

  function bind() {
    const closeBtn = $("replayCloseBtn");
    if (closeBtn) closeBtn.addEventListener("click", close);

    const prev = $("replayPrevBtn");
    if (prev) prev.addEventListener("click", function () {
      stopTimer();
      if (index > 0) { index--; renderFrame(); }
    });

    const next = $("replayNextBtn");
    if (next) next.addEventListener("click", function () {
      stopTimer();
      if (index < frames.length - 1) { index++; renderFrame(); }
    });

    const play = $("replayPlayBtn");
    if (play) play.addEventListener("click", togglePlay);

    const slider = $("replaySlider");
    if (slider) slider.addEventListener("input", function () {
      stopTimer();
      index = Number(slider.value) || 0;
      renderFrame();
    });

    const speedSel = $("replaySpeed");
    if (speedSel) speedSel.addEventListener("change", function () {
      if (playing) startTimer();
    });

    const file = $("replayFile");
    if (file) file.addEventListener("change", function () {
      const f = file.files && file.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const parsed = JSON.parse(String(reader.result || ""));
          if (!open(parsed)) return;
          const msg = $("replayMsg");
          if (msg) { msg.textContent = "已载入：" + f.name; msg.className = "online-msg ok"; }
        } catch (error) {
          const msg = $("replayMsg");
          if (msg) { msg.textContent = "JSON 解析失败：" + error.message; msg.className = "online-msg"; }
        } finally {
          file.value = "";
        }
      };
      reader.readAsText(f, "utf-8");
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bind);
  } else {
    bind();
  }

  root.BoBoZanReplay = {
    open: open,
    openUpload: openUpload,
    close: close
  };
})(typeof window !== "undefined" ? window : this);
