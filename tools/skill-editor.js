(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const catalog = window.BoBoZanSkills;
  const actions = window.BoBoZan.ACTIONS;
  const path = "js/data/skills.json";
  let data;
  let selected;

  function button(label, title, callback, className = "ghost-btn") {
    const node = document.createElement("button");
    node.type = "button";
    node.className = className;
    node.textContent = label;
    node.setAttribute("aria-label", title);
    node.onclick = callback;
    return node;
  }

  function move(list, index, direction) {
    const next = index + direction;
    [list[index], list[next]] = [list[next], list[index]];
    render();
  }

  function appendArrows(row, list, index, name) {
    const up = button("↑", "上移" + name, () => move(list, index, -1));
    const down = button("↓", "下移" + name, () => move(list, index, 1));
    up.disabled = index === 0;
    down.disabled = index === list.length - 1;
    row.append(up, down);
  }

  function updateCategoryOptions() {
    const select = $("skillCategory");
    select.replaceChildren(...data.categories.map(group => new Option(group.name, group.id)));
    select.value = data.categories.find(group => group.skills.includes(selected)).id;
  }

  function render() {
    const list = $("editorList");
    list.replaceChildren();
    data.categories.forEach((group, index) => {
      const section = document.createElement("section");
      const header = document.createElement("div");
      header.className = "editor-line";
      const input = document.createElement("input");
      input.value = group.name;
      input.setAttribute("aria-label", "类别名称");
      input.oninput = () => {
        group.name = input.value;
        updateCategoryOptions();
      };
      header.append(input);
      appendArrows(header, data.categories, index, group.name + "类别");
      section.append(header);

      group.skills.forEach((id, skillIndex) => {
        const name = actions[id].name;
        const row = document.createElement("div");
        row.className = "editor-line";
        const pick = button(name, name, () => {
          selected = id;
          render();
          $("skillKey").focus();
        }, "ghost-btn editor-pick");
        pick.setAttribute("aria-pressed", String(selected === id));
        row.append(pick);
        appendArrows(row, group.skills, skillIndex, name);
        section.append(row);
      });
      list.append(section);
    });
    updateCategoryOptions();
    const skill = data.skills[selected];
    $("skillName").textContent = actions[selected].name;
    $("skillKey").value = skill.key;
    $("skillBrief").value = skill.brief;
    $("skillDescription").value = skill.description;
    $("noteEnabled").checked = Boolean(skill.note.trim());
    $("skillNote").hidden = !$("noteEnabled").checked;
    $("skillNote").value = skill.note;
    $("editorDetail").hidden = false;
    $("saveBtn").disabled = false;
  }

  function open(source) {
    data = catalog.validate(source);
    selected = data.categories.flatMap(group => group.skills)[0];
    render();
    $("editorStatus").textContent = "保存时请选择游戏目录中的 " + path + "。";
  }

  $("skillCategory").onchange = function () {
    const old = data.categories.find(group => group.skills.includes(selected));
    old.skills.splice(old.skills.indexOf(selected), 1);
    data.categories.find(group => group.id === this.value).skills.push(selected);
    render();
  };
  $("skillKey").oninput = function () {
    this.value = this.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 1);
    data.skills[selected].key = this.value;
  };
  for (const [id, field] of [["skillBrief", "brief"], ["skillDescription", "description"], ["skillNote", "note"]]) {
    $(id).oninput = function () { data.skills[selected][field] = this.value; };
  }
  $("noteEnabled").onchange = function () {
    const input = $("skillNote");
    input.hidden = !this.checked;
    data.skills[selected].note = this.checked ? input.value : "";
    if (this.checked) input.focus();
  };

  $("importBtn").onclick = () => $("importFile").click();
  $("importFile").onchange = async function () {
    const file = this.files[0];
    this.value = "";
    if (!file) return;
    try { open(JSON.parse(await file.text())); }
    catch (error) { $("editorStatus").textContent = error.message; }
  };

  $("saveBtn").onclick = async function () {
    try {
      catalog.validate(data);
      const json = JSON.stringify(data, null, 2) + "\n";
      if (typeof window.showSaveFilePicker === "function") {
        const handle = await window.showSaveFilePicker({
          suggestedName: "skills.json",
          types: [{ description: "技能资料", accept: { "application/json": [".json"] } }]
        });
        const file = await handle.createWritable();
        await file.write(json);
        await file.close();
        $("editorStatus").textContent = "已保存到 " + handle.name + "。刷新游戏即可读取该目录下的资料。";
        return;
      }
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      link.href = url;
      link.download = "skills.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      $("editorStatus").textContent = "已下载 skills.json，将它覆盖到 " + path + " 后刷新游戏。";
    } catch (error) {
      if (error.name !== "AbortError") $("editorStatus").textContent = error.message;
    }
  };

  catalog.load().then(open).catch(() => {
    $("editorStatus").textContent = "未能读取默认资料。可以导入游戏目录中的 " + path + "。";
  });
})();
