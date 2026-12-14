/*
 * 波波攒 · 技能悬浮气泡
 *
 * 桌面端：悬停或键盘聚焦技能卡时显示。
 * 手机端：点击技能卡时短暂显示。
 */
(function (root) {
  "use strict";

  let tip = null;
  let currentCard = null;
  let hideTimer = null;
  let touchTimer = null;

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function ensureTip() {
    if (tip) return tip;
    tip = document.createElement("div");
    tip.id = "skillTooltip";
    tip.className = "skill-tooltip";
    tip.setAttribute("role", "tooltip");
    tip.hidden = true;
    document.body.appendChild(tip);
    return tip;
  }

  function isTouchLike() {
    return Number(root.innerWidth || 0) <= 760 ||
      (typeof root.matchMedia === "function" && root.matchMedia("(hover: none)").matches);
  }

  function position(card) {
    if (!tip || !card || !card.isConnected) return;
    const rect = card.getBoundingClientRect();
    const width = Math.min(360, root.innerWidth - 24);
    tip.style.width = width + "px";
    const box = tip.getBoundingClientRect();
    const half = width / 2;
    const center = rect.left + rect.width / 2;
    const left = Math.max(12 + half, Math.min(root.innerWidth - 12 - half, center));
    let top = rect.top - box.height - 12;
    const below = top < 8;
    if (below) top = Math.min(root.innerHeight - box.height - 10, rect.bottom + 10);
    tip.style.left = left + "px";
    tip.style.top = Math.max(8, top) + "px";
    tip.classList.toggle("is-below", below);
  }

  function show(card, data) {
    ensureTip();
    clearTimeout(hideTimer);
    clearTimeout(touchTimer);
    currentCard = card;
    const type = data.storedType || data.type;
    const custom = root.BoBoZanSkills?.getSkill(type);
    const brief = custom?.brief ?? data.brief;
    const desc = custom?.desc ?? data.desc;
    const emoji = custom?.emoji || "";
    const cost = data.cost === 0 ? "免费" : data.cost + " 攒";
    tip.innerHTML =
      '<div class="skill-tooltip-head">' +
        (emoji ? '<span class="skill-tooltip-icon">' + escapeHtml(emoji) + "</span>" : "") +
        "<strong>" + escapeHtml(data.name) + "</strong>" +
        '<span class="skill-tooltip-cost">' + cost + "</span>" +
      "</div>" +
      (brief ? '<div class="skill-tooltip-brief">' + escapeHtml(brief) + "</div>" : "") +
      '<div class="skill-tooltip-desc">' + escapeHtml(desc || "") + "</div>" +
      (data.disabled ? '<div class="skill-tooltip-state">当前不可用</div>' : "");
    tip.hidden = false;
    tip.classList.add("is-visible");
    card.setAttribute("aria-describedby", "skillTooltip");
    position(card);
  }

  function hide() {
    if (!tip) return;
    clearTimeout(hideTimer);
    clearTimeout(touchTimer);
    if (currentCard) currentCard.removeAttribute("aria-describedby");
    currentCard = null;
    tip.classList.remove("is-visible", "is-below");
    tip.hidden = true;
  }

  function hideSoon() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, 80);
  }

  function attachHold(card, data) {
    let timer, held = false;
    const release = () => {
      clearTimeout(timer);
      if (currentCard === card) hide();
    };
    card.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return;
      held = false;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!card.isConnected) return;
        held = true;
        show(card, data);
      }, 450);
    });
    for (const name of ["pointerup", "pointerleave", "pointercancel", "lostpointercapture"]) {
      card.addEventListener(name, release);
    }
    card.addEventListener("contextmenu", event => event.preventDefault());
    card.addEventListener("click", event => {
      if (!held) return;
      held = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }

  function attach(card, data) {
    if (card.classList.contains("touch-key")) return attachHold(card, data);
    if (!card || !data) return;
    card.addEventListener("mouseenter", function () { show(card, data); });
    card.addEventListener("focus", function () { show(card, data); });
    card.addEventListener("mouseleave", hideSoon);
    card.addEventListener("blur", hideSoon);
    card.addEventListener("pointerdown", function (event) {
      if (event.pointerType !== "touch" && !isTouchLike()) return;
      show(card, data);
      clearTimeout(touchTimer);
      touchTimer = setTimeout(hide, 2400);
    });
    card.addEventListener("click", function () {
      if (!isTouchLike()) return;
      show(card, data);
      clearTimeout(touchTimer);
      touchTimer = setTimeout(hide, 2400);
    }, { capture: true });
  }

  root.addEventListener("resize", function () {
    if (tip && !tip.hidden && currentCard) position(currentCard);
  });
  root.addEventListener("scroll", hide, true);

  root.BoBoZanSkillTooltip = {
    attach: attach,
    hide: hide
  };
})(typeof window !== "undefined" ? window : this);
