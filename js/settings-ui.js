/*
 * 波波攒 · 页面偏好设置
 *
 * 偏好保存在 localStorage 的 bobozan_ui 中，由首页和联机页共用。
 * 页面进入时弹出设置面板，之后可从顶栏“设置”重新打开。
 */
(function (root) {
  "use strict";

  const Board = root.BoBoZanBoard;
  if (!Board) return;

  function trainedTable() {
    return root.BoBoZanAI && root.BoBoZanAI.strategies && root.BoBoZanAI.strategies.table;
  }

  const THEME_COLORS = {
    tsinghua: "#670975",
    peiyang: "#014f8d"
  };

  const FIELDS = [
    {
      key: "deviceMode",
      title: "页面版本",
      hint: "自动模式会按屏幕宽度切换。",
      options: [
        { value: "auto", label: "自动" },
        { value: "mobile", label: "移动版" },
        { value: "desktop", label: "电脑版" }
      ]
    },
    {
      key: "theme",
      title: "背景",
      hint: "这是2套低饱和度的背景色。",
      options: [
        { value: "tsinghua", label: "紫色", swatch: "#670975" },
        { value: "peiyang", label: "蓝色", swatch: "#014f8d" }
      ]
    },
    {
      key: "ruleset",
      title: "对局规则",
      hint: "仅影响下一局及之后新建的对局。",
      options: [
        { value: "standard", label: "标准模式" },
        { value: "melee", label: "肉搏模式" }
      ]
    },
    {
      key: "layout",
      title: "布局",
      hint: "排成一圈还是一列？",
      options: [
        { value: "circle", label: "圆形" },
        { value: "classic", label: "经典" }
      ]
    },
    {
      key: "seatPalette",
      title: "实体的配色",
      hint: "可以按照地铁配色区分不同的实体。",
      options: [
        { value: "beijing", label: "北京" },
        { value: "tianjin", label: "天津" }
      ]
    },
    {
      key: "zanMode",
      title: "攒的显示方法",
      options: [
        { value: "count", label: "数字" },
        { value: "pips", label: "点" }
      ]
    },
    {
      key: "hpMode",
      title: "生命值的显示方法",
      options: [
        { value: "hex", label: "六边形" },
        { value: "count", label: "数字" },
        { value: "pips", label: "点" }
      ]
    }
  ];

  let overlay = null;
  let draft = null;
  let initialized = false;

  function isMobileViewport() {
    const width = Number(root.innerWidth) || 1024;
    return width <= 760;
  }

  function resolvedDevice(settings) {
    if (settings.deviceMode === "mobile" || settings.deviceMode === "desktop") {
      return settings.deviceMode;
    }
    return isMobileViewport() ? "mobile" : "desktop";
  }

  function apply(settings) {
    const html = document.documentElement;
    html.dataset.theme = settings.theme;
    html.dataset.device = resolvedDevice(settings);
    html.dataset.devicePreference = settings.deviceMode;
    html.dataset.skillDisplay = "compact";
    const table = trainedTable();
    if (table && table.setTemperature) table.setTemperature(settings.cfrTemperature);

    const themeColor = THEME_COLORS[settings.theme] || THEME_COLORS.tsinghua;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", themeColor);
  }

  function optionHtml(field, option, current) {
    const swatch = option.swatch
      ? '<i class="settings-swatch" style="--swatch:' + option.swatch + '"></i>'
      : "";
    return '<button class="settings-choice' + (current === option.value ? " is-active" : "") +
      '" type="button" data-setting="' + field.key + '" data-value="' + option.value + '">' +
      swatch + "<span>" + option.label + "</span></button>";
  }

  function buildOverlay() {
    overlay = document.createElement("div");
    overlay.className = "overlay settings-overlay";
    overlay.id = "settingsOverlay";
    overlay.hidden = true;
    overlay.innerHTML =
      '<form class="overlay-card settings-dialog" id="settingsForm">' +
        '<div class="overlay-head">' +
          "<div>" +
            '<div class="overlay-kicker">PAGE SETTINGS</div>' +
            '<h2 class="overlay-title">开局前设置</h2>' +
          "</div>" +
          '<button class="icon-btn" id="settingsCloseBtn" type="button" aria-label="关闭设置">×</button>' +
        "</div>" +
        '<p class="settings-lead">设置会自动保存在当前浏览器。电脑版选项显示 <b>⇧ + 字母</b>，手机版只显示技能名称。</p>' +
        '<div class="settings-groups">' +
          FIELDS.map(function (field) {
            return '<section class="settings-group" data-field="' + field.key + '">' +
              "<h3>" + field.title + "</h3>" +
              (field.hint ? "<p>" + field.hint + "</p>" : "") +
              '<div class="settings-choices">' +
                field.options.map(function (option) {
                  return optionHtml(field, option, Board.getSettings()[field.key]);
                }).join("") +
              "</div>" +
            "</section>";
          }).join("") +
          '<section class="settings-group settings-ai-group" data-field="cfr">' +
            "<h3>双人 AI 策略</h3>" +
            "<p>CFR JSON 只在当前浏览器会话内生效，低温更贴近训练表，高温会增加低概率招式。</p>" +
            '<div class="settings-ai-controls">' +
              '<label class="settings-file">本地 CFR JSON' +
                '<input id="settingsCfrFile" type="file" accept=".json,application/json">' +
              "</label>" +
              '<label class="settings-range">出招温度' +
                '<input id="settingsCfrTemperature" type="range" min="1" max="3" step="0.1">' +
                '<output id="settingsCfrTemperatureValue" for="settingsCfrTemperature">1.0</output>' +
              "</label>" +
            "</div>" +
            '<p id="settingsCfrStatus" class="settings-ai-status" role="status">' +
              "未选择本地策略表，将使用自动加载或默认 AI。" +
            "</p>" +
          "</section>" +
        "</div>" +
        '<div class="settings-shortcut-note">' +
          "<b>快捷键</b>：所有技能使用唯一的 Shift+字母组合，例如 ⇧Z 攒、⇧D 点、⇧Q 枪。" +
        "</div>" +
        '<div class="overlay-foot settings-actions">' +
          '<button class="ghost-btn" id="settingsResetBtn" type="button">恢复默认</button>' +
          '<button class="primary-btn" id="settingsSaveBtn" type="submit">保存设置</button>' +
        "</div>" +
      "</form>";
    document.body.appendChild(overlay);
  }

  function syncChoices() {
    if (!overlay || !draft) return;
    overlay.querySelectorAll(".settings-choice").forEach(function (button) {
      const key = button.getAttribute("data-setting");
      const active = draft[key] === button.getAttribute("data-value");
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    const temperature = overlay.querySelector("#settingsCfrTemperature");
    const output = overlay.querySelector("#settingsCfrTemperatureValue");
    if (temperature && draft) {
      temperature.value = String(draft.cfrTemperature == null ? 1 : draft.cfrTemperature);
      if (output) output.value = Number(temperature.value).toFixed(1);
    }
    const file = overlay.querySelector("#settingsCfrFile");
    if (file && !trainedTable()) {
      file.disabled = true;
      const status = overlay.querySelector("#settingsCfrStatus");
      if (status) status.textContent = "当前页面没有可用的双人 AI 策略模块。";
    }
  }

  function open() {
    if (!overlay) buildOverlay();
    draft = Object.assign({}, Board.getSettings());
    syncChoices();
    overlay.hidden = false;
    document.body.classList.add("settings-open");
    const selected = overlay.querySelector(".settings-choice.is-active");
    if (selected) selected.focus({ preventScroll: true });
  }

  function close() {
    if (!overlay) return;
    overlay.hidden = true;
    document.body.classList.remove("settings-open");
    apply(Board.getSettings());
  }

  function announce(next) {
    document.dispatchEvent(new CustomEvent("bobozan:settingschange", { detail: next }));
  }

  function saveDraft() {
    const next = Board.saveSettings(draft || {});
    draft = Object.assign({}, next);
    apply(next);
    announce(next);
    close();
  }

  function resetDraft() {
    draft = Object.assign({}, Board.DEFAULTS);
    syncChoices();
    apply(Object.assign({}, Board.getSettings(), draft));
    const file = overlay.querySelector("#settingsCfrFile");
    if (file) file.value = "";
    const status = overlay.querySelector("#settingsCfrStatus");
    if (status) status.textContent = "已恢复默认温度 1.0；策略表重新载入后生效。";
  }

  function setCfrStatus(message, ok) {
    const status = overlay && overlay.querySelector("#settingsCfrStatus");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("is-ok", !!ok);
    status.classList.toggle("is-error", ok === false);
  }

  function readFileText(file) {
    if (file && typeof file.text === "function") return file.text();
    return new Promise(function (resolve, reject) {
      const reader = new root.FileReader();
      reader.onload = function () { resolve(String(reader.result || "")); };
      reader.onerror = function () { reject(reader.error || new Error("读取文件失败")); };
      reader.readAsText(file);
    });
  }

  function bind() {
    if (!overlay) buildOverlay();
    overlay.addEventListener("click", function (event) {
      if (event.target === overlay) close();
    });
    overlay.addEventListener("click", function (event) {
      const choice = event.target.closest(".settings-choice");
      if (!choice) return;
      draft[choice.getAttribute("data-setting")] = choice.getAttribute("data-value");
      syncChoices();
      apply(Object.assign({}, Board.getSettings(), draft));
    });
    overlay.querySelector("#settingsCloseBtn").addEventListener("click", close);
    overlay.querySelector("#settingsResetBtn").addEventListener("click", resetDraft);
    overlay.querySelector("#settingsForm").addEventListener("submit", function (event) {
      event.preventDefault();
      saveDraft();
    });
    const temperature = overlay.querySelector("#settingsCfrTemperature");
    if (temperature) {
      temperature.addEventListener("input", function () {
        draft.cfrTemperature = Number(temperature.value);
        const output = overlay.querySelector("#settingsCfrTemperatureValue");
        if (output) output.value = Number(temperature.value).toFixed(1);
        const table = trainedTable();
        if (table && table.setTemperature) table.setTemperature(temperature.value);
      });
    }
    const file = overlay.querySelector("#settingsCfrFile");
    if (file) {
      file.addEventListener("change", function () {
        const selected = file.files && file.files[0];
        const table = trainedTable();
        if (!selected || !table) return;
        setCfrStatus("正在读取策略表…");
        readFileText(selected).then(function (text) {
          const entries = JSON.parse(text);
          if (!Array.isArray(entries)) throw new Error("JSON 顶层必须是数组");
          const count = table.loadEntries(entries);
          if (!count) throw new Error("没有找到有效策略条目");
          setCfrStatus("已载入 " + count + " 条本地策略；仅当前会话有效。", true);
        }).catch(function (error) {
          setCfrStatus("策略表载入失败：" + error.message, false);
        });
      });
    }

    document.querySelectorAll("[data-open-settings]").forEach(function (button) {
      button.addEventListener("click", open);
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && overlay && !overlay.hidden) {
        event.preventDefault();
        close();
      }
    });
    root.addEventListener("resize", function () {
      const settings = Board.getSettings();
      if (settings.deviceMode === "auto") apply(settings);
    });
  }

  function init() {
    if (initialized) return;
    initialized = true;
    apply(Board.getSettings());
    bind();
    open();
  }

  root.BoBoZanSettings = {
    open: open,
    close: close,
    apply: apply,
    resolvedDevice: resolvedDevice
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(typeof window !== "undefined" ? window : this);
