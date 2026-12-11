/*
 * 波波攒 · 页面偏好设置
 *
 * 偏好保存在 localStorage 的 bobozan_ui 中，由首页和联机页共用。
 * 从顶栏打开设置。
 */
(function (root) {
  "use strict";

  const Board = root.BoBoZanBoard;
  if (!Board) return;

  const THEME_COLORS = {
    tsinghua: "#670975",
    peiyang: "#014f8d",
    paper: "#f6f1e7",
    beige: "#f3e5bf"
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
      options: [
        { value: "tsinghua", label: "紫色", swatch: "#670975" },
        { value: "peiyang", label: "蓝色", swatch: "#014f8d" },
        { value: "paper", label: "经典纸色", swatch: "#f6f1e7" },
        { value: "beige", label: "米黄色", swatch: "#f3e5bf" }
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

    const custom = settings.theme === "custom";
    const themeColor = custom ? settings.customColor : THEME_COLORS[settings.theme] || THEME_COLORS.tsinghua;
    html.style.setProperty("--custom-color", settings.customColor);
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
              (field.key === "theme" ? '<label class="settings-custom-color"><input id="themeColorPicker" type="color"> 自定义颜色</label>' : "") +
            "</section>";
          }).join("") +
        "</div>" +
        '<div class="settings-shortcut-note">' +
          '<b>快捷键</b>　带字母标记的技能使用 Shift+字母。 <a href="tools/skill-editor.html" target="_blank" rel="noopener">编辑技能资料</a>' +
        "</div>" +
        '<div class="overlay-foot settings-actions">' +
          '<button class="ghost-btn" id="settingsResetBtn" type="button">恢复默认</button>' +
          '<button class="primary-btn" id="settingsSaveBtn" type="submit">保存设置</button>' +
        "</div>" +
      "</form>";
    const cfrSettings = document.getElementById("cfrSettings");
    if (cfrSettings) {
      overlay.querySelector(".settings-groups").appendChild(cfrSettings);
      cfrSettings.hidden = false;
    }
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
    const color = overlay.querySelector("#themeColorPicker");
    color.value = draft.customColor;
    color.parentElement.classList.toggle("is-active", draft.theme === "custom");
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
    const ruleset = document.getElementById("ruleset");
    if (ruleset && ruleset.disabled) draft.ruleset = ruleset.value;
    const next = Board.saveSettings(draft);
    draft = Object.assign({}, next);
    apply(next);
    announce(next);
    close();
  }

  function resetDraft() {
    draft = Object.assign({}, Board.DEFAULTS);
    syncChoices();
    apply(Object.assign({}, Board.getSettings(), draft));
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
    overlay.querySelector("#themeColorPicker").addEventListener("input", function () {
      draft.theme = "custom";
      draft.customColor = this.value;
      syncChoices();
      apply(draft);
    });
    overlay.querySelector("#settingsResetBtn").addEventListener("click", resetDraft);
    overlay.querySelector("#settingsForm").addEventListener("submit", function (event) {
      event.preventDefault();
      saveDraft();
    });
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
    const ruleset = document.getElementById("ruleset");
    if (ruleset) {
      ruleset.value = Board.getSettings().ruleset;
      ruleset.addEventListener("change", function () {
        Board.saveSettings({ ruleset: ruleset.value });
      });
      document.addEventListener("bobozan:settingschange", function (event) {
        if (ruleset.value === event.detail.ruleset) return;
        ruleset.value = event.detail.ruleset;
        ruleset.dispatchEvent(new Event("change"));
      });
    }
    bind();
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
