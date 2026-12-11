/*
 * 波波攒 · 规则引擎
 * ------------------------------------------------------------
 * 纯函数式状态机，不依赖 DOM，可直接在浏览器和 Node 中运行。
 *
 * 当前 MVP 范围：
 *   - 已实现：攒、十攒、无限攒、点、刀、枪、火球、防御、反弹、遁地、波、
 *             无行动、自爆、吸。
 *
 * 规则来源：ver26.11.07/波波攒 介绍.txt、程序设计方法.txt。
 * 有歧义处按“先能完整判定胜负”的原则做了收束，详见 README.md。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BoBoZan = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VERSION = "0.2.0";
  const MAX_HP = 6;
  const MAX_ROUNDS = 25;

  function maxZan(ruleset) {
    return ruleset === "melee" ? 6 : 25;
  }

  function gainZan(state, player, amount) {
    const before = player.zan;
    player.zan = Math.min(maxZan(state.ruleset), before + amount);
    return player.zan - before;
  }

  /* ------------------------------------------------------------------ *
   * 操作表
   * ------------------------------------------------------------------ */

  const ACTIONS = {
    zan: {
      id: "zan", name: "攒", category: "zan", cost: 0, speed: 13,
      brief: "+1 攒", desc: "获得 1 个攒。"
    },
    zan10: {
      id: "zan10", name: "十攒", category: "zan", cost: 0, speed: 13,
      brief: "+10 攒 · 获得 破绽", desc: "获得 10 个攒，并获得后置 1 回合破绽。"
    },
    zanInf: {
      id: "zanInf", name: "无限攒", category: "zan", cost: 0, speed: 13,
      brief: "无限攒 · 获得 破绽 3", desc: "获得 无限攒：之后使用技能不消耗攒；并获得后置 3 回合破绽。"
    },
    dian: {
      id: "dian", name: "点", category: "attack", cost: 0, speed: 11, damage: 1, target: "enemy",
      brief: "单体 1", desc: "不消耗攒，对单体造成 1 点伤害；若被“吸”吸走，吸的使用者会受到反噬，造成 12 点伤害。"
    },
    dao: {
      id: "dao", name: "刀", category: "attack", cost: 1, speed: 1, damage: 2, target: "enemy",
      brief: "单体 2", desc: "消耗 1 个攒，对单体造成 2 点伤害。"
    },
    buyFist: { id: "buyFist", name: "购拳", icon: "✊", category: "special", cost: 1, speed: 12,
      brief: "购买一拳", desc: "消耗 1 个攒，获得未蓄力的一拳。整局获得过一拳就不能再购拳。吸到第二拳会受到无限伤害。" },
    chargeFist: { id: "chargeFist", name: "蓄力", icon: "💪", category: "special", cost: 0, speed: 0,
      brief: "持拳蓄力", desc: "持拳时可蓄力，也可连续蓄力。蓄力成功后，下一回合可出拳。若有人吸向你，本次蓄力被打断，你保留一拳；吸取者受到此来源的 6 点拳风伤害。" },
    punch: { id: "punch", name: "出拳", icon: "👊", category: "attack", cost: 0, speed: 1.5, damage: 18, target: "enemy",
      brief: "单体 18", desc: "消耗蓄力成功的一拳，对单体造成 18 点伤害。吸取出拳者或出拳目标时，吸取者每经过一条出拳路径受到 9 点拳风伤害。不同来源的拳风伤害叠加。" },
    taunt: { id: "taunt", name: "嘲讽", icon: "🙌", category: "attack", cost: 2, speed: 10, damage: 6, target: "enemy",
      brief: "单体 6", desc: "消耗 2 个攒，对单体造成 6 点伤害。" },
    qiang: {
      id: "qiang", name: "枪", category: "attack", cost: 1, speed: 10, damage: 6, target: "enemy",
      brief: "单体 6", desc: "消耗 1 个攒，对单体造成 6 点伤害。若敌人≥2 时，可一次消耗 2 个攒，同时攻击两个敌人。"
    },
    fireball: {
      id: "fireball", name: "火球", category: "attack", cost: 2, speed: 9, damage: 12, target: "enemy",
      brief: "单体 12", desc: "消耗 2 个攒，对单体造成 12 点伤害。"
    },
    haixiao: {
      id: "haixiao", name: "海啸", category: "attack", cost: 3, speed: 9,
      damageGroup: 6, damageSingle: 12, target: "all",
      brief: "群体 6 · 单体 12", desc: "消耗 3 个攒，攻击敌人：对全体造成 6 点伤害；若只剩 1 名敌人，额外造成 6 点伤害。"
    },
    chui: {
      id: "chui", name: "重锤", category: "attack", cost: 4, speed: 7,
      damageGroup: 15, damageSingle: 21, target: "all",
      brief: "群体 15 · 单体 21", desc: "消耗 4 个攒，攻击敌人：对全体造成 15 点伤害；若只剩 1 名敌人，额外造成 6 点伤害。"
    },
    sheshen: {
      id: "sheshen", name: "摄神", category: "attack", cost: 5, speed: 7,
      damageGroup: 18, damageSingle: 24, target: "all",
      brief: "群体 18 · 单体 24 · 可能反噬", desc: "消耗 5 个攒，对全体敌人造成 18 点伤害。只剩 1 名敌人时额外造成 6 点伤害。若有人使用希望人没事，摄神使用者反噬，本回合沉默并获得后置 1 回合破绽。"
    },
    nuke: {
      id: "nuke", name: "核弹", category: "attack", cost: 6, speed: 5,
      damageGroup: 27, damageSingle: 36, target: "all",
      brief: "群体 27 · 单体 36", desc: "消耗 6 个攒，攻击敌人：对全体造成 27 点伤害；若只剩 1 名敌人，额外造成 9 点伤害。"
    },
    defense: {
      id: "defense", name: "防御", category: "defense", cost: 0, speed: 0,
      brief: "抵挡 点 / 枪 / 火球", desc: "不消耗攒，抵挡点、枪、火球。"
    },
    reflect: {
      id: "reflect", name: "反弹", category: "defense", cost: 1, speed: 0,
      brief: "反制 枪 / 火球 / 重锤 / 核弹",
      desc: "消耗 1 个攒。反弹枪时对方受 6 点伤害。反弹火球时自己受 3 点、对方受 9 点。反弹核弹或重锤时，对方受原伤害，反弹者依然死亡。"
    },
    dodge: {
      id: "dodge", name: "遁地", category: "defense", cost: 2, speed: 0,
      brief: "抵挡 点 / 枪 / 火球 / 重锤 / 核弹 / 出拳", desc: "消耗 2 个攒，抵挡 点、枪、火球、重锤、核弹、出拳。"
    },
    gaofang: {
      id: "gaofang", name: "高防", category: "defense", cost: 1, speed: 0,
      brief: "抵挡 重锤 / 出拳", desc: "消耗 1 个攒，抵挡 重锤、出拳。"
    },
    wave: {
      id: "wave", name: "波", category: "defense", cost: 0, speed: 0,
      brief: "抵挡 刀", desc: "不消耗攒，抵挡刀。"
    },
    xiwang: {
      id: "xiwang", name: "希望人没事", category: "defense", cost: 1, speed: 0,
      brief: "抵挡 摄神 · 全体", desc: "消耗 1 个攒。场上只要有一人使用，摄神使用者就会反噬，本回合沉默并获得后置 1 回合破绽。"
    },
    closure: {
      id: "closure", name: "封闭", category: "defense", cost: 1, speed: 0,
      brief: "抵挡 嘲讽 / 海啸 / 摄神 · 判定 +1 攒",
      desc: "消耗 1 个攒，抵挡嘲讽、摄神、海啸。每遭受一次精神攻击判定，获得 1 个攒。"
    },
    barrier: {
      id: "barrier", name: "结界", category: "defense", cost: 3, speed: 0,
      brief: "获得 无敌",
      desc: "消耗 3 个攒，抵挡所有攻击。"
    },
    flash: {
      id: "flash", name: "闪避", category: "defense", cost: 1, speed: 0,
      brief: "抵挡 点 / 枪 / 火球 / 嘲讽",
      desc: "消耗 1 个攒，抵挡点、枪、火球、嘲讽。"
    },
    absorb: {
      id: "absorb", name: "吸", category: "special", cost: 0, speed: 2, target: "enemy",
      brief: "偷招 / 改道 / 可能反噬", desc: "指定一名玩家。均分其攒类或购拳资源，接过其自爆，或改道与其相关的点、枪、火球、嘲讽。若这四种攻击都未选中该玩家，可取消其海啸或反弹，并各自存入临时槽。临时技能可在以后某回合免费使用一次，也会被新存入的技能覆盖。吸到蓄力或出拳路径时受到拳风。"
    },
    useTemporary: {
      id: "useTemporary", name: "临时槽", category: "special", cost: 0, speed: 99,
      brief: "免费使用一次", desc: "使用临时槽中存放的技能，消耗本回合的出招机会。"
    },
    selfdestruct: {
      id: "selfdestruct", name: "自爆", category: "special", cost: 0, speed: 4,
      brief: "自己 ∞ · 邻位 3", desc: "不消耗攒，对自己造成无限伤害。对相邻玩家各造成 3 点伤害，双人局只会伤到对手。"
    },
    noop: {
      id: "noop", name: "无行动", category: "special", cost: 0, speed: 99,
      brief: "“岿然不动”", desc: "本回合什么都不做。"
    }
  };

  const ACTION_LIST = Object.values(ACTIONS);
  const ACTION_IDS = Object.keys(ACTIONS);
  const DEFENSE_TYPES = new Set(["defense", "reflect", "dodge", "gaofang", "wave", "xiwang", "closure", "barrier", "flash"]);
  const MENTAL_ATTACKS = new Set(["sheshen", "haixiao", "taunt"]);
  const DEBUFF_ATTACKS = new Set();

  const ACTION_GROUPS = [
    { key: "zan", name: "攒类", desc: "获得一定数量的攒，并抵挡嘲讽和海啸。", types: ["zan", "zan10", "zanInf"] },
    { key: "attackPhysical", name: "攻击类 · 物理", desc: "进行物理攻击。", types: ["dian", "dao", "qiang", "fireball", "chui", "nuke", "punch"] },
    { key: "attackMental", name: "攻击类 · 精神", desc: "进行精神攻击。", types: ["taunt", "haixiao", "sheshen"] },
    { key: "defensePhysical", name: "防御类 · 物理", desc: "抵挡物理攻击。", types: ["wave", "defense", "reflect", "gaofang", "dodge"] },
    { key: "defenseMental", name: "防御类 · 精神", desc: "抵挡精神攻击。", types: ["closure", "xiwang"] },
    { key: "defenseOther", name: "防御类 · 其它", desc: "抵挡混合攻击。", types: ["flash", "barrier"] },
    { key: "utility", name: "功能类", types: ["buyFist", "chargeFist", "absorb", "selfdestruct", "noop"] }
  ];
  const UI_ORDER = ACTION_GROUPS.flatMap(group => group.types);
  const SINGLE_TARGET_ATTACKS = new Set(["dian", "qiang", "fireball", "taunt"]);
  const STORABLE_SKILLS = new Set(["haixiao", "reflect"]);
  const AOE_ATTACKS = new Set(["haixiao", "chui", "sheshen", "nuke"]);
  const ATTACK_TYPES = new Set(["dian", "dao", "qiang", "fireball", "chui", "nuke", "sheshen", "haixiao"]);
  const ZAN_TYPES = new Set(["zan", "zan10", "zanInf"]);

  const MELEE_ACTIONS = new Set(["zan", "dian", "dao", "buyFist", "chargeFist", "punch", "defense", "gaofang", "wave", "absorb", "selfdestruct"]);
  function allowedInRuleset(ruleset, type) {
    return ruleset !== "melee" || MELEE_ACTIONS.has(type);
  }

  function fistReady(state, p, type) {
    if (type === "buyFist") return !p.hasFist && !(p.fistsReceived > 0);
    if (type === "chargeFist") return !!p.hasFist;
    if (type === "punch") return !!p.hasFist && p.chargedRound === state.round - 1;
    return true;
  }

  const SPEED_TIERS = [
    { key: "declare", name: "防御 / 自爆声明", speed: 0 },
    { key: "dao", name: "刀", speed: 1 },
    { key: "fistWind", name: "拳风", speed: 1.25 },
    { key: "punch", name: "出拳", speed: 1.5 },
    { key: "absorbSelf", name: "吸（自爆）", speed: 2 },
    { key: "absorbAttack", name: "吸（改道）", speed: 3 },
    { key: "selfdestruct", name: "自爆", speed: 4 },
    { key: "nuke", name: "核弹", speed: 5 },
    { key: "chui", name: "重锤 / 摄神", speed: 7 },
    { key: "haixiao", name: "海啸 / 火球", speed: 9 },
    { key: "qiang", name: "枪", speed: 10 },
    { key: "dian", name: "点", speed: 11 },
    { key: "absorbZan", name: "吸（攒）", speed: 12 },
    { key: "zan", name: "攒", speed: 13 }
  ];

  /* ------------------------------------------------------------------ *
   * 基础工具
   * ------------------------------------------------------------------ */

  function getPlayer(state, id) {
    return state.players.find(function (p) { return p.id === id; }) || null;
  }

  function alivePlayers(state) {
    return state.players.filter(function (p) { return p.alive; });
  }

  /** 环形座位：双人局只有对手，三人以上取左右邻位。 */
  function neighborsOf(state, playerId) {
    const n = state.players.length;
    const index = state.players.findIndex(function (p) { return p.id === playerId; });
    if (index < 0 || n <= 1) return [];
    if (n === 2) return [state.players[1 - index].id];
    return [
      state.players[(index - 1 + n) % n].id,
      state.players[(index + 1) % n].id
    ];
  }

  function createPlayer(config, index) {
    const hp = config.hp == null ? MAX_HP : Number(config.hp);
    return {
      id: config.id || "p" + (index + 1),
      name: config.name || "玩家 " + (index + 1),
      hp: hp,
      maxHp: config.maxHp == null ? Math.max(MAX_HP, hp) : Number(config.maxHp),
      zan: config.zan == null ? 0 : Number(config.zan),
      infinity: !!config.infinity,
      flaw: config.flaw == null ? 0 : Number(config.flaw),
      pendingFlaw: 0,
      hasFist: false,
      fistsReceived: 0,
      chargedRound: null,
      temporarySkill: null,
      alive: true,
      defense: null,
      deathRound: null,
      deathTier: null,
      isAI: !!config.isAI,
      personality: config.personality || null
    };
  }

  function createGame(config) {
    config = config || {};
    const playerConfigs = config.players && config.players.length
      ? config.players
      : [{ name: "玩家 1" }, { name: "玩家 2" }];
    const state = {
      version: VERSION,
      ruleset: config.ruleset === "melee" ? "melee" : "standard",
      mode: config.mode || "hotseat",
      round: 0,
      phase: "idle",
      players: playerConfigs.map(createPlayer),
      history: [],
      lastRound: null,
      winner: null,
      ranking: [],
      maxRounds: MAX_ROUNDS
    };
    beginRound(state);
    return state;
  }

  function beginRound(state) {
    if (state.phase === "gameover") return state;
    state.round += 1;
    state.phase = "choosing";
    state.lastRound = null;
    state.players.forEach(function (p) {
      p.zan = Math.min(p.zan, maxZan(state.ruleset));
      p.defense = null;
      if (p.pendingFlaw > 0) {
        p.flaw += p.pendingFlaw;
        p.pendingFlaw = 0;
      }
    });
    return state;
  }

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  /* ------------------------------------------------------------------ *
   * 合法操作
   * ------------------------------------------------------------------ */

  function getLegalActions(state, playerId) {
    const p = getPlayer(state, playerId);
    if (!p || !p.alive || state.phase !== "choosing") return [];

    const others = state.players.filter(function (x) {
      return x.alive && x.id !== p.id;
    });
    const options = [];

    function push(type, extra) {
      extra = extra || {};
      const def = ACTIONS[type];
      if (!def || !allowedInRuleset(state.ruleset, type) || !fistReady(state, p, type)) return;
      let cost = extra.cost == null ? def.cost : extra.cost;
      if (p.infinity) cost = 0;
      if (cost > 0 && p.zan < cost) return;
      if (def.target === "enemy" && others.length === 0) return;
      if (extra.needTwoTargets && others.length < 2) return;
      options.push({
        type: type,
        name: def.name,
        category: def.category,
        cost: cost,
        baseCost: def.cost,
        speed: def.speed,
        brief: def.brief,
        desc: def.desc,
        needsTarget: def.target === "enemy",
        needsTwoTargets: !!extra.needTwoTargets,
        dual: !!extra.dual,
        order: UI_ORDER.indexOf(type)
      });
    }

    // 破绽：只能自爆或无行动
    if (p.flaw > 0) {
      push("selfdestruct");
      push("noop");
      return options;
    }

    // 攒类
    push("zan");
    push("zan10");
    if (!p.infinity) push("zanInf");

    // 攻击类
    push("dian");
    push("dao");
    push("qiang");
    if (state.players.length >= 3 && others.length >= 2) {
      push("qiang", { dual: true, needTwoTargets: true, cost: 2 });
    }
    push("fireball");
    push("haixiao");
    push("chui");
    push("sheshen");
    push("nuke");

    // 防御类
    push("defense");
    push("reflect");
    push("dodge");
    push("gaofang");
    push("wave");
    push("xiwang");
    push("closure");
    push("barrier");
    push("flash");

    // 特殊类
    push("absorb");
    push("selfdestruct");
    push("noop");

    for (const type of ["buyFist", "chargeFist", "punch", "taunt"]) push(type);
    if (STORABLE_SKILLS.has(p.temporarySkill) && allowedInRuleset(state.ruleset, p.temporarySkill)) {
      const stored = ACTIONS[p.temporarySkill];
      options.push({
        type: "useTemporary", name: "临时" + stored.name, category: stored.category,
        cost: 0, baseCost: 0, speed: stored.speed, storedType: stored.id,
        brief: ACTIONS.useTemporary.brief, desc: stored.desc,
        needsTarget: false, needsTwoTargets: false, dual: false, order: UI_ORDER.length
      });
    }
    return options;
  }

  /* ------------------------------------------------------------------ *
   * 出招规范化：UI 不应该产生非法操作，但引擎仍做防御性处理
   * ------------------------------------------------------------------ */

  function normalizeAction(state, p, raw, log) {
    const fallback = { type: "noop", cost: 0, target: null, targets: null, dual: false };
    if (!p || !p.alive) return fallback;
    if (!raw || !ACTIONS[raw.type] || !allowedInRuleset(state.ruleset, raw.type) || !fistReady(state, p, raw.type)) return fallback;

    if (p.flaw > 0 && raw.type !== "selfdestruct" && raw.type !== "noop") {
      log.push({
        tier: "declare", kind: "warn",
        text: p.name + " 处于破绽，只能自爆或无行动；本回合操作改为无行动。",
        playerId: p.id
      });
      return fallback;
    }

    if (raw.type === "useTemporary") {
      if (!STORABLE_SKILLS.has(p.temporarySkill) || !allowedInRuleset(state.ruleset, p.temporarySkill)) return fallback;
      return { ...fallback, type: p.temporarySkill, fromTemporary: true };
    }

    const def = ACTIONS[raw.type];
    const others = state.players.filter(function (x) {
      return x.alive && x.id !== p.id;
    }).map(function (x) { return x.id; });

    let cost = def.cost;
    let target = null;
    let targets = null;
    let dual = false;

    if (raw.type === "qiang" && Array.isArray(raw.targets) && raw.targets.length > 0) {
      const unique = raw.targets.filter(function (id, i, arr) {
        return arr.indexOf(id) === i;
      });
      if (unique.length !== 2 || state.players.length < 3) {
        log.push({
          tier: "declare", kind: "warn",
          text: p.name + " 的双枪目标无效，改为无行动。",
          playerId: p.id
        });
        return fallback;
      }
      if (unique.some(function (id) { return others.indexOf(id) < 0; })) {
        log.push({
          tier: "declare", kind: "warn",
          text: p.name + " 的双枪目标无效，改为无行动。",
          playerId: p.id
        });
        return fallback;
      }
      dual = true;
      cost = 2;
      targets = unique;
    } else if (def.target === "enemy") {
      target = raw.target;
      if (!target && others.length === 1) target = others[0];
      if (!target || others.indexOf(target) < 0) {
        log.push({
          tier: "declare", kind: "warn",
          text: p.name + " 的" + def.name + "目标无效，改为无行动。",
          playerId: p.id
        });
        return fallback;
      }
    }

    if (cost > 0 && !p.infinity && p.zan < cost) {
      log.push({
        tier: "declare", kind: "warn",
        text: p.name + " 的攒不足，" + def.name + "改为无行动。",
        playerId: p.id
      });
      return fallback;
    }

    if (p.infinity) cost = 0;
    return { type: raw.type, cost: cost, target: target, targets: targets, dual: dual };
  }

  /* ------------------------------------------------------------------ *
   * 伤害与死亡
   * ------------------------------------------------------------------ */

  function addDamage(map, id, amount) {
    const current = map.get(id);
    if (current === Infinity || amount === Infinity) {
      map.set(id, Infinity);
    } else {
      map.set(id, (current || 0) + amount);
    }
  }

  function markDead(state, p, tierSpeed) {
    if (!p.alive) return;
    p.alive = false;
    p.hp = 0;
    p.deathRound = state.round;
    p.deathTier = tierSpeed;
  }

  function commitDamage(state, damageMap, tierKey, tierSpeed, log) {
    damageMap.forEach(function (dmg, id) {
      const p = getPlayer(state, id);
      if (!p || !p.alive) return;
      p.hp -= dmg;
      const dmgText = dmg === Infinity ? "无限" : String(dmg);

      if (p.hp <= 0) {
        p.hp = 0;
        markDead(state, p, tierSpeed);
        log.push({
          tier: tierKey, kind: "death",
          text: p.name + " 受到 " + dmgText + " 点伤害，倒下了。",
          playerId: p.id
        });
      } else {
        log.push({
          tier: tierKey, kind: "damage",
          text: p.name + " 受到 " + dmgText + " 点伤害，剩余 " + p.hp + "。",
          playerId: p.id, damage: dmg
        });
      }
    });
  }

  function computeRanking(state) {
    const players = state.players.slice();
    function cmp(a, b) {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (a.alive) return b.hp - a.hp || b.zan - a.zan;
      if (a.deathRound !== b.deathRound) return b.deathRound - a.deathRound;
      if (a.deathTier !== b.deathTier) return b.deathTier - a.deathTier;
      return 0;
    }
    players.sort(cmp);
    const ranking = [];
    let rank = 1;
    for (let i = 0; i < players.length; i++) {
      if (i > 0 && cmp(players[i - 1], players[i]) !== 0) rank = i + 1;
      const p = players[i];
      ranking.push({
        playerId: p.id,
        name: p.name,
        rank: rank,
        alive: p.alive,
        hp: p.hp,
        deathRound: p.deathRound,
        deathTier: p.deathTier
      });
    }
    return ranking;
  }

  function determineWinner(state) {
    if (!state.ranking || !state.ranking.length) return null;
    const top = state.ranking.filter(function (r) { return r.rank === 1; });
    return top.length === 1 ? top[0].playerId : null;
  }

  /* ------------------------------------------------------------------ *
   * 回合结算
   * ------------------------------------------------------------------ */

  function resolveRound(state, rawActions) {
    if (state.phase !== "choosing") {
      throw new Error("当前不是出招阶段");
    }

    const log = [];
    const round = state.round;
    // 群体/单体形式与“死亡显示”都按本回合开始时判定
    const aliveStartIds = new Set(state.players.filter(function (p) { return p.alive; }).map(function (p) { return p.id; }));
    const actions = state.players.map(function (p, i) {
      return normalizeAction(state, p, (rawActions || [])[i], log);
    });
    const actionById = new Map();
    state.players.forEach(function (p, i) { actionById.set(p.id, actions[i]); });
    function actionOf(id) {
      return actionById.get(id) || { type: "noop", cost: 0 };
    }

    /* ---------- 声明轮：防御姿态、扣费、亮招 ---------- */
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      const a = actions[i];
      if (!p.alive) continue;

      if (a.type === "chargeFist") p.chargedRound = state.round;
      if (a.type === "punch") p.hasFist = false;
      if (a.fromTemporary) p.temporarySkill = null;
      if (DEFENSE_TYPES.has(a.type)) p.defense = a.type;
      if (a.cost > 0 && !p.infinity) {
        p.zan = Math.max(0, p.zan - a.cost);
      }

      const def = ACTIONS[a.type];
      let text;
      if (a.fromTemporary) {
        text = p.name + " 使用临时槽中的「" + def.name + "」。";
      } else if (a.type === "noop") {
        text = p.name + " 无行动。";
      } else if (DEFENSE_TYPES.has(a.type)) {
        text = p.name + " 声明「" + def.name + "」。";
      } else if (a.dual && a.targets) {
        text = p.name + " 使用「" + def.name + "」，目标 " +
          a.targets.map(function (id) {
            const t = getPlayer(state, id);
            return t ? t.name : id;
          }).join("、") + "。";
      } else if (a.target) {
        const t = getPlayer(state, a.target);
        text = p.name + " 使用「" + def.name + "」，目标 " + (t ? t.name : a.target) + "。";
      } else {
        text = p.name + " 使用「" + def.name + "」。";
      }
      log.push({ tier: "declare", kind: "action", text: text, playerId: p.id });
    }

    // 已阵亡的玩家统一放在声明轮末尾，显示“死亡”而不是“无行动”
    state.players.forEach(function (p) {
      if (p.alive) return;
      log.push({
        tier: "declare", kind: "death",
        text: p.name + " 已阵亡。",
        playerId: p.id
      });
    });

    /* ---------- 刀 ----------
       同速互刀双方都会受伤。 */
    let damage = new Map();
    state.players.forEach(function (p) {
      if (!p.alive) return;
      const a = actionOf(p.id);
      if (a.type !== "dao" || !a.target) return;
      const t = getPlayer(state, a.target);
      if (!t || !t.alive) return;
      if (t.defense === "wave") {
        log.push({
          tier: "dao", kind: "block",
          text: t.name + " 的「波」挡下了 " + p.name + " 的刀。",
          playerId: t.id
        });
      } else {
        addDamage(damage, t.id, 2);
        log.push({
          tier: "dao", kind: "attack",
          text: p.name + " 的刀命中 " + t.name + "。",
          playerId: p.id, targetId: t.id
        });
      }
    });
    commitDamage(state, damage, "dao", 1, log);

    const windTargets = new Map();
    for (const p of alivePlayers(state)) {
      const a = actionOf(p.id);
      if (a.type === "chargeFist") addDamage(windTargets, p.id, 6);
      if (a.type === "punch") {
        addDamage(windTargets, p.id, 9);
        addDamage(windTargets, a.target, 9);
      }
    }
    damage = new Map();
    for (const p of alivePlayers(state)) {
      const a = actionOf(p.id);
      if (a.type === "absorb" && windTargets.has(a.target)) {
        const windDamage = windTargets.get(a.target);
        addDamage(damage, p.id, windDamage);
        log.push({ tier: "fistWind", kind: "absorb", playerId: p.id, text: p.name + " 吸到拳风，受到 " + windDamage + " 点伤害。" });
        const target = getPlayer(state, a.target);
        if (actionOf(target.id).type === "chargeFist" && target.chargedRound === state.round) {
          target.chargedRound = null;
          log.push({ tier: "fistWind", kind: "warn", playerId: target.id, text: target.name + " 的蓄力被打断，仍持有一拳。" });
        }
      }
    }
    commitDamage(state, damage, "fistWind", 1.25, log);
    damage = new Map();
    for (const p of alivePlayers(state)) {
      const a = actionOf(p.id);
      if (a.type !== "punch") continue;
      const target = getPlayer(state, a.target);
      if (!target.alive) continue;
      const opposing = actionOf(target.id);
      if (opposing.type === "punch" && opposing.target === p.id) {
        if (p.id < target.id) {
          log.push({ tier: "punch", kind: "block", playerId: p.id, targetId: target.id,
            text: p.name + " 与 " + target.name + " 的一拳对撞，两拳抵消。" });
        }
        continue;
      }
      if (["gaofang", "dodge", "barrier"].includes(target.defense)) {
        log.push({ tier: "punch", kind: "block", playerId: target.id, text: target.name + " 挡下了一拳。" });
      } else addDamage(damage, target.id, ACTIONS.punch.damage);
    }
    commitDamage(state, damage, "punch", 1.5, log);

    /* ---------- 吸：收集所有“吸”的指向 ---------- */
    const absorbEdges = [];
    state.players.forEach(function (p) {
      if (!p.alive) return;
      const a = actionOf(p.id);
      if (a.type === "absorb" && a.target) {
        const t = getPlayer(state, a.target);
        if (t && t.alive) {
          absorbEdges.push({ absorberId: p.id, targetId: a.target });
        }
      }
    });

    /* ---------- 吸（自爆）：自爆沿着“吸”链传递 ---------- */
    const declaredSelf = new Set();
    state.players.forEach(function (p) {
      if (p.alive && actionOf(p.id).type === "selfdestruct") declaredSelf.add(p.id);
    });
    const selfSet = new Set(declaredSelf);
    const cancelledSelf = new Set();
    const queue = Array.from(selfSet);
    while (queue.length) {
      const tid = queue.shift();
      const target = getPlayer(state, tid);
      absorbEdges.forEach(function (edge) {
        if (edge.targetId !== tid) return;
        const absorber = getPlayer(state, edge.absorberId);
        if (!absorber || !absorber.alive || selfSet.has(absorber.id)) return;
        selfSet.add(absorber.id);
        queue.push(absorber.id);

        if (declaredSelf.has(tid) && !cancelledSelf.has(tid)) {
          cancelledSelf.add(tid);
          log.push({
            tier: "absorbSelf", kind: "warn",
            text: target.name + " 的自爆被 " + absorber.name + " 吸走，原自爆取消。",
            playerId: target.id, targetId: absorber.id
          });
        }
        log.push({
          tier: "absorbSelf", kind: "absorb",
          text: absorber.name + " 接过了自爆。",
          playerId: absorber.id
        });
      });
    }

    /* ---------- 吸（改道）：把点 / 枪 / 火球改到吸的使用者身上 ---------- */
    const baseEvents = [];
    state.players.forEach(function (p) {
      if (!p.alive) return;
      const a = actionOf(p.id);
      if (!SINGLE_TARGET_ATTACKS.has(a.type)) return;
      const targetIds = a.dual && a.targets ? a.targets : (a.target ? [a.target] : []);
      targetIds.forEach(function (tid) {
        const t = getPlayer(state, tid);
        if (!t || !t.alive) return;
        baseEvents.push({
          attackerId: p.id,
          targetId: tid,
          type: a.type,
          damage: ACTIONS[a.type].damage,
          dual: !!a.dual,
          redirected: false,
          originalTargetId: tid
        });
      });
    });

    // 拦截条件看单体攻击声明的原目标。未抢走技能时，吸仍正常改道。
    const attackedTargets = new Set(baseEvents.map(event => event.targetId));
    const stolenSkillUsers = new Set();
    for (const edge of absorbEdges) {
      const skill = actionOf(edge.targetId).type;
      if (!STORABLE_SKILLS.has(skill) || attackedTargets.has(edge.targetId)) continue;
      const absorber = getPlayer(state, edge.absorberId);
      absorber.temporarySkill = skill;
      stolenSkillUsers.add(edge.targetId);
      log.push({
        tier: "absorbAttack", kind: "absorb", playerId: absorber.id, targetId: edge.targetId,
        text: absorber.name + " 获得临时「" + ACTIONS[skill].name + "」，可在后续回合免费使用一次。"
      });
    }
    for (const id of stolenSkillUsers) {
      const player = getPlayer(state, id);
      if (player.defense === "reflect") player.defense = null;
      log.push({
        tier: "absorbAttack", kind: "warn", playerId: id,
        text: player.name + " 的「" + ACTIONS[actionOf(id).type].name + "」被吸走，本回合取消。"
      });
    }

    const attackEvents = [];
    baseEvents.forEach(function (ev) {
      const absorbers = absorbEdges.filter(function (edge) {
        return edge.targetId === ev.targetId || edge.targetId === ev.attackerId;
      });
      if (!absorbers.length) {
        attackEvents.push(ev);
        return;
      }

      const attacker = getPlayer(state, ev.attackerId);
      const originalTarget = getPlayer(state, ev.targetId);
      const targetIsAbsorber = absorbers.some(function (edge) {
        return edge.absorberId === ev.targetId;
      });

      absorbers.forEach(function (edge) {
        const absorber = getPlayer(state, edge.absorberId);
        if (!absorber || !absorber.alive) return;
        const redirected = Object.assign({}, ev, {
          targetId: absorber.id,
          redirected: true,
          absorbedById: absorber.id,
          originalTargetId: ev.targetId
        });
        if (ev.type === "dian") redirected.damage = 12;
        attackEvents.push(redirected);

        const targetNote = ev.targetId !== ev.attackerId && ev.targetId !== absorber.id
          ? "（原目标 " + (originalTarget ? originalTarget.name : ev.targetId) + "）"
          : "";
        log.push({
          tier: "absorbAttack", kind: "absorb",
          text: absorber.name + " 吸走了 " + attacker.name + " 的" + ACTIONS[ev.type].name +
            targetNote + "，改为自己承受。",
          playerId: absorber.id, targetId: ev.attackerId
        });
      });

      if (!targetIsAbsorber && originalTarget && originalTarget.id !== ev.attackerId) {
        log.push({
          tier: "absorbAttack", kind: "block",
          text: originalTarget.name + " 免受这次" + ACTIONS[ev.type].name + "影响。",
          playerId: originalTarget.id
        });
      }
    });

    /* ---------- 自爆（相邻伤害 + 自伤） ---------- */
    damage = new Map();
    Array.from(selfSet).forEach(function (id) {
      const p = getPlayer(state, id);
      if (!p || !p.alive || cancelledSelf.has(id)) return;
      neighborsOf(state, id).forEach(function (nid) {
        const t = getPlayer(state, nid);
        if (!t || !t.alive) return;
        if (t.defense === "barrier") {
          log.push({
            tier: "selfdestruct", kind: "block",
            text: t.name + " 的「结界」完全抵御了自爆的相邻伤害。",
            playerId: t.id
          });
          return;
        }
        addDamage(damage, nid, 3);
      });
      addDamage(damage, id, Infinity);
      log.push({
        tier: "selfdestruct", kind: "attack",
        text: p.name + " 自爆！相邻玩家各受到 3 点伤害。",
        playerId: id
      });
    });
    commitDamage(state, damage, "selfdestruct", 4, log);


    /* ---------- 核弹 / 摄神 / 重锤 / 海啸 / 火球 / 枪 / 点 ---------- */
    function aoeFormOf(id) {
      const enemyCount = aliveStartIds.has(id) ? aliveStartIds.size - 1 : aliveStartIds.size;
      return enemyCount <= 1 ? "single" : "group";
    }
    const aoeActions = [];
    state.players.forEach(function (p) {
      if (!p.alive) return;
      const a = actionOf(p.id);
      if (AOE_ATTACKS.has(a.type) && !stolenSkillUsers.has(p.id)) {
        aoeActions.push({ attackerId: p.id, type: a.type });
      }
    });

    [
      { key: "nuke", types: ["nuke"], speed: 5, name: "核弹" },
      { key: "chui", types: ["sheshen", "chui"], speed: 7, name: "重锤 / 摄神" },
      { key: "haixiao", types: ["haixiao", "fireball"], speed: 9, name: "海啸 / 火球" },
      { key: "qiang", types: ["qiang", "taunt"], speed: 10, name: "枪" },
      { key: "dian", types: ["dian"], speed: 11, name: "点" }
    ].forEach(function (tier) {
      const tierDamage = new Map();
      // 本速度轮里的高级攻击 / 单体攻击
      const hope = tier.types.includes("sheshen") &&
        state.players.some(p => p.alive && p.defense === "xiwang");
      const aoeTierEvents = aoeActions.filter(function (ev) {
        if (!tier.types.includes(ev.type)) return false;
        if (!hope || ev.type !== "sheshen") return true;
        const caster = getPlayer(state, ev.attackerId);
        if (caster.alive) {
          caster.pendingFlaw += 1;
          log.push({
            tier: tier.key, kind: "block", playerId: caster.id,
            text: caster.name + " 的摄神遭到反噬，本回合沉默，获得后置 1 回合破绽。"
          });
        }
        return false;
      });
      const tierEvents = attackEvents.filter(function (ev) { return tier.types.indexOf(ev.type) >= 0; });
      const aoeSingleForm = aoeTierEvents.length > 0 &&
        aoeFormOf(aoeTierEvents[0].attackerId) === "single";

      // 同类型群体攻击互相抵消；不同类型（摄神/重锤、海啸/火球）只做部分抵消
      const groupByType = {};
      tier.types.forEach(function (type) {
        const ids = new Set();
        aoeTierEvents.forEach(function (ev) {
          if (ev.type !== type) return;
          const a = getPlayer(state, ev.attackerId);
          if (a && a.alive) ids.add(ev.attackerId);
        });
        if (ids.size >= 2) groupByType[type] = ids;
      });
      Object.keys(groupByType).forEach(function (type) {
        const names = Array.from(groupByType[type]).map(function (id) {
          const a = getPlayer(state, id);
          return a ? a.name : id;
        }).join("、");
        log.push({
          tier: type, kind: "block",
          text: names + " 的同速群体攻击相互抵消，对彼此不产生效果；但仍会命中其他在场玩家。"
        });
      });

      // 同速单体攻击：互相指向对方的两发攻击直接抵消
      const cancelledEvents = new Set();
      for (let i = 0; i < tierEvents.length; i++) {
        const e1 = tierEvents[i];
        if (cancelledEvents.has(e1)) continue;
        const a1 = getPlayer(state, e1.attackerId);
        if (!a1 || !a1.alive) continue;
        for (let j = i + 1; j < tierEvents.length; j++) {
          const e2 = tierEvents[j];
          if (cancelledEvents.has(e2)) continue;
          const a2 = getPlayer(state, e2.attackerId);
          if (!a2 || !a2.alive) continue;
          if (e1.attackerId === e2.targetId && e1.targetId === e2.attackerId) {
            if (e1.type !== e2.type && [e1.type, e2.type].includes("taunt")) {
              const gunner = e1.type === "qiang" ? a1 : a2;
              cancelledEvents.add(e1);
              cancelledEvents.add(e2);
              addDamage(tierDamage, gunner.id, 2);
              log.push({ tier: tier.key, kind: "attack", playerId: gunner.id, text: gunner.name + " 的枪遭遇嘲讽，受到 2 点伤害。" });
              break;
            }
            cancelledEvents.add(e1);
            cancelledEvents.add(e2);
            log.push({
              tier: tier.key, kind: "block",
              text: a1.name + " 与 " + a2.name + " 的同速攻击相互抵消。",
              playerId: a1.id, targetId: a2.id
            });
            break;
          }
        }
      }

      // 同速单体形式的高级攻击：双人局/只剩两人时，同类型的两发直接抵消
      const cancelledAoe = new Set();
      if (aoeSingleForm) {
        tier.types.forEach(function (type) {
          const evs = aoeTierEvents.filter(function (ev) {
            return ev.type === type;
          });
          if (evs.length >= 2 && groupByType[type]) {
            evs.forEach(function (ev) { cancelledAoe.add(ev); });
            const names = evs.map(function (ev) {
              const a = getPlayer(state, ev.attackerId);
              return a ? a.name : ev.attackerId;
            }).join("、");
            log.push({
              tier: tier.key, kind: "block",
              text: names + " 的同速攻击相互抵消。"
            });
          }
        });
      }

      /* --- 全体攻击：核弹 / 摄神 / 重锤 / 海啸 --- */
      aoeTierEvents.forEach(function (ev) {
        if (cancelledAoe.has(ev)) return;
        const attacker = getPlayer(state, ev.attackerId);
        if (!attacker || !attacker.alive) {
          if (attacker) {
            log.push({
              tier: tier.key, kind: "warn",
              text: attacker.name + " 已经倒下，" + tier.name + "没有发出。",
              playerId: attacker.id
            });
          }
          return;
        }

        const isSheshen = ev.type === "sheshen";
        const isChui = ev.type === "chui";
        const isHaixiao = ev.type === "haixiao";
        const isNuke = ev.type === "nuke";
        const actionDef = ACTIONS[ev.type];
        const singleForm = aoeFormOf(attacker.id) === "single";
        const baseDmg = singleForm ? actionDef.damageSingle : actionDef.damageGroup;

        state.players.forEach(function (target) {
          if (!target.alive || target.id === attacker.id) return;

          // 同类型群体攻击对彼此不产生效果
          if (groupByType[ev.type] && groupByType[ev.type].has(target.id)) {
            log.push({
              tier: tier.key, kind: "block",
              text: target.name + " 与 " + attacker.name + " 的同类型群体攻击相互抵消。",
              playerId: target.id
            });
            return;
          }

          // 结界：无敌
          if (target.defense === "barrier") {
            log.push({
              tier: tier.key, kind: "block",
              text: target.name + " 的「结界」完全抵御了 " + attacker.name + " 的" + tier.name + "。",
              playerId: target.id
            });
            return;
          }

          // 封闭：每次抵挡精神攻击获得 1 攒。
          if (MENTAL_ATTACKS.has(ev.type) && target.defense === "closure") {
            const gained = gainZan(state, target, 1);
            log.push({
              tier: tier.key, kind: "block",
              text: target.name + " 的「封闭」抵御了" + tier.name + "，并获得 " + gained + " 个攒。",
              playerId: target.id
            });
            return;
          }

          let dmg = baseDmg;
          let partialText = "";

          if (isSheshen) {
            // 与重锤同速：相遇时摄神使用者不受重锤伤害，重锤使用者只受 4 点
            const chuiAttacker = aoeTierEvents.some(function (e) {
              return e.type === "chui" && e.attackerId === target.id;
            });
            if (chuiAttacker) {
              dmg = 4;
              partialText = "（与重锤部分抵消，仅受 4 点）";
            }
          }

          if (isChui) {
            const sheshenAttacker = aoeTierEvents.some(function (e) {
              return e.type === "sheshen" && e.attackerId === target.id;
            });
            if (sheshenAttacker) {
              log.push({
                tier: tier.key, kind: "block",
                text: target.name + " 的摄神与重锤部分抵消，重锤没有造成伤害。",
                playerId: target.id
              });
              return;
            }
            if (target.defense === "gaofang" || target.defense === "dodge") {
              log.push({
                tier: tier.key, kind: "block",
                text: target.name + " 的「" + ACTIONS[target.defense].name + "」完全抵御了重锤。",
                playerId: target.id
              });
              return;
            }
            if (target.defense === "reflect") {
              addDamage(tierDamage, attacker.id, baseDmg);
              addDamage(tierDamage, target.id, Infinity);
              log.push({
                tier: tier.key, kind: "reflect",
                text: target.name + " 反弹了重锤，" + attacker.name + " 受到 " + baseDmg + " 点伤害；反弹者依然死亡。",
                playerId: target.id
              });
              return;
            }
          }

          if (isNuke) {
            if (target.defense === "dodge") {
              log.push({
                tier: tier.key, kind: "block",
                text: target.name + " 的「遁地」完全抵御了核弹。",
                playerId: target.id
              });
              return;
            }
            if (target.defense === "reflect") {
              addDamage(tierDamage, attacker.id, baseDmg);
              addDamage(tierDamage, target.id, Infinity);
              log.push({
                tier: tier.key, kind: "reflect",
                text: target.name + " 反弹了核弹，" + attacker.name + " 受到 " + baseDmg + " 点伤害；反弹者依然死亡。",
                playerId: target.id
              });
              return;
            }
          }

          if (isHaixiao) {
            if (ZAN_TYPES.has(actionOf(target.id).type)) {
              log.push({
                tier: tier.key, kind: "block",
                text: target.name + " 使用攒类，完全抵御了 " + attacker.name + " 的海啸。",
                playerId: target.id
              });
              return;
            }
            const fireballAtMe = tierEvents.some(function (f) {
              return f.type === "fireball" && f.attackerId === target.id && f.targetId === attacker.id;
            });
            if (fireballAtMe) {
              dmg = 3;
              partialText = "（与火球部分抵消，仅受 3 点）";
            }
          }

          addDamage(tierDamage, target.id, dmg);
          log.push({
            tier: tier.key, kind: "attack",
            text: attacker.name + " 的" + tier.name + "（" + (singleForm ? "单体" : "群体") + "）命中 " +
              target.name + "，造成 " + dmg + " 点伤害。" + partialText,
            playerId: attacker.id, targetId: target.id
          });

        });
      });

      /* --- 单体攻击：火球 / 枪 / 点（含吸改道） --- */
      attackEvents.forEach(function (ev) {
        if (tier.types.indexOf(ev.type) < 0) return;
        if (cancelledEvents.has(ev)) return;
        const attacker = getPlayer(state, ev.attackerId);
        const target = getPlayer(state, ev.targetId);

        if (!attacker || !attacker.alive) {
          if (attacker && attacker.alive === false) {
            log.push({
              tier: tier.key, kind: "warn",
              text: attacker.name + " 已经倒下，" + tier.name + "没有发出。",
              playerId: attacker.id
            });
          }
          return;
        }
        if (!target || !target.alive) {
          log.push({
            tier: tier.key, kind: "warn",
            text: tier.name + "的目标已经倒下，攻击落空。",
            playerId: ev.attackerId
          });
          return;
        }

        // 结界：无敌
        if (target.defense === "barrier") {
          log.push({
            tier: tier.key, kind: "block",
            text: target.name + " 的「结界」完全抵御了 " + attacker.name + " 的" + tier.name + "。",
            playerId: target.id
          });
          return;
        }

        if (ev.type === "taunt") {
          if (target.defense === "closure") gainZan(state, target, 1);
          const blocked = target.defense === "closure" || target.defense === "flash" ||
            ZAN_TYPES.has(actionOf(target.id).type);
          if (!blocked) addDamage(tierDamage, target.id, ev.damage);
          log.push({ tier: tier.key, kind: blocked ? "block" : "attack", playerId: target.id,
            text: target.name + (blocked ? " 挡下了嘲讽。" : " 被嘲讽命中。") });
          return;
        }

        // 海啸与火球同速：火球指向海啸使用者时，火球不造成伤害
        if (ev.type === "fireball" && aoeTierEvents.some(function (e) {
          return e.type === "haixiao" && e.attackerId === target.id;
        })) {
          log.push({
            tier: tier.key, kind: "block",
            text: target.name + " 的海啸与火球部分抵消，火球没有造成伤害。",
            playerId: target.id
          });
          return;
        }

        // 被吸走的点：反噬 12，防御不生效
        if (ev.redirected && ev.type === "dian") {
          addDamage(tierDamage, target.id, 12);
          log.push({
            tier: tier.key, kind: "absorb",
            text: "被吸走的点反噬 " + target.name + "，造成 12 点伤害。",
            playerId: target.id
          });
          return;
        }

        const def = target.defense;
        if (def === "defense" || def === "dodge" || def === "flash") {
          log.push({
            tier: tier.key, kind: "block",
            text: target.name + " 的「" + ACTIONS[def].name + "」挡下了 " + attacker.name + " 的" + tier.name + "。",
            playerId: target.id
          });
          return;
        }

        if (def === "reflect") {
          if (ev.type === "qiang") {
            addDamage(tierDamage, attacker.id, 6);
            log.push({
              tier: tier.key, kind: "reflect",
              text: target.name + " 反弹了枪，" + attacker.name + " 受到 6 点伤害。",
              playerId: target.id
            });
            return;
          }
          if (ev.type === "fireball") {
            addDamage(tierDamage, target.id, 3);
            addDamage(tierDamage, attacker.id, 9);
            log.push({
              tier: tier.key, kind: "reflect",
              text: target.name + " 部分反弹火球：自己受 3 点，" + attacker.name + " 受 9 点。",
              playerId: target.id
            });
            return;
          }
        }

        addDamage(tierDamage, target.id, ev.damage);
        log.push({
          tier: tier.key, kind: "attack",
          text: attacker.name + " 的" + tier.name + "命中 " + target.name + "。",
          playerId: attacker.id, targetId: target.id
        });
      });

      commitDamage(state, tierDamage, tier.key, tier.speed, log);

    });

    /* ---------- 吸（攒） ---------- */
    for (const buyer of alivePlayers(state)) {
      if (actionOf(buyer.id).type !== "buyFist") continue;
      const recipients = absorbEdges.filter(edge => edge.targetId === buyer.id)
        .map(edge => getPlayer(state, edge.absorberId)).filter(p => p.alive);
      const secondFistDamage = new Map();
      for (const p of recipients) {
        p.fistsReceived = (p.fistsReceived || 0) + 1;
        if (p.fistsReceived >= 2) {
          addDamage(secondFistDamage, p.id, Infinity);
          log.push({ tier: "absorbZan", kind: "warn", playerId: p.id,
            text: p.name + " 吸到整局第二拳，受到无限伤害。" });
        } else {
          p.hasFist = true;
          log.push({ tier: "absorbZan", kind: "buff", playerId: p.id, text: p.name + " 获得一拳。" });
        }
      }
      commitDamage(state, secondFistDamage, "absorbZan", 12, log);
      // 吸取者在分配中死亡时，吸取失效。
      if (recipients.some(p => p.alive)) continue;
      buyer.fistsReceived = (buyer.fistsReceived || 0) + 1;
      buyer.hasFist = true;
      log.push({ tier: "absorbZan", kind: "buff", playerId: buyer.id,
        text: buyer.name + " 获得一拳。" });
    }
    const zanBuckets = new Map();
    absorbEdges.forEach(function (edge) {
      const target = getPlayer(state, edge.targetId);
      const absorber = getPlayer(state, edge.absorberId);
      if (!target || !absorber || !target.alive || !absorber.alive) return;
      const act = actionOf(target.id);
      if (!ZAN_TYPES.has(act.type)) return;
      if (!zanBuckets.has(target.id)) zanBuckets.set(target.id, []);
      zanBuckets.get(target.id).push(absorber.id);
    });

    const cancelledZan = new Set();
    zanBuckets.forEach(function (absorberIds, targetId) {
      const target = getPlayer(state, targetId);
      const act = actionOf(targetId);
      const unique = absorberIds.filter(function (id, i, arr) {
        return arr.indexOf(id) === i;
      });
      const valid = unique.filter(function (id) {
        const a = getPlayer(state, id);
        return a && a.alive;
      });
      if (!valid.length) return;
      cancelledZan.add(targetId);

      // 负面效果（破绽）仍由原使用者承担：吸的人获得资源，但不受破绽。
      if (act.type === "zanInf") {
        valid.forEach(function (id) {
          const a = getPlayer(state, id);
          a.infinity = true;
          log.push({
            tier: "absorbZan", kind: "buff",
            text: a.name + " 吸走了无限攒，获得无限攒（不受破绽）。",
            playerId: a.id
          });
        });
        target.pendingFlaw += 3;
        log.push({
          tier: "absorbZan", kind: "warn",
          text: target.name + " 的无限攒被吸走，但后置 3 回合破绽仍由自己承担。",
          playerId: target.id
        });
        return;
      }

      const amount = act.type === "zan10" ? 10 : 1;
      const share = Math.ceil(amount / valid.length);
      valid.forEach(function (id) {
        const a = getPlayer(state, id);
        const gained = gainZan(state, a, share);
        log.push({
          tier: "absorbZan", kind: "buff",
          text: a.name + " 吸走了 " + target.name + " 的" + ACTIONS[act.type].name + "，获得 " + gained + " 个攒。",
          playerId: a.id
        });
      });
      if (act.type === "zan10") {
        target.pendingFlaw += 1;
        log.push({
          tier: "absorbZan", kind: "warn",
          text: target.name + " 的" + ACTIONS[act.type].name + "被吸走，但后置 1 回合破绽仍由自己承担。",
          playerId: target.id
        });
      } else {
        log.push({
          tier: "absorbZan", kind: "warn",
          text: target.name + " 的" + ACTIONS[act.type].name + "被吸走。",
          playerId: target.id
        });
      }
    });

    /* ---------- 攒 / 十攒 / 无限攒 ---------- */
    state.players.forEach(function (p) {
      if (!p.alive) return;
      const a = actionOf(p.id);
      if (cancelledZan.has(p.id)) return;

      if (a.type === "zan") {
        const gained = gainZan(state, p, 1);
        log.push({
          tier: "zan", kind: "buff",
          text: p.name + " 获得 " + gained + " 个攒，共 " + p.zan + " 个。",
          playerId: p.id
        });
      } else if (a.type === "zan10") {
        const gained = gainZan(state, p, 10);
        p.pendingFlaw += 1;
        log.push({
          tier: "zan", kind: "buff",
          text: p.name + " 获得 " + gained + " 个攒，共 " + p.zan + " 个；下回合破绽。",
          playerId: p.id
        });
      } else if (a.type === "zanInf") {
        p.infinity = true;
        p.pendingFlaw += 3;
        log.push({
          tier: "zan", kind: "buff",
          text: p.name + " 获得无限攒；之后 3 回合破绽。",
          playerId: p.id
        });
      }
    });

    /* ---------- 回合结束 ---------- */
    state.players.forEach(function (p) {
      if (p.flaw > 0) p.flaw -= 1;
      p.defense = null;
    });

    const lastRound = {
      round: round,
      actions: state.players.map(function (p, i) {
        const a = actions[i];
        return {
          playerId: p.id,
          type: a.type,
          name: (a.fromTemporary ? "临时" : "") + ACTIONS[a.type].name,
          category: ACTIONS[a.type].category,
          target: a.target,
          targets: a.targets,
          dual: a.dual,
          cost: a.cost,
          aliveAtStart: aliveStartIds.has(p.id),
          aoeForm: AOE_ATTACKS.has(a.type) ? aoeFormOf(p.id) : null
        };
      }),
      log: log
    };
    state.lastRound = lastRound;
    state.history.push(lastRound);

    const alive = alivePlayers(state);
    if (alive.length <= 1) {
      state.phase = "gameover";
      state.ranking = computeRanking(state);
      state.winner = determineWinner(state);
    } else if (round >= MAX_ROUNDS) {
      state.phase = "gameover";
      state.ranking = computeRanking(state);
      state.winner = determineWinner(state);
      log.push({
        tier: "zan", kind: "warn",
        text: "已结算第 " + MAX_ROUNDS + " 回合，存活玩家先比较血量，血量相同再比较攒数，两项相同则并列。"
      });
    } else {
      state.phase = "resolved";
      state.ranking = [];
      state.winner = null;
    }

    return { ok: true, log: log, state: state };
  }

  return {
    VERSION: VERSION,
    MAX_HP: MAX_HP,
    MAX_ROUNDS: MAX_ROUNDS,
    maxZan: maxZan,
    ACTIONS: ACTIONS,
    ACTION_LIST: ACTION_LIST,
    ACTION_IDS: ACTION_IDS,
    UI_ORDER: UI_ORDER,
    ACTION_GROUPS: ACTION_GROUPS,
    MENTAL_ATTACKS: MENTAL_ATTACKS,
    DEBUFF_ATTACKS: DEBUFF_ATTACKS,
    allowedInRuleset: allowedInRuleset,
    SPEED_TIERS: SPEED_TIERS,
    createGame: createGame,
    beginRound: beginRound,
    cloneState: cloneState,
    getLegalActions: getLegalActions,
    resolveRound: resolveRound,
    getPlayer: getPlayer,
    neighborsOf: neighborsOf,
    computeRanking: computeRanking
  };
});
