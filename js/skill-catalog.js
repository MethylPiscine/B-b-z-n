(function (root) {
  "use strict";

  const Engine = root.BoBoZan;
  const defaultGroups = Engine.ACTION_GROUPS;
  const defaultIds = Engine.UI_ORDER;
  const base = document.currentScript?.src || new URL("js/skill-catalog.js", document.baseURI);
  const url = new URL("data/skills.json", base);
  let catalog;

  function hasExactIds(actual, expected) {
    return actual.length === expected.length && new Set(actual).size === expected.length &&
      actual.every(id => expected.includes(id));
  }

  function validate(data) {
    const { categories, skills } = data || {};
    if (!Array.isArray(categories) || !skills ||
        !hasExactIds(categories.map(group => group?.id), defaultGroups.map(group => group.key)) ||
        !hasExactIds(Object.keys(skills), defaultIds)) {
      throw new Error("类别和技能必须与游戏中的固定清单一致。");
    }
    if (categories.some(group => typeof group.name !== "string" || !group.name.trim() || !Array.isArray(group.skills)) ||
        !hasExactIds(categories.flatMap(group => group.skills), defaultIds)) {
      throw new Error("类别名不能为空，每项技能必须且只能出现一次。");
    }
    for (const id of defaultIds) {
      const skill = skills[id];
      if (!skill || typeof skill.key !== "string" || !/^[A-Z]?$/.test(skill.key) ||
          [skill.brief, skill.description, skill.note].some(value => typeof value !== "string") ||
          !skill.description.trim()) {
        throw new Error(Engine.ACTIONS[id].name + "的按键或文案格式有误。");
      }
    }
    return data;
  }

  function getGroups() {
    if (!catalog) return defaultGroups;
    return catalog.categories.map(group => ({
      ...defaultGroups.find(original => original.key === group.id),
      name: group.name, types: group.skills
    }));
  }

  function getSkill(id) {
    const def = Engine.ACTIONS[id];
    const skill = catalog?.skills[id];
    return skill ? { key: skill.key, brief: skill.brief, desc: skill.description, note: skill.note }
      : { key: null, brief: def?.brief, desc: def?.desc, note: "" };
  }

  function renderRules() {
    const body = document.querySelector("#installedSkills");
    if (!body) return;
    body.replaceChildren();
    for (const group of getGroups()) {
      if (!group.types.length) continue;
      const heading = body.insertRow();
      heading.className = "rule-group";
      const label = document.createElement("th");
      label.colSpan = 4;
      label.textContent = group.name;
      heading.append(label);
      for (const id of group.types) {
        const skill = getSkill(id);
        const def = Engine.ACTIONS[id];
        const row = body.insertRow();
        row.dataset.skill = id;
        row.insertCell().textContent = def.name;
        row.insertCell().textContent = def.cost;
        row.insertCell().textContent = skill.desc;
        const cell = row.insertCell();
        if (!skill.note.trim()) continue;
        const details = document.createElement("details");
        details.className = "rule-note";
        const summary = document.createElement("summary");
        summary.textContent = "注";
        summary.setAttribute("aria-label", "查看" + def.name + "的备注");
        const content = document.createElement("div");
        content.textContent = skill.note;
        details.append(summary, content);
        cell.append(details);
      }
    }
  }

  function setCatalog(data) {
    catalog = validate(data);
    renderRules();
    document.dispatchEvent(new Event("bobozan:skillschange"));
    return catalog;
  }

  async function load() {
    const response = await fetch(url, { cache: "no-cache" });
    if (!response.ok) throw new Error("无法读取技能资料（HTTP " + response.status + "）");
    return setCatalog(await response.json());
  }

  root.BoBoZanSkills = { getGroups, getSkill, validate, load, setCatalog, renderRules };
  renderRules();
  if (typeof fetch === "function" && !document.body.classList.contains("skill-editor")) {
    load().catch(error => console.warn("技能资料：", error.message));
  }
})(window);
