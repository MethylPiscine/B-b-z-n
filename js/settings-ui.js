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

  const modifiers = [
    { value: "none", label: "无" }, { value: "shift", label: "Shift" },
    { value: "ctrl", label: "Ctrl" }, { value: "custom", label: "自定义按键" }
  ];
  const FIELDS = [
    {
      key: "deviceMode",
      title: "显示版本",
      hint: "自动模式会按屏幕宽度切换。",
      options: [
        { value: "auto", label: "自动" },
        { value: "mobile", label: "移动版" },
        { value: "desktop", label: "电脑版" }
      ]
    },
    {
      key: "continueMode", title: "继续下一回合",
      hint: "自动继续会在结算播完后进入选招，仍需确认出招。",
      options: [{ value: "confirm", label: "手动确认" }, { value: "auto", label: "自动继续" }]
    },
    {
      key: "mobileLayout", title: "技能选择区", mobile: true,
      hint: "新键盘可长按查看技能，点圆桌头像选人。",
      options: [
        { value: "now", label: "now · 技能列表" },
        { value: "fixed", label: "方案一 · 固定键盘" },
        { value: "tabs", label: "方案三 · 分类键盘" }
      ]
    },
    {
      key: "skillLayout", title: "技能选择区", desktop: true,
      hint: "单击或按键选技能，方向键移动，数字键选人，Esc 取消。",
      options: [{ value: "cards", label: "技能列表" }, { value: "keyboard", label: "可视化键盘" }]
    },
    {
      key: "theme",
      title: "全局背景",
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
      key: "skillModifier", title: "按技能键时同时按住", desktop: true, options: modifiers
    },
    {
      key: "confirmModifier", title: "按 Enter 确认时同时按住", desktop: true, options: modifiers
    },
    {
      key: "seatPalette",
      title: "实体配色",
      hint: "可以按照地铁配色区分不同的实体。",
      options: [
        { value: "beijing", label: "北京" },
        { value: "tianjin", label: "天津" }
      ]
    },
    {
      key: "zanMode",
      title: "攒的显示",
      options: [
        { value: "count", label: "数字" },
        { value: "pips", label: "点" }
      ]
    },
    {
      key: "hpMode",
      title: "生命值的显示",
      options: [
        { value: "hex", label: "六边形" },
        { value: "count", label: "数字" },
        { value: "pips", label: "点" }
      ]
    }
  ];

  const fieldsByKey = new Map(FIELDS.map(field => [field.key,field]));
  // 文件协议通常无法 fetch 本地 JSON。离线时取各组选项的第一项及非选项字段的安全初值。
  Object.assign(Board.DEFAULTS, Object.fromEntries(FIELDS.map(f => [f.key,f.options[0].value])), {
    customColor: "#446e6a", skillModifierKey: "Space", confirmModifierKey: "Space",
    cfrTemperature: 1, cfrStandard: null, cfrMelee: null
  });

  const sections = [
    ["页面版本", ["deviceMode"]],
    ["技能选择", ["continueMode", "skillLayout", "mobileLayout", "skillModifier", "confirmModifier"]],
    ["游戏规则", ["ruleset"]],
    ["美术设置", ["theme", "seatPalette", "zanMode", "hpMode"]]
  ];
  let overlay = null;
  let draft = null;
  let initialized = false;
  let recording = null;

  function desktopControls(settings = Board.getSettings()) {
    return !isMobileViewport() && resolvedDevice(settings) === "desktop";
  }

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

  function fieldHtml(key) {
    const field = fieldsByKey.get(key);
    return '<section class="settings-group" ' + (field.desktop ? "data-desktop " : field.mobile ? "data-mobile " : "") + 'data-field="' + field.key + '">' +
      "<h3>" + field.title + "</h3>" +
      (field.hint ? "<p>" + field.hint + "</p>" : "") +
      '<div class="settings-choices">' +
        field.options.map(function (option) {
          return optionHtml(field, option, Board.DEFAULTS[field.key]);
        }).join("") +
      "</div>" +
      (field.options === modifiers ? '<button type="button" class="ghost-btn modifier-record" data-record="' + field.key + '"></button><small role="status"></small>' : "") +
      (field.key === "theme" ? '<label class="settings-custom-color"><input id="themeColorPicker" type="color"> 自定义颜色</label>' : "") +
    "</section>";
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
            '<h2 class="overlay-title">游戏设置</h2>' +
          "</div>" +
          '<button class="icon-btn" id="settingsCloseBtn" type="button" aria-label="关闭设置">×</button>' +
        "</div>" +
        '<p class="settings-lead">导出含当前修改及策略表引用，不含策略表内容。</p>' +
        '<div class="settings-groups">' +
          sections.map(([title, keys], index) =>
            '<section class="settings-section"><h2>' + title + '</h2><div class="settings-grid">' +
            keys.map(fieldHtml).join("") +
            '</div>' + (index === 1 ? '<div class="settings-shortcut-note" data-desktop>' +
          '快捷键组合仅用于对局选招和确认。浏览器保留的组合键可能无法使用。 <a href="tools/editors/hotkey-editor.html" target="_blank" rel="noopener">编辑快捷键</a>' +
        "</div>" : "") + '</section>'
          ).join("") +
        "</div>" +
        '<div role="status" id="settingsStatus"></div>' +
        '<input type="file" id="settingsImportFile" hidden accept=".json,application/json">' +
        '<div class="overlay-foot settings-actions">' +
          '<button class="ghost-btn" id="settingsImportBtn" type="button">导入设置<kbd>Ctrl+O</kbd></button>' +
          '<button class="ghost-btn" id="settingsExportBtn" type="button">导出设置<kbd>Ctrl+S</kbd></button>' +
          '<button class="ghost-btn" id="settingsResetBtn" type="button">恢复默认</button>' +
          '<button class="primary-btn" id="settingsSaveBtn" type="submit">保存设置<kbd>Enter</kbd></button>' +
        "</div>" +
      "</form>";
    const cfrSettings = document.getElementById("cfrSettings");
    const rules = overlay.querySelector('[data-field="ruleset"]').parentElement;
    if (cfrSettings) {
      rules.appendChild(cfrSettings);
      cfrSettings.querySelector("#cfrTemperature").addEventListener("input", event => {
        draft.cfrTemperature = event.target.valueAsNumber;
      });
      cfrSettings.hidden = false;
    } else {
      rules.insertAdjacentHTML("beforeend", '<section class="settings-group"><h3>策略表选择</h3><p>联机对局由服务器加载策略表。可在首页设置中选择本地双人 AI 策略表。</p></section>');
    }
    document.body.appendChild(overlay);
  }

  function syncChoices() {
    if (!overlay || !draft) return;
    overlay.querySelector("[data-mobile]").hidden = desktopControls(draft);
    previewStrategy(draft);
    overlay.querySelectorAll("[data-desktop]").forEach(node => { node.hidden = !desktopControls(draft); });
    overlay.querySelectorAll("[data-record]").forEach(node => {
      const field = node.dataset.record;
      node.hidden = draft[field] !== "custom";
      node.textContent = recording === field ? "请按下一个键…" : draft[field + "Key"] + " · 重新录入";
      node.nextElementSibling.textContent = recording === field ? "例如空格、Alt 或分号。Esc 取消录入。" : "";
    });
    overlay.querySelectorAll(".settings-choice[data-setting]").forEach(function (button) {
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
    status("");
    overlay.querySelector(".settings-groups").scrollTop = 0;
    document.body.classList.add("settings-open");
    const selected = overlay.querySelector(".settings-choice.is-active");
    if (selected) selected.focus({ preventScroll: true });
  }

  function close() {
    if (!overlay) return;
    recording = null;
    overlay.hidden = true;
    document.body.classList.remove("settings-open");
    previewStrategy(Board.getSettings());
    apply(Board.getSettings());
  }

  function announce(next) {
    document.dispatchEvent(new CustomEvent("bobozan:settingschange", { detail: next }));
  }

  function saveDraft() {
    const ruleset = document.getElementById("ruleset");
    if (ruleset && ruleset.disabled) {
      return status("请等策略表加载完毕后再保存。");
    }
    const next = Board.saveSettings(draft);
    draft = Object.assign({}, next);
    apply(next);
    announce(next);
    close();
  }

  function resetDraft() {
    recording = null;
    status("已恢复默认预览，保存后生效。");
    draft = Object.assign({}, Board.DEFAULTS);
    syncChoices();
    apply(Object.assign({}, Board.getSettings(), draft));
  }

  function previewStrategy(settings) {
    document.dispatchEvent(new CustomEvent("bobozan:strategypreview", { detail: settings }));
  }

  function status(message) {
    overlay.querySelector("#settingsStatus").textContent = message;
  }

  function validSetting(key, value) {
    if (fieldsByKey.get(key)?.options.some(item => item.value === value)) return true;
    if (key === "theme") return value === "custom";
    if (key === "customColor") return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
    if (key === "cfrStandard" || key === "cfrMelee") return Board.validStrategyRef(value);
    if (key === "cfrTemperature") return Board.validTemperature(value);
    if (key === "skillModifierKey" || key === "confirmModifierKey") return Board.validModifier(value);
    return false;
  }

  function parseSettings(text) {
    const data = JSON.parse(text.replace(/^\uFEFF/, ""));
    const values = data?.version === 1 ? data.settings : data;
    if (!values || typeof values !== "object" || Array.isArray(values) || !Object.keys(values).length) {
      throw new Error("找不到设置项");
    }
    for (const [key, value] of Object.entries(values)) {
      if (!validSetting(key,value)) throw new Error("无效设置项 " + (fieldsByKey.get(key)?.title || key.slice(0,30)));
    }
    return values;
  }

  async function loadDefaults() {
    if (root.location.protocol === "file:" || !root.fetch) return;
    const url = new URL("data/settings.json", document.currentScript?.src || new URL("js/settings-ui.js",document.baseURI));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await root.fetch(url.href, {cache:"no-store",signal:controller.signal});
      if (!response.ok) throw new Error("HTTP " + response.status);
      const values = parseSettings(await response.text());
      Object.assign(Board.DEFAULTS,values);
    } catch (error) {
      console.warn("无法读取 js/data/settings.json，使用内置设置。",error.message);
    } finally {
      clearTimeout(timer);
    }
  }

  async function importSettings(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 65536) return status("文件过大，请选择设置 JSON，策略表请在游戏规则中加载。");
    const previous = draft;
    try {
      const text = await file.text();
      if (overlay.hidden || draft !== previous) return;
      draft = { ...draft, ...parseSettings(text) };
      recording = null;
      syncChoices();
      apply(draft);
      status("已导入预览，保存后生效。关闭可放弃修改。");
    } catch (error) {
      status("导入失败，" + (error instanceof SyntaxError ? "请检查 JSON 格式。" : error.message));
    }
  }

  function exportSettings() {
    const data = JSON.stringify({version: 1, settings: draft}, null, 2);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([data], {type:"application/json"}));
    link.download = "波波攒设置.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    status("已请求导出当前设置，包含未保存的修改。");
  }

  function bind() {
    if (!overlay) buildOverlay();
    overlay.addEventListener("click", function (event) {
      if (event.target === overlay) close();
    });
    overlay.addEventListener("click", function (event) {
      const record = event.target.closest("[data-record]");
      if (record) {
        recording = record.dataset.record;
        syncChoices();
        return;
      }
      const choice = event.target.closest(".settings-choice[data-setting]");
      if (!choice) return;
      recording = choice.dataset.value === "custom" ? choice.dataset.setting : null;
      draft[choice.getAttribute("data-setting")] = choice.getAttribute("data-value");
      syncChoices();
      apply(Object.assign({}, Board.getSettings(), draft));
    });
    document.addEventListener("bobozan:strategyref", ({detail}) => {
      if (draft) Object.assign(draft, detail);
    });
    const input = overlay.querySelector("#settingsImportFile");
    input.addEventListener("change", importSettings);
    overlay.querySelector("#settingsImportBtn").addEventListener("click", () => input.click());
    overlay.querySelector("#settingsExportBtn").addEventListener("click", exportSettings);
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
      if (overlay.hidden || event.isComposing) return;
      const key = event.key.toLowerCase();
      if (!event.altKey && !event.metaKey && !event.shiftKey &&
          (event.ctrlKey ? key === "o" || key === "s" : key === "enter")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat) return;
        if (key === "o") input.click();
        else if (key === "s") exportSettings();
        else saveDraft();
        return;
      }
      if (!recording || event.key === "Control") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (event.key !== "Escape") {
        if (!Board.validModifier(event.code)) {
          overlay.querySelector("[data-record=" + recording + "]").nextElementSibling.textContent =
            "请避开技能键、座位键和操作键，试试空格、Alt 或分号。Shift 和 Ctrl 可直接点选。";
          return;
        }
        draft[recording + "Key"] = event.code;
      }
      recording = null;
      syncChoices();
    }, true);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && overlay && !overlay.hidden) {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
      }
    }, true);
    root.addEventListener("resize", function () {
      const settings = Board.getSettings();
      const previous = document.documentElement.dataset.device;
      if (!overlay.hidden) {
        if (!desktopControls(draft)) recording = null;
        syncChoices();
      }
      apply(overlay.hidden ? settings : draft);
      if (previous !== document.documentElement.dataset.device || settings.deviceMode === "desktop") {
        document.dispatchEvent(new Event("bobozan:hotkeyschange"));
      }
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

  // 设置初始化完成后再启用单机、联机和策略恢复，避免按临时规则开局。
  const domReady = document.readyState === "loading"
    ? new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve, {once:true}))
    : Promise.resolve();
  root.BoBoZanSettings = {
    ready: Promise.all([domReady, loadDefaults()]).then(init),
    validSetting,
    desktopControls,
    open: open,
    close: close,
    apply: apply,
    resolvedDevice: resolvedDevice
  };

})(typeof window !== "undefined" ? window : this);
