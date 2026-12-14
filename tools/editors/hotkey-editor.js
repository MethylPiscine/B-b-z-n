(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const Catalog = window.BoBoZanSkills;
  const Hotkeys = window.BoBoZanHotkeys;
  function paint(node, skill) {
    Hotkeys.paint(node, skill.group.key);
  }
  const dragType = "text/bobozan-skill";
  const past = [], future = [];
  let skills, bindings, selected, hover, view = "visual";
  const status = line => { $("status").textContent = line; };

  function records() {
    const result = new Map();
    Catalog.getGroups("hotkey").forEach(group => {
      group.types.forEach(type => {
        const id = Hotkeys.bindingId(type);
        if (!result.has(id)) result.set(id, { id, group, parts: [] });
        result.get(id).parts.push(Catalog.getSkill(type));
      });
    });
    return [...result.values()].map(record => ({
      ...record,
      name: record.parts.map(skill => skill.name).join(" / "),
      emoji: record.parts.map(skill => skill.emoji).join(""),
      description: record.parts.map(skill => skill.desc).join("\n\n")
    }));
  }

  function details(skill) {
    clearTimeout(hover);
    $("detailName").textContent = skill?.name || "技能详情";
    $("detailGroup").textContent = skill?.group.name || "";
    $("detailDesc").textContent = skill?.description || "悬浮或选中技能后查看。";
  }

  function describe(node, skill) {
    if (!skill) return;
    node.addEventListener("mouseenter", () => {
      clearTimeout(hover);
      hover = setTimeout(() => details(skill), 800);
    });
    node.addEventListener("mouseleave", () => clearTimeout(hover));
    node.addEventListener("focus", () => details(skill));
  }

  function occupants(key) { return skills.filter(skill => bindings[skill.id] === key); }

  function updateHistory() {
    $("undoBtn").disabled = !past.length;
    $("redoBtn").disabled = !future.length;
    $("clearAllBtn").disabled = !bindings || !Object.values(bindings).some(Boolean);
  }

  function commit(next, rebuild = true) {
    const ids = new Set([...Object.keys(bindings), ...Object.keys(next)]);
    if ([...ids].some(id => bindings[id] !== next[id])) {
      past.push(bindings);
      future.length = 0;
      bindings = next;
    }
    selected = null;
    if (rebuild) render();
    else updateHistory();
  }

  function travel(from, to, message) {
    if (!from.length) return;
    to.push(bindings);
    bindings = from.pop();
    selected = null;
    render();
    status(message);
  }

  function assign(id, key) {
    const sourceKey = bindings[id] || "";
    if (sourceKey === key) {
      selected = null;
      updateSelection();
      status(key ? "已放回 " + key + " 键，绑定未变。" : "已放回待选区。");
      return;
    }
    const [first, ...others] = key ? occupants(key) : [];
    const next = { ...bindings, [id]: key };
    if (first) next[first.id] = sourceKey;
    for (const skill of others) next[skill.id] = "";
    commit(next);
    const name = skills.find(skill => skill.id === id).name;
    if (!key) status("「" + name + "」已回到待选区。");
    else if (first && sourceKey) status("「" + name + "」与「" + first.name + "」已交换键位。");
    else if (first) status("「" + name + "」已绑定 " + key + "，原技能已回到待选区。");
    else status("「" + name + "」已绑定 " + key + "。");
  }

  function unbind(skillList) {
    if (!skillList.some(skill => bindings[skill.id])) return;
    const next = { ...bindings };
    for (const skill of skillList) next[skill.id] = "";
    commit(next);
    status(skillList.map(skill => "「" + skill.name + "」").join("、") + "已解除绑定。");
  }

  function select(skill) {
    selected = skill.id;
    updateSelection();
    details(skill);
    status("已拿起「" + skill.name + "」，按键或点击键位放下，点击待选区解绑，Esc 取消。");
  }

  function updateSelection() {
    $("clearBtn").disabled = !selected || !bindings[selected];
    document.querySelectorAll("#visual button[data-skill]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.skill === selected)));
  }

  function icon(emoji) {
    const node = document.createElement("span");
    node.className = "skill-emoji";
    node.textContent = emoji;
    return node;
  }

  function bindPickup(node, skill, drop, remove) {
    node.onclick = event => {
      if (selected) drop(selected);
      else if (skill && event.detail === 0) select(skill);
      else if (skill) details(skill);
    };
    node.oncontextmenu = event => {
      if (!skill) return;
      event.preventDefault();
      remove();
    };
    if (!skill) return;
    node.dataset.skill = skill.id;
    node.draggable = true;
    node.ondblclick = () => select(skill);
    node.ondragstart = event => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(dragType, skill.id);
      selected = null;
      updateSelection();
      details(skill);
    };
    describe(node, skill);
  }

  function bindDrop(node, drop) {
    node.ondragover = event => {
      if (!event.dataTransfer.types.includes(dragType)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      node.dataset.drop = "true";
    };
    node.ondragleave = event => {
      if (!event.relatedTarget || !node.contains(event.relatedTarget)) delete node.dataset.drop;
    };
    node.ondrop = event => {
      const id = event.dataTransfer.getData(dragType);
      if (!skills.some(skill => skill.id === id)) return;
      event.preventDefault();
      delete node.dataset.drop;
      drop(id);
    };
  }

  function keyboardRow() {
    const row = document.createElement("div");
    row.className = "hotkey-row";
    return row;
  }

  function renderTray() {
    const tray = $("skillTray");
    function tileFor(skill) {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "hotkey-tile";
      tile.classList.toggle("is-shared", skill.parts.length > 1);
      tile.classList.toggle("is-bound", Boolean(bindings[skill.id]));
      paint(tile, skill);
      const name = document.createElement("strong");
      name.textContent = skill.name;
      const key = document.createElement("small");
      key.textContent = bindings[skill.id] || "";
      tile.append(name, icon(skill.emoji), key);
      bindPickup(tile, skill, id => assign(id, ""), () => unbind([skill]));
      return tile;
    }
    const placed = new Set();
    const rows = Hotkeys.rows.map(layout => {
      const row = keyboardRow();
      for (const group of layout.groups) {
        for (const skill of skills.filter(item => item.group.key === group)) {
          row.append(tileFor(skill));
          placed.add(skill.id);
        }
      }
      return row;
    });
    const extra = skills.filter(skill => !placed.has(skill.id));
    for (let i = 0; i < extra.length; i += 10) {
      const row = keyboardRow();
      row.append(...extra.slice(i, i + 10).map(tileFor));
      rows.push(row);
    }
    tray.replaceChildren(...rows);
    tray.onclick = event => {
      if (selected && !event.target.closest("button")) assign(selected, "");
    };
    bindDrop(tray, id => assign(id, ""));
  }

  function renderVisual() {
    renderTray();
    const keyboard = $("keyboard");
    keyboard.replaceChildren(...Hotkeys.rows.map(({ keys }) => {
      const row = keyboardRow();
      for (const key of keys) {
        const assigned = occupants(key);
        const first = assigned[0];
        const slot = document.createElement("button");
        slot.type = "button";
        slot.className = "hotkey-key";
        slot.dataset.key = key;
        slot.setAttribute("aria-label", "键位 " + key + (first ? "，" + assigned.map(skill => skill.name).join("、") : "，空"));
        const label = document.createElement("kbd");
        label.textContent = key;
        slot.append(label);
        if (first) {
          paint(slot, first);
          const name = document.createElement("small");
          name.textContent = assigned.length > 1 ? assigned.length + " 项绑定" : first.name;
          slot.append(icon(first.emoji), name);
        }
        bindPickup(slot, first, id => assign(id, key), () => unbind(assigned));
        bindDrop(slot, id => assign(id, key));
        row.append(slot);
      }
      return row;
    }));
    updateSelection();
  }

  function conflicts() {
    return Hotkeys.keys.flatMap(key => {
      const matches = occupants(key);
      return matches.length > 1 ? [{ key, matches }] : [];
    });
  }

  function renderTable() {
    const body = $("bindingRows");
    body.replaceChildren();
    const groups = new Map();
    for (const skill of skills) {
      if (!groups.has(skill.group.key)) {
        const heading = body.insertRow();
        heading.className = "rule-group";
        const title = document.createElement("th");
        title.colSpan = 3;
        title.textContent = skill.group.name;
        heading.append(title);
        groups.set(skill.group.key, heading);
      }
      const row = body.insertRow();
      row.dataset.skill = skill.id;
      row.insertCell().append(skill.name + " ", icon(skill.emoji));
      row.insertCell().textContent = skill.description;
      const field = document.createElement("select");
      field.setAttribute("aria-label", skill.name + "的快捷键");
      field.append(new Option("未绑定", ""), ...Hotkeys.keys.map(key => new Option(key, key)));
      field.value = bindings[skill.id] || "";
      field.onchange = () => {
        commit({ ...bindings, [skill.id]: field.value }, false);
        markConflicts();
      };
      row.insertCell().append(field);
    }
    markConflicts();
  }

  function markConflicts() {
    const ids = new Set(conflicts().flatMap(({matches}) => matches.map(skill => skill.id)));
    $("bindingRows").querySelectorAll("tr[data-skill]").forEach(row =>
      row.classList.toggle("is-conflict", ids.has(row.dataset.skill)));
  }

  function render() {
    document.querySelectorAll("[data-view]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.view === view)));
    $("visual").hidden = !bindings || view !== "visual";
    $("table").hidden = !bindings || view !== "table";
    updateHistory();
    if (!bindings) return;
    $("saveBtn").disabled = false;
    if (view === "visual") renderVisual();
    else renderTable();
  }

  $("clearBtn").onclick = () => unbind(skills.filter(skill => skill.id === selected));
  $("clearAllBtn").onclick = () => {
    if (!window.confirm("清空全部快捷键？可以撤销这次操作。")) return;
    commit(Object.fromEntries(Object.keys(bindings).map(id => [id, ""])));
    status("已清空全部快捷键。");
  };
  $("undoBtn").onclick = () => travel(past, future, "已撤销。");
  $("redoBtn").onclick = () => travel(future, past, "已重做。");
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && selected) {
      selected = null;
      updateSelection();
      status("已取消拿起。");
    }
    if (event.altKey || event.isComposing || event.defaultPrevented) return;
    if (!event.ctrlKey && !event.metaKey) {
      if (!bindings || view !== "visual" || event.target.isContentEditable ||
          event.target.closest?.("input, select, textarea")) return;
      const key = /^Key[A-Z]$/.test(event.code) ? event.code.slice(3)
        : event.code === "Comma" ? "," : event.key.toUpperCase();
      if (!Hotkeys.keys.includes(key)) return;
      event.preventDefault();
      if (event.repeat) return;
      if (selected) assign(selected, key);
      else {
        const [skill] = occupants(key);
        if (skill) select(skill);
        else status(key + " 键尚未绑定技能。");
      }
      return;
    }
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    if (key === "y" || event.shiftKey) $("redoBtn").click();
    else $("undoBtn").click();
  });
  document.querySelectorAll("[data-view]").forEach(button => {
    button.onclick = () => { view = button.dataset.view; selected = null; render(); };
  });
  $("importBtn").onclick = () => $("importFile").click();
  $("importFile").onchange = async function () {
    const file = this.files[0];
    this.value = "";
    if (!file) return;
    try {
      const imported = Hotkeys.validate(JSON.parse(await file.text()));
      skills ||= records();
      if (bindings) commit(imported);
      else { bindings = imported; render(); }
      status("已导入按键草稿。");
    } catch (error) { status(error.message); }
  };

  $("saveBtn").onclick = async () => {
    const duplicates = conflicts();
    if (duplicates.length && !window.confirm("以下按键重复，仍要保存吗？\n" +
      duplicates.map(({key,matches}) => key + " · " + matches.map(skill => skill.name).join("、")).join("\n"))) return;
    try {
      const json = JSON.stringify(Hotkeys.validate(bindings), null, 2) + "\n";
      const name = "hotkeys.json";
      if (typeof window.showSaveFilePicker === "function") {
        const handle = await window.showSaveFilePicker({
          suggestedName: name,
          types: [{ description: "快捷键 JSON", accept: { "application/json": [".json"] } }]
        });
        const file = await handle.createWritable();
        await file.write(json);
        await file.close();
        status("已保存。游戏将从 js/data/hotkeys.json 读取按键。");
      } else {
        const link = document.createElement("a");
        const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
        link.href = url;
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        status("请将下载的 hotkeys.json 放回 js/data，刷新游戏后生效。");
      }
    } catch (error) {
      if (error.name !== "AbortError") status(error.message);
    }
  };

  Promise.all([Catalog.load(), Hotkeys.load()]).then(([, data]) => {
    skills = records();
    bindings ||= data;
    render();
    status(skills.length + " 项绑定 · A–Z 与逗号 · 组合键可在游戏设置中调整");
  }).catch(error => status(error.message));
})();
