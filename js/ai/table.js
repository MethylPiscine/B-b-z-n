/* 双人 CFR。v1 数组只用于标准模式，v2 每种规则独立加载。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../engine.js"));
    module.exports.createTable = () => factory(require("../engine.js"));
  } else {
    root.BoBoZanAI = root.BoBoZanAI || {};
    root.BoBoZanAI.table = factory(root.BoBoZan);
  }
})(globalThis, function (Engine) {
  "use strict";

  const fields = "hp,zan,flaw,pendingFlaw,infinity,hasFist,fistsReceived,charged";
  const temporarySkills = [null, "haixiao", "reflect"];
  const modes = ["standard", "melee"];
  const tables = new Map();
  let temperature = 1;

  function setTemperature(value) {
    if (!Number.isFinite(value) || value < 1 || value > 3) {
      throw new RangeError("出招温度范围为 1.0 至 3.0");
    }
    temperature = value;
  }
  const filenames = { standard: "cfr_strategy_full.json", melee: "cfr_strategy_melee.json" };

  function playerKey(p, round) {
    return [Math.min(6, p.hp), p.zan, Math.min(5, p.flaw || 0),
      p.pendingFlaw || 0, Number(!!p.infinity), Number(!!p.hasFist),
      Number(!!p.fistsReceived), Number(!!p.hasFist && p.chargedRound === round - 1)];
  }

  function stateKey(state, seat) {
    const mine = state.players[seat], theirs = state.players[1-seat];
    const key = playerKey(mine, state.round).concat(playerKey(theirs, state.round));
    if (state.ruleset !== "melee") {
      for (const player of [mine, theirs]) key.push(Math.max(0, temporarySkills.indexOf(player.temporarySkill)));
    }
    return key;
  }

  // 保留旧版公开接口的十维键。
  function keyOf(state, id) {
    state = duel(state);
    if (!state) return null;
    const seat = state.players.findIndex(p => p.id === id);
    if (seat < 0 || state.players.length !== 2) return null;
    const key = stateKey(state, seat);
    return key.slice(0, 5).concat(key.slice(8, 13)).join(",");
  }

  // 仅投影存活座位，保留原玩家 ID、当前回合及规则上限。
  function duel(state) {
    const players = state?.players?.filter(p => p.alive);
    return players?.length === 2 ? {...state,players} : null;
  }

  function metadata(ruleset) {
    const rulesVersion = Engine.RULES_VERSION;
    const format = ruleset === "standard" ? fields + ",temporarySelf,temporaryOpponent" : fields;
    return { version: 2, rulesVersion, ruleset, fields: format, maxRounds: Engine.MAX_ROUNDS, maxZan: Engine.maxZan(ruleset) };
  }

  function restore(key, ruleset) {
    const state = Engine.createGame({ ruleset });
    state.players.forEach((p, i) => {
      const [hp, zan, flaw, pendingFlaw, inf, held, received, charged] = key.slice(i * 8);
      Object.assign(p, { hp, zan, flaw, pendingFlaw, infinity: !!inf, hasFist: !!held,
        fistsReceived: received, chargedRound: charged ? state.round - 1 : null,
        temporarySkill: ruleset === "melee" ? null : temporarySkills[key[16 + i]] ?? null });
    });
    return state;
  }

  function validateKey(key, mode, legacy = false, cap = Engine.maxZan(mode)) {
    const width = legacy ? 5 : 8;
    const keyWidth = width * 2 + (!legacy && mode === "standard" ? 2 : 0);
    if (!Array.isArray(key) || key.length !== keyWidth ||
        !key.every(n => Number.isSafeInteger(n) && n >= 0)) {
      throw new Error("key 应为 " + keyWidth + " 个非负整数");
    }
    if (keyWidth === 18 && key.slice(16).some(n => n >= temporarySkills.length)) throw new Error("临时槽状态错误");
    for (const j of [0, width]) {
      const [hp, zan, flaw, pending, inf, held, received, charged] = key.slice(j);
      if (!hp || hp > 6 || zan > cap || flaw > 5 || inf > 1 ||
          (mode === "melee" && (inf || flaw || pending))) throw new Error("角色状态超出规则范围");
      if (!legacy && (received > 1 || held > received || charged > held)) throw new Error("持拳或蓄力状态矛盾");
    }
  }

  // 上一版只调整了判定先后，状态键和动作顺序一致。兼容仅限读取。
  function acceptsRules(version) {
    return version===Engine.RULES_VERSION ||
      (Engine.RULES_VERSION==="2026-12-14" && version==="2026-12-13");
  }
  function previousRules(mode) {
    const version=tables.get(mode)?.rulesVersion;
    return version && version!==Engine.RULES_VERSION ? version : null;
  }

  function checkMode(data, expectedMode) {
    const legacy = Array.isArray(data);
    const mode = legacy ? "standard" : data?.ruleset;
    if (!modes.includes(mode) || (expectedMode && expectedMode !== mode)) throw new Error("策略表与对局模式不匹配");
    const timed = data.version === 3;
    const { fields: format } = metadata(mode);
    if (!legacy && !(data.version === 2 && acceptsRules(data.rulesVersion) && data.fields === format) &&
        !(timed && acceptsRules(data.rulesVersion) && data.fields === format + ",remaining" &&
          data.maxRounds === Engine.MAX_ROUNDS && data.maxZan === Engine.maxZan(mode))) {
      throw new Error("策略版本或状态键格式不兼容");
    }
    return mode;
  }

  function prepareImport(mode, legacy) {
    const stateWidth = mode === "standard" ? 18 : 16;
    let timed, highest = 0;
    const next = new Map();
    const lengths = new Map();
    function add(entry) {
      const { key, avg } = entry || {};
      try {
        const layered = !legacy && key?.length === stateWidth + 1;
        timed ??= layered;
        if (timed !== layered || (timed && (!Number.isInteger(key[stateWidth]) || key[stateWidth]<1 || key[stateWidth]>Engine.MAX_ROUNDS)))
          throw new Error("剩余回合错误");
        const stateKey = layered ? key.slice(0, stateWidth) : key;
        validateKey(stateKey, mode, legacy, layered ? Engine.maxZan(mode) : 25);
        highest = Math.max(highest,key[1],key[legacy ? 6 : 9]);
        const signature = key.slice(1, legacy ? 5 : 8).concat(stateWidth === 18 && !legacy ? key[16] : 0).join(",");
        if (!lengths.has(signature)) {
          const state = restore(legacy ? [...key.slice(0,5),0,0,0,...key.slice(5),0,0,0] : stateKey, mode);
          const options = Engine.getLegalActions(state, "p1");
          const sizes = [options.length];
          if (legacy) sizes.push(options.filter(o => !["taunt","buyFist"].includes(o.type)).length);
          lengths.set(signature, sizes);
        }
        if (!Array.isArray(avg) || !lengths.get(signature).includes(avg.length)) throw new Error("avg 长度与合法动作数不符");
        if (!avg.every(x => Number.isFinite(x) && x >= 0 && x <= 1) ||
            Math.abs(avg.reduce((a,b) => a+b, 0) - 1) > 0.00001) throw new Error("avg 应为总和为 1 的概率");
        const id = key.join(",");
        if (next.has(id)) throw new Error("状态 key 重复");
        next.set(id, avg);
      } catch (error) {
        throw new Error("第 " + (next.size+1) + " 条：" + error.message);
      }
    }
    function commit(data) {
      if (next.size && timed !== (data.version === 3)) throw new Error("回合与策略版本不匹配");
      const cap = legacy ? 20 : Engine.maxZan(mode);
      if (highest > cap) throw new Error("角色状态超出规则范围");
      if (!next.size) throw new Error("需要非空策略条目数组");
      tables.set(mode, { legacy, timed, rows: next, rulesVersion:data.rulesVersion });
      if (previousRules(mode)) console.warn("[CFR]",mode,"沿用旧策略表",data.rulesVersion,"。当前自爆先于出拳，请重训。");
      return next.size;
    }
    return { add, commit };
  }

  function importEntries(data, expectedMode,source) {
    const mode = checkMode(data, expectedMode);
    const legacy = Array.isArray(data);
    const entries = legacy ? data : data.entries;
    if (!Array.isArray(entries)) throw new Error("需要策略条目数组");
    const pending = prepareImport(mode, legacy);
    entries.forEach(pending.add);
    const count=pending.commit(data);
    tables.get(mode).source=source;
    return count;
  }

  // 分块读入本地文件。仅在条目数组的顶层逗号处切分，字符串和嵌套数组可跨块。
  async function importFile(file, mode, progress = () => {}) {
    const chunkSize = 1024 * 1024;
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let pending, header = "", tail = "", partial = "";
    let quoted = false, escaped = false, depth = 0, ended = false;
    const invalid = () => { throw new Error("无法解析策略表 JSON，请检查文件是否完整"); };
    function parse(text) {
      try { return JSON.parse(text); } catch { invalid(); }
    }
    if (file.size <= chunkSize) {
      const data = parse(decoder.decode(await file.arrayBuffer()));
      progress(1);
      return importEntries(data, mode,file.name);
    }
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      const end = Math.min(offset + chunkSize, file.size);
      const bytes = await file.slice(offset,end).arrayBuffer();
      let text = decoder.decode(bytes, { stream: end < file.size });
      progress(end / file.size);
      if (!pending) {
        header += text;
        const match = /^\s*\[|"entries"\s*:\s*\[/.exec(header);
        if (!match) {
          if (header.length > chunkSize) invalid();
          continue;
        }
        const start = match.index + match[0].length;
        text = header.slice(start);
        header = header.slice(0,start);
        const legacy = header.trim() === "[";
        if (legacy) checkMode([], mode);
        else {
          const prefix = parse(header + "]}");
          if (!Array.isArray(prefix.entries)) invalid();
          if (prefix.ruleset && prefix.ruleset !== mode) throw new Error("策略表与对局模式不匹配");
        }
        pending = prepareImport(mode, legacy);
      }
      if (ended) {
        tail += text;
        if (tail.length > chunkSize) invalid();
        continue;
      }
      let split = -1;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') quoted = false;
        } else if (ch === '"') quoted = true;
        else if (ch === "[" || ch === "{") depth++;
        else if (ch === "]" && depth === 0) {
          ended = true;
          split = i;
          tail = text.slice(i);
          break;
        } else if (ch === "]" || ch === "}") depth--;
        else if (ch === "," && depth === 0) split = i;
      }
      if (split >= 0) {
        const batch = partial + text.slice(0,split);
        if (!batch.trim()) invalid();
        parse("[" + batch + "]").forEach(pending.add);
        partial = ended ? "" : text.slice(split+1);
      } else {
        partial += text;
        if (partial.length > chunkSize * 2) invalid();
      }
    }
    if (!ended) invalid();
    const envelope = parse(header + tail);
    if (!Array.isArray(envelope) && !Array.isArray(envelope?.entries)) invalid();
    checkMode(envelope, mode);
    const count=pending.commit(envelope);
    tables.get(mode).source=file.name;
    return count;
  }

  function loadEntries(entries) {
    if (!Array.isArray(entries)) return importEntries(entries);
    const rows = new Map();
    for (const item of entries) {
      if (item?.key && item.avg?.length) rows.set(item.key.join(","), item.avg);
    }
    tables.set("standard", { legacy: true, rows });
    return rows.size;
  }

  function size(mode = "standard") { return tables.get(mode)?.rows.size || 0; }
  function isReady(mode) { return size(mode) > 0; }

  function overridePath(mode) {
    return mode === "melee" ? process.env.BOBOZAN_CFR_MELEE_TABLE : process.env.BOBOZAN_CFR_TABLE;
  }

  // 联机服务启动时分块校验，避免首个双人残局同步解析大文件。
  async function preloadServer(mode) {
    const fs = require("node:fs/promises");
    const path = require("node:path");
    const root = path.join(__dirname,"../../training");
    const release = mode==="melee" ? "dp_lp_melee.json" : "cfr_standard(1e3,1e5,7).json";
    const override = overridePath(mode);
    const files = override ? [override] : [
      path.join(root,"outputs/releases",release),path.join(root,"models",filenames[mode])
    ];
    for (const file of files) {
      let handle;
      try {
        handle = await fs.open(file,"r");
        const {size} = await handle.stat();
        const read = async (start,end) => {
          const bytes = new Uint8Array(end-start);
          let offset = 0;
          while (offset < bytes.length) {
            const {bytesRead} = await handle.read(bytes,offset,bytes.length-offset,start+offset);
            if (!bytesRead) throw new Error("策略文件读取不完整");
            offset += bytesRead;
          }
          return bytes.buffer;
        };
        const name = path.basename(file);
        const count = await importFile({size,name,arrayBuffer:()=>read(0,size),
          slice:(a,b)=>({arrayBuffer:()=>read(a,b)})},mode);
        console.info("[CFR]",mode,name,count,"条");
        return true;
      } catch (error) {
        console.warn("[CFR]",mode,file,error.message);
      } finally {
        if (handle) await handle.close();
      }
    }
    if (!tables.has(mode)) tables.set(mode,{rows:new Map()});
    return false;
  }

  function ensureLoaded(mode = "standard") {
    if (!tables.has(mode) && typeof module === "object" && module.exports) {
      const fs = require("node:fs");
      const path = require("node:path");
      const override = overridePath(mode);
      try {
        const file = override || path.join(__dirname, "../../training/models", filenames[mode]);
        importEntries(JSON.parse(fs.readFileSync(file, "utf8")), mode, path.basename(file));
      } catch (error) {
        tables.set(mode, { rows: new Map() });
        console.warn("[CFR]", error.message);
      }
    }
    return isReady(mode);
  }

  async function loadFromUrl(url, mode = "standard") {
    const previous = tables.get(mode);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = await response.json();
      if (tables.get(mode) !== previous) return false;
      importEntries(data, mode,String(url).split("/").pop());
      if (typeof document!=="undefined") document.dispatchEvent(new Event("bobozan:tableloaded"));
      return true;
    } catch (error) {
      console.warn("[CFR]", error.message);
      return false;
    }
  }

  function lookup(state, id, report) {
    const miss=reason=>{if(report) report.reason=reason;return null;};
    state = duel(state);
    if (!state) return miss("策略表需要恰好两名存活玩家");
    if(state.phase!=="choosing") return miss("当前不在选招阶段");
    // Published strategies model default blood and silence settings only.
    if (state.players.some(p => p.hp > Engine.MAX_HP ||
      (p.silenceThreshold ?? Engine.DEFAULT_SILENCE_THRESHOLD) !== Engine.DEFAULT_SILENCE_THRESHOLD)) return miss("当前生命超出训练范围或沉默阈值非默认");
    const mode = state.ruleset || "standard";
    if ((state.maxRounds ?? Engine.MAX_ROUNDS) !== Engine.MAX_ROUNDS ||
        Engine.zanLimit(state) !== Engine.maxZan(mode)) return miss("回合或攒上限与训练规则不同");
    const seat = state.players.findIndex(p => p.id === id);
    if (seat < 0) return miss("查询座位未存活");
    if (!ensureLoaded(mode)) return miss("当前模式尚未加载策略表");
    if(report) report.source=tables.get(mode).source || "已载入的策略表";
    const { legacy, rows, timed } = tables.get(mode);
    if (legacy && state.players.some(p => p.fistsReceived || p.hasFist || p.temporarySkill)) return miss("旧表未记录一拳或背包");
    const key = stateKey(state, seat);
    if (timed) key.push(Engine.MAX_ROUNDS + 1 - state.round);
    const probs = rows.get(legacy ? keyOf(state, id) : key.join(","));
    if (!probs) return miss("表中没有当前局面");
    let options = Engine.getLegalActions(state, id);
    if (legacy && options.length !== probs.length) options = options.filter(o => !["buyFist","taunt"].includes(o.type));
    if (!options.length || options.length !== probs.length) return miss("策略列与合法技能不匹配");
    return { options, probs };
  }

  function distribution(state,id,temp=temperature,report) {
    const hit=lookup(state,id,report);
    if(!hit) return null;
    const probs=temp===1?hit.probs:hit.probs.map(p=>Math.pow(p,1/temp));
    const total = probs.reduce((sum,x) => sum + Math.max(0,x), 0);
    if (!(total > 0)) {
      if(report) report.reason="本行没有有效权重";
      return null;
    }
    return {options:hit.options,raw:hit.probs,probs,total};
  }
  function choose(state, id, rng = Math.random) {
    const dist=distribution(state,id);
    if(!dist) return null;
    const {options,probs,total}=dist;
    let roll = rng() * total;
    for (let i = 0; i < probs.length; i++) {
      roll -= Math.max(0, probs[i]);
      if (roll < 0) return toAction(options[i], state, id);
    }
    return null;
  }

  function best(state, id) {
    const hit = lookup(state, id);
    if (!hit) return null;
    return toAction(hit.options[hit.probs.indexOf(Math.max(...hit.probs))], state, id);
  }

  function toAction(option, state, id) {
    const action = { type: option.type };
    if (option.needsTarget) action.target = state.players.find(p => p.alive && p.id !== id).id;
    return action;
  }

  if (typeof window !== "undefined" && typeof fetch === "function") {
    loadFromUrl(window.BOBOZAN_CFR_URL || "training/models/" + filenames.standard);
    loadFromUrl(window.BOBOZAN_CFR_MELEE_URL || "training/models/" + filenames.melee, "melee");
  }
  return { name: "table", metadata, acceptsRules, previousRules, filenames, restore, validateKey, stateKey, keyOf, lookup, distribution,
    loadEntries, importEntries, importFile, loadFromUrl, ensureLoaded, preloadServer, setTemperature, choose, best, isReady, size };
});
