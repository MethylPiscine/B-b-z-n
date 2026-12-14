(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const slogans = window.BoBoZanSlogans;
  const drafts = Object.fromEntries(Object.keys(slogans.files).map(kind => [
    kind, { entries: [], selected: -1, ready: false, dirty: false, deleted: null, error: "" }
  ]));
  const previousRanges = new WeakMap();
  let kind = new URL(location.href).searchParams.get("pool") === "home" ? "home" : "reveal";
  const draft = () => drafts[kind];
  const selected = () => draft().entries[draft().selected];
  const status = message => { $("editorStatus").textContent = message; };

  function summary(entry) {
    const parts = [entry.weight === 0 ? "已停用" : "权重 " + (Number.isFinite(entry.weight) ? entry.weight : "待填")];
    if (kind === "reveal") {
      const limits = Object.entries(slogans.conditions).flatMap(([key, label]) => {
        const range = entry[key];
        if (!range) return [];
        return [label + " " + (Number.isFinite(range.min) ? range.min : "?") + "–" +
          (Number.isFinite(range.max) ? range.max : "?")];
      });
      parts.push(...(limits.length ? limits : ["条件不限"]));
    }
    return parts.join(" · ");
  }

  function renderList() {
    const state = draft();
    const list = $("sloganList");
    const scroll = window.scrollY;
    list.replaceChildren();
    state.entries.forEach((entry, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ghost-btn editor-pick slogan-entry";
      button.setAttribute("aria-pressed", String(index === state.selected));
      const title = document.createElement("strong");
      const detail = document.createElement("small");
      slogans.renderSentence(title, entry.sentence.trim() || "未填写文案", kind === "home");
      detail.textContent = summary(entry);
      button.append(title, detail);
      button.onclick = () => {
        state.selected = index;
        render();
        $("sloganText").focus({ preventScroll: true });
      };
      window.bindEditorRow(button, entry, (from, after) => {
        const active = selected();
        state.entries.splice(state.entries.indexOf(from), 1);
        state.entries.splice(state.entries.indexOf(entry) + Number(after), 0, from);
        state.selected = state.entries.indexOf(active);
        edited();
        render();
      });
      list.append(button);
    });
    if (window.scrollY !== scroll) window.scrollTo(0, scroll);
    if (!state.entries.length) list.textContent = state.ready ? "还没有文案。" : "";
  }

  function renderPreview() {
    slogans.renderSentence($("sloganPreview"), selected().sentence || "文案预览", kind === "home");
  }

  function edited() {
    draft().dirty = true;
    status("有未保存的修改。");
    renderList();
  }

  function renderRange(entry, key, name) {
    const field = document.createElement("fieldset");
    field.innerHTML = '<legend></legend><button type="button" class="ghost-btn range-toggle">不限</button>' +
      '<div class="range-values"><label>下限<input type="number" min="0" step="1"></label>' +
      '<label>上限<input type="number" min="0" step="1"></label></div>';
    field.querySelector("legend").textContent = name;
    const toggle = field.querySelector("button");
    toggle.setAttribute("aria-label", name + "不限");
    const values = field.querySelector(".range-values");
    const [min, max] = values.querySelectorAll("input");
    function update() {
      const range = entry[key];
      toggle.setAttribute("aria-pressed", String(!range));
      values.hidden = !range;
      min.value = Number.isFinite(range?.min) ? range.min : "";
      max.value = Number.isFinite(range?.max) ? range.max : "";
    }
    toggle.onclick = () => {
      if (!previousRanges.has(entry)) previousRanges.set(entry, {});
      const cache = previousRanges.get(entry);
      if (entry[key]) {
        cache[key] = entry[key];
        entry[key] = null;
      } else {
        const start = key === "round" ? 1 : 0;
        entry[key] = cache[key] || { min: start, max: start };
      }
      update();
      edited();
    };
    min.oninput = () => { entry[key].min = min.valueAsNumber; edited(); };
    max.oninput = () => { entry[key].max = max.valueAsNumber; edited(); };
    update();
    return field;
  }

  function render() {
    const state = draft();
    const entry = selected();
    document.querySelectorAll("[data-pool]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.pool === kind));
    });
    $("saveBtn").disabled = $("newBtn").disabled = !state.ready;
    $("undoBtn").disabled = !state.deleted;
    $("sloganDetail").hidden = !entry;
    renderList();
    if (!entry) return;
    $("sloganHeading").textContent = "第 " + (state.selected + 1) + " 条";
    $("sloganText").value = entry.sentence;
    $("sloganWeight").value = Number.isFinite(entry.weight) ? entry.weight : "";
    $("homeHint").hidden = kind !== "home";
    $("ranges").hidden = kind !== "reveal";
    $("ranges").replaceChildren(...(kind === "reveal"
      ? Object.entries(slogans.conditions).map(([key, name]) => renderRange(entry, key, name)) : []));
    renderPreview();
  }

  function showPool() {
    render();
    const state = draft();
    status(state.dirty ? "有未保存的修改。" : state.error ||
      (state.ready ? "正在编辑 js/data/" + slogans.files[kind] + "。" : "正在读取文案…"));
  }

  function insert(entry, index) {
    const state = draft();
    state.entries.splice(index, 0, entry);
    state.selected = index;
    edited();
    render();
    $("sloganText").focus();
  }

  $("newBtn").onclick = () => {
    const entry = { sentence: "", weight: 1 };
    if (kind === "reveal") for (const key of Object.keys(slogans.conditions)) entry[key] = null;
    insert(entry, draft().entries.length);
  };
  $("copyBtn").onclick = () => insert(structuredClone(selected()), draft().selected + 1);
  $("deleteBtn").onclick = () => {
    const state = draft();
    const index = state.selected;
    state.deleted = { entry: state.entries.splice(index, 1)[0], index };
    state.selected = Math.min(index, state.entries.length - 1);
    edited();
    render();
    status("已移除文案。保存前可撤销删除。");
  };
  $("undoBtn").onclick = () => {
    const { entry, index } = draft().deleted;
    draft().deleted = null;
    insert(entry, index);
  };
  $("sloganText").oninput = function () {
    selected().sentence = this.value;
    renderPreview();
    edited();
  };
  $("sloganWeight").oninput = function () {
    selected().weight = this.valueAsNumber;
    edited();
  };
  document.querySelectorAll("[data-pool]").forEach(button => {
    button.onclick = () => { kind = button.dataset.pool; showPool(); };
  });

  $("importBtn").onclick = () => $("importFile").click();
  $("importFile").onchange = async function () {
    const file = this.files[0];
    this.value = "";
    if (!file) return;
    const current = kind;
    try {
      const data = JSON.parse(await file.text());
      const namedPool = Object.keys(slogans.files).find(key => slogans.files[key] === file.name);
      const hasConditions = Array.isArray(data) && data.some(entry => entry &&
        Object.keys(slogans.conditions).some(key => Object.hasOwn(entry, key)));
      if (namedPool === "home" && hasConditions) throw new Error("首页文案没有触发条件，请改为揭晓文案文件后导入。");
      const target = namedPool || (hasConditions ? "reveal" : current);
      const entries = slogans.normalizePool(data, target);
      const state = drafts[target];
      if (state.dirty && !window.confirm("导入会覆盖这一组尚未保存的修改。继续导入？")) return;
      Object.assign(state, { entries, selected: entries.length ? 0 : -1, ready: true, dirty: true, deleted: null, error: "" });
      kind = target;
      render();
      status("已导入 " + entries.length + " 条。保存后游戏才会读取。");
    } catch (error) { status(error.message); }
  };

  $("saveBtn").onclick = async function () {
    const target = kind;
    const state = drafts[target];
    try {
      const filename = slogans.files[target];
      const json = JSON.stringify(slogans.normalizePool(state.entries, target), null, 2) + "\n";
      let message = "已保存 " + filename + "。刷新游戏后生效。";
      if (typeof window.showSaveFilePicker === "function") {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: "文案 JSON", accept: { "application/json": [".json"] } }]
        });
        const file = await handle.createWritable();
        await file.write(json);
        await file.close();
      } else {
        const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        message = "已下载 " + filename + "。请放入游戏的 js/data 文件夹后刷新。";
      }
      state.dirty = JSON.stringify(state.entries) !== JSON.stringify(JSON.parse(json));
      if (kind === target) status(state.dirty ? "文件已导出，仍有未保存的修改。" : message);
    } catch (error) {
      if (error.name !== "AbortError" && kind === target) status(error.message);
    }
  };

  window.addEventListener("beforeunload", event => {
    if (!Object.values(drafts).some(state => state.dirty)) return;
    event.preventDefault();
    event.returnValue = "";
  });

  showPool();
  for (const [target, state] of Object.entries(drafts)) {
    slogans.load(target).then(data => {
      if (state.ready) return;
      state.entries = slogans.normalizePool(data, target);
      state.selected = state.entries.length ? 0 : -1;
    }).catch(error => {
      if (!state.ready) state.error = "未能读取 " + slogans.files[target] + "，可以手动导入。（" + error.message + "）";
    }).finally(() => {
      state.ready = true;
      if (kind === target) showPool();
    });
  }
})();
