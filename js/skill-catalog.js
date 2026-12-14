(function (root) {
  "use strict";

  const Engine = root.BoBoZan;
  const defaultGroups = Engine.ACTION_GROUPS;
  const defaultIds = Engine.UI_ORDER;
  const playable = new Set(defaultIds);
  const icons = {
    zan: "🤝", zan10: "👏", zanInf: "👏", dian: "☝", dao: "👋", qiang: "👉",
    fireball: "👐", chui: "🔨", nuke: "🚀", punch: "👊", taunt: "🙌", haixiao: "🌊",
    sheshen: "🧏", wave: "🙏", defense: "🙅", reflect: "🤷", gaofang: "🙆", dodge: "👇",
    closure: "🧱", xiwang: "🙏", flash: "💨", barrier: "🔒", buyFist: "✊",
    chargeFist: "💪", absorb: "🫳", selfdestruct: "💁", noop: "🧍", useTemporary: "🎒"
  };
  const base = document.currentScript?.src || new URL("js/skill-catalog.js", document.baseURI);
  const url = new URL("data/skills.json", base);
  let catalog;

  function validate(data) {
    const { categories, skills } = data || {};
    const validId = id => typeof id === "string" && /^[a-z][a-z0-9_-]*$/i.test(id);
    if (!Array.isArray(categories) || !skills || typeof skills !== "object" ||
        categories.some(group => !validId(group?.id) || typeof group.name !== "string" || !group.name.trim() || !Array.isArray(group.skills)) ||
        new Set(categories.map(group => group.id)).size !== categories.length) {
      throw new Error("类别 ID 必须唯一，类别名称不能为空。");
    }
    for (const group of categories) {
      if ((group.brief !== undefined && typeof group.brief !== "string") ||
          ["rulebook", "showBrief"].some(key => group[key] !== undefined && typeof group[key] !== "boolean")) {
        throw new Error(group.name + "的类别简介或规则页显示设置格式有误。");
      }
    }
    const assigned = categories.flatMap(group => group.skills);
    const ids = Object.keys(skills);
    if (new Set(assigned).size !== assigned.length || assigned.length !== ids.length ||
        !assigned.every(id => validId(id) && Object.hasOwn(skills, id)) ||
        !defaultIds.every(id => Object.hasOwn(skills, id))) {
      throw new Error("类别名不能为空，每项技能必须且只能出现一次。");
    }
    for (const id of ids) {
      const skill = skills[id];
      const name = skill?.name ?? (Object.hasOwn(Engine.ACTIONS, id) ? Engine.ACTIONS[id].name : undefined);
      if (!skill || typeof name !== "string" || !name.trim() ||
          [skill.brief, skill.description, skill.note, skill.emoji ?? ""].some(value => typeof value !== "string") ||
          ["rulebook", "hotkey"].some(field => skill[field] !== undefined && typeof skill[field] !== "boolean") ||
          !skill.description.trim()) {
        throw new Error((name || id) + "的显示设置或文案格式有误。");
      }
    }
    return data;
  }

  function getGroups(surface = "game") {
    if (!catalog) return surface === "hotkey"
      ? [...defaultGroups, { key: "exclusive", name: "专属技能类", types: ["useTemporary"] }]
      : defaultGroups;
    return catalog.categories.filter(group => surface !== "rulebook" || group.rulebook !== false).map(group => ({
      ...defaultGroups.find(original => original.key === group.id),
      brief: group.showBrief ? group.brief?.trim() : "",
      key: group.id, name: group.name, types: group.skills.filter(id => {
        if (surface === "hotkey") return getSkill(id).hotkey;
        if (surface === "rulebook") return Object.hasOwn(Engine.ACTIONS, id) && getSkill(id).rulebook;
        return playable.has(id);
      })
    })).filter(group => group.types.length);
  }

  function getSkill(id) {
    const def = Object.hasOwn(Engine.ACTIONS, id) ? Engine.ACTIONS[id] : null;
    const skill = Object.hasOwn(catalog?.skills || {}, id) ? catalog.skills[id] : null;
    return {
      name: skill?.name ?? def?.name, emoji: skill?.emoji ?? icons[id] ?? "",
      brief: skill?.brief ?? def?.brief, desc: skill?.description ?? def?.desc, note: skill?.note ?? "",
      rulebook: skill?.rulebook ?? playable.has(id), hotkey: skill?.hotkey ?? (playable.has(id) || id === "useTemporary")
    };
  }

  function renderRules() {
    const body = document.querySelector("#installedSkills");
    if (!body) return;
    body.replaceChildren();
    for (const group of getGroups("rulebook")) {
      if (!group.types.length) continue;
      const heading = body.insertRow();
      heading.className = "rule-group";
      const label = document.createElement("th");
      label.colSpan = 4;
      label.textContent = group.name;
      if (group.brief) {
        const brief = document.createElement("span");
        brief.className = "rule-group-brief";
        brief.textContent = group.brief;
        label.append(brief);
      }
      heading.append(label);
      for (const id of group.types) {
        const skill = getSkill(id);
        const def = Engine.ACTIONS[id];
        const row = body.insertRow();
        row.dataset.skill = id;
        const title = row.insertCell();
        title.textContent = skill.name;
        if (skill.emoji) {
          const icon = document.createElement("span");
          icon.className = "skill-emoji";
          icon.setAttribute("aria-hidden", "true");
          icon.textContent = " " + skill.emoji;
          title.append(icon);
        }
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
  if (typeof fetch === "function" && !document.body.classList.contains("developer-editor")) {
    load().catch(error => console.warn("技能资料：", error.message));
  }
})(window);
