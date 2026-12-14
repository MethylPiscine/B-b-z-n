/*
 * 波波攒 · 联机房间逻辑（与 WebSocket 层解耦，可单测）
 *
 * 协议（socketId → 发送 JSON）：
 *   handle(socketId, message)  处理客户端消息
 *   onDisconnect(socketId)     断线处理
 *
 * 房间模型：
 *   房主建房 → 通过 add_slot 添加“机器 / 玩家”空位（最多 4 个座位）
 *   → 玩家用房间号 join，自动坐进第一个空“玩家”位
 *   → 房主 start，服务端权威结算；机器座位由服务端 AI 控制。
 */
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const Engine = require("../engine.js");
const Files = require("../game-files.js");
const AI = require("../ai.js");
const Personality = require("../ai/personality.js");
const Names = require("../data/names.js");

// 2 人局使用训练策略表；3 人以上或状态未覆盖时自动回退。
AI.setLevel("table");

const MAX_SLOTS = 8;
const ROUND_TIMEOUT_MS = 90 * 1000;
const FALLBACK_AI_NAMES = ["电脑A", "电脑B", "电脑C", "电脑D", "电脑E", "电脑F", "电脑G", "电脑H"];

function newToken() {
  return crypto.randomBytes(16).toString("hex");
}

function createRoomSystem(send, options) {
  options = options || {};
  const saveDir = options.saveDir || path.join(__dirname, "..", "..", "saves");
  const rooms = new Map();    // code -> room
  const bySocket = new Map(); // socketId -> { code, seat }

  function roomOf(socketId) {
    const info = bySocket.get(socketId);
    return info ? rooms.get(info.code) || null : null;
  }

  function makeCode() {
    const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    let code;
    do {
      code = "";
      for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
    } while (rooms.has(code));
    return code;
  }

  function nextAIName(room) {
    const used = new Set(room.slots.map(function (s) { return s.name; }));
    const picked = Names.randomName(used, Math.random);
    if (picked) return picked;
    for (let i = 0; i < FALLBACK_AI_NAMES.length; i++) {
      if (!used.has(FALLBACK_AI_NAMES[i])) return FALLBACK_AI_NAMES[i];
    }
    return "电脑" + (room.slots.length + 1);
  }

  function renumber(room) {
    room.slots.forEach(function (slot, index) {
      slot.seat = index;
      if (slot.type === "player" && !slot.taken) {
        slot.name = "玩家 " + (index + 1);
      }
      if (slot.socketId) {
        bySocket.set(slot.socketId, { code: room.code, seat: index });
      }
    });
  }

  function sendTo(socketId, obj) {
    send(socketId, obj);
  }

  function broadcast(room, obj) {
    room.socketIds.forEach(function (socketId) {
      sendTo(socketId, obj);
    });
  }

  /* 需要出招的座位：真人玩家 + 管理员控制位（机器由 AI 自动出招） */
  function slotPlayers(room) {
    return room.slots.filter(function (s) {
      return s.type === "player" || s.type === "manager";
    });
  }

  function clonePlayers(players) {
    return JSON.parse(JSON.stringify(players || []));
  }

  function roleOfSlot(slot) {
    if (!slot) return "player";
    if (slot.type === "manager") return "manager";
    if (slot.type === "ai") return "machine";
    return "player";
  }

  /* 仍然在线且存活的人类座位数；掉线/阵亡的人类由 AI 或不行动托管，不阻塞结算 */
  function humanSeats(room) {
    return slotPlayers(room).filter(function (s) {
      if (s.connected === false) return false;
      if (room.state && room.state.players[s.seat]) return room.state.players[s.seat].alive;
      return true;
    }).length;
  }

  function slotName(room, seat) {
    return room.slots[seat] ? room.slots[seat].name : "?" + seat;
  }

  function playersPayload(room) {
    const st = room.state;
    return st.players.map(function (p, i) {
      const slot = room.slots[i];
      const role = roleOfSlot(slot);
      return {
        id: p.id,
        name: slotName(room, i),
        hp: p.hp,
        zan: p.zan,
        infinity: p.infinity,
        flaw: p.flaw,
        pendingFlaw: p.pendingFlaw,
        hasFist: p.hasFist, fistsReceived: p.fistsReceived, chargedRound: p.chargedRound,
        temporarySkill: p.temporarySkill || null,
        alive: p.alive,
        deathRound: p.deathRound, deathTier: p.deathTier,
        silenceThreshold: p.silenceThreshold,
        role: role,
        connected: slot ? (slot.type === "ai" || slot.type === "manager" || slot.connected !== false) : true,
        isAI: slot ? slot.type === "ai" || slot.connected === false : false,
        personality: slot ? slot.personality || null : null,
        personalityName: slot && slot.personality ? (Personality.TYPES[slot.personality] ? Personality.TYPES[slot.personality].name : slot.personality) : null
      };
    });
  }

  function roundStatePayload(room, seat, lastRound, socketId) {
    const st = room.state;
    return {
      type: "round_state",
      ruleset: st.ruleset,
      round: st.round,
      maxRounds: st.maxRounds,
      seat: seat,
      isOwner: room.ownerId === socketId,
      players: playersPayload(room),
      lastRound: lastRound !== undefined ? lastRound : st.lastRound,
      closeAfterGame: !!room.closeAfterGame,
      submittedSeats: Array.from(room.moves.keys()),
      adminMode: !!room.adminMode,
      adminSuper: !!room.adminSuper,
      modifyHp: room.modifyHp !== false,
      modifySkill: room.modifySkill !== false,
      adminSeats: Array.from(room.adminSeats || []),
      roles: room.slots.map(function (s) { return roleOfSlot(s); }),
      spectatorMode: humanSeats(room) === 0 && room.socketIds.size > 0,
      paused: humanSeats(room) === 0 && room.socketIds.size > 0,
      gameover: st.phase === "gameover"
    };
  }

  function lobbyPayload(room, socketId) {
    const isOwner = room.ownerId === socketId;
    const seatInfo = bySocket.get(socketId);
    const mySlot = seatInfo ? room.slots[seatInfo.seat] : null;
    return {
      type: "room_state",
      ruleset: room.ruleset,
      code: room.code,
      started: room.started,
      isOwner: isOwner,
      seat: seatInfo ? seatInfo.seat : null,
      token: mySlot ? mySlot.token || null : null,
      hasPassword: !!room.password,
      adminMode: !!room.adminMode,
      adminSuper: !!room.adminSuper,
      modifyHp: room.modifyHp !== false,
      modifySkill: room.modifySkill !== false,
      adminSeats: Array.from(room.adminSeats || []),
      roles: room.slots.map(function (s) { return roleOfSlot(s); }),
      slots: room.slots.map(function (s) {
        return { id: s.id, type: s.type, role: roleOfSlot(s), name: s.name, taken: s.taken, connected: s.type === "ai" || s.type === "manager" || s.connected !== false, personality: s.personality || null, personalityName: s.personality && Personality.TYPES[s.personality] ? Personality.TYPES[s.personality].name : null };
      })
    };
  }

  /* 每个在线成员收到各自的 room_state */
  function broadcastLobby(room) {
    room.socketIds.forEach(function (socketId) {
      sendTo(socketId, lobbyPayload(room, socketId));
    });
  }

  /* 每个在线成员收到各自的 round_state（带各自 seat） */
  function broadcastRound(room, lastRound) {
    room.socketIds.forEach(function (socketId) {
      const info = bySocket.get(socketId);
      sendTo(socketId, roundStatePayload(room, info ? info.seat : null, lastRound, socketId));
    });
  }

  /* ---------------- 回合推进 ---------------- */

  function startRoundTimer(room) {
    if (room.roundTimer) clearTimeout(room.roundTimer);
    room.roundTimer = setTimeout(function () {
      if (room.started && room.state && room.state.phase === "choosing") {
        slotPlayers(room).forEach(function (slot) {
          if (!room.moves.has(slot.seat)) room.moves.set(slot.seat, { type: "noop" });
        });
        resolveRound(room);
      }
    }, ROUND_TIMEOUT_MS);
  }

  /* 没有存活真人、但还有在线观众时：暂停，让观众点「继续下一回合」观看 AI 对局 */
  function scheduleAuto(room) {
    if (room.autoTimer) clearTimeout(room.autoTimer);
    room.autoTimer = setTimeout(function () {
      room.autoTimer = null;
      if (room.started && room.state && room.state.phase === "choosing" && humanSeats(room) === 0) {
        resolveRound(room);
      }
    }, 120);
  }

  function updatePacing(room) {
    if (!room.started || !room.state) return;
    if (room.state.phase !== "choosing") return;

    if (humanSeats(room) > 0) {
      room.spectatorPause = false;
      if (room.autoTimer) { clearTimeout(room.autoTimer); room.autoTimer = null; }
      if (!room.roundTimer) startRoundTimer(room);
      return;
    }

    if (room.socketIds.size > 0) {
      // 有观众在线：不自动推进，等 next_round
      room.spectatorPause = true;
      if (room.roundTimer) { clearTimeout(room.roundTimer); room.roundTimer = null; }
      if (room.autoTimer) { clearTimeout(room.autoTimer); room.autoTimer = null; }
      return;
    }

    // 完全没人看：按原来的快速 AI 互打推进
    room.spectatorPause = false;
    scheduleAuto(room);
  }
  function notifySchedule(room) {
    room.socketIds.forEach(id=>sendTo(id,{type:"close_schedule",enabled:!!room.closeAfterGame,
      isOwner:room.ownerId===id, spectatorMode:humanSeats(room)===0}));
  }

  function removeRoom(room) {
    if (room.roundTimer) clearTimeout(room.roundTimer);
    if (room.autoTimer) clearTimeout(room.autoTimer);
    room.roundTimer=room.autoTimer=null;
    room.socketIds.forEach(id=>bySocket.delete(id));
    rooms.delete(room.code);
  }

  function roomMatch(room) {
    return {
      ...Files.match(room.state,room.initialPlayers,room.snapshots,{
        baseline:room.roundStart, usedAdmin:room.usedAdmin
      }),
      room:room.code, adminMode:room.adminMode,
      slots:room.slots.map(s=>({seat:s.seat,type:s.type,name:s.name,
        personality:s.personality || null,connected:s.connected!==false}))
    };
  }

  // 复用原消息中的大数组。存档不包含房间密钥、重连凭据或未揭示的行动。
  function archiveFields(room) {
    const {initialPlayers,snapshots,history,...archive}=roomMatch(room);
    return {initialPlayers,snapshots,history,archive};
  }

  // 先把完整战绩和复盘交给每位在线玩家，再释放房号。
  function finishGame(room) {
    const st=room.state;
    if (room.roundTimer) clearTimeout(room.roundTimer);
    if (room.autoTimer) clearTimeout(room.autoTimer);
    room.roundTimer=room.autoTimer=null;
    room.adminSuper=false;
    room.spectatorPause=false;
    broadcast(room,{
      type:"gameover",ruleset:st.ruleset,winner:st.winner,ranking:st.ranking,
      players:playersPayload(room),lastRound:room.lastResult || null,
      ...archiveFields(room),maxRounds:st.maxRounds,roomClosed:!!room.closeAfterGame,
      slots:room.slots.map(s=>({seat:s.seat,type:s.type,name:s.name}))
    });
    if(room.closeAfterGame) removeRoom(room);
  }

  function resolveRound(room) {
    if (room.roundTimer) {
      clearTimeout(room.roundTimer);
      room.roundTimer = null;
    }
    const st = room.state;
    if (!st || st.phase !== "choosing") return;

    const actions = st.players.map(function (p, i) {
      const slot = room.slots[i];
      // 机器座位，或掉线的人类座位 → 由 AI 托管
      if (slot && (slot.type === "ai" || slot.connected === false)) return AI.choose(st, p.id);
      return room.moves.get(i) || { type: "noop" };
    });

    // 刷新重连也用声明前的公开资源，避免误用结算后的背包或拳状态。
    room.beforeRound=playersPayload(room);
    const before=clonePlayers(st.players);
    Engine.resolveRound(st, actions);
    room.moves.clear();
    room.snapshots = room.snapshots || [];
    const sources=room.beforeRound.map(p=>p.isAI?"ai":"manual");
    room.snapshots.push(Files.snapshot(st,before,room.roundStart,sources));
    const last = st.lastRound; // beginRound 会清掉 lastRound，先保存
    room.lastResult = last;

    if (st.phase === "gameover") return finishGame(room);

    Engine.beginRound(st);
    room.roundStart=clonePlayers(st.players);
    broadcastRound(room, last);
    updatePacing(room);
  }

  function tryStart(room) {
    if (room.started) return sendTo(room.ownerId, { type: "error", msg: "游戏已经开始了。" });
    if (room.slots.length < 2) return sendTo(room.ownerId, { type: "error", msg: "至少需要 2 个座位才能开始。" });
    const emptyPlayer = room.slots.find(function (s) { return s.type === "player" && !s.taken; });
    if (emptyPlayer) return sendTo(room.ownerId, { type: "error", msg: "还有玩家空位没有加入。" });

    const players = room.slots.map(function (s) {
      return {
        id: "p" + (s.seat + 1),
        name: s.name,
        isAI: s.type === "ai",
        personality: s.type === "ai" ? (s.personality || Personality.DEFAULT) : null
      };
    });
    if (room.autoTimer) { clearTimeout(room.autoTimer); room.autoTimer = null; }
    room.state = Engine.createGame({ mode: "online", ruleset: room.ruleset, players: players });
    room.initialPlayers = clonePlayers(room.state.players);
    room.roundStart = room.initialPlayers;
    room.usedAdmin = !!room.adminMode;
    room.snapshots = [];
    room.started = true;
    room.moves = new Map();
    room.adminSeats = new Set();
    room.adminSuper = false;
    room.spectatorPause = false;

    broadcast(room, { type: "game_started", players: playersPayload(room), maxRounds: room.state.maxRounds });
    broadcastRound(room, null);
    updatePacing(room);
  }

  /* ---------------- 管理员测试 ---------------- */

  function isAdmin(room, socketId) {
    return !!room && room.ownerId === socketId && room.adminMode;
  }

  function forceResolve(room) {
    if (!room || !room.started || !room.state || room.state.phase !== "choosing") return;
    slotPlayers(room).forEach(function (slot) {
      const p = room.state.players[slot.seat];
      if (p && p.alive && !room.moves.has(slot.seat)) {
        room.moves.set(slot.seat, { type: "noop" });
      }
    });
    resolveRound(room);
  }

  function saveRoom(room, socketId) {
    try {
      fs.mkdirSync(saveDir, { recursive: true });
      const now = new Date();
      const pad = function (n) { return String(n).padStart(2, "0"); };
      const name = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
        "_" + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + ".json";
      const file = path.join(saveDir, name);
      fs.writeFileSync(file, Files.stringify(roomMatch(room)), "utf8");
      sendTo(socketId, { type: "save_ok", file: file });
    } catch (error) {
      sendTo(socketId, { type: "error", msg: "保存失败：" + error.message });
    }
  }

  /* ---------------- 消息处理 ---------------- */

  function handle(socketId, message) {
    if (!message || typeof message.type !== "string") return;
    const type = message.type;

    if (type === "create") {
      if (bySocket.has(socketId)) return sendTo(socketId, { type: "error", msg: "你已经在一个房间里了。" });
      let code = String(message.code || "").trim().toUpperCase();
      if (code) {
        if (!/^[A-Z0-9]{2,8}$/.test(code)) {
          return sendTo(socketId, { type: "error", msg: "房间号只能用 2–8 位字母或数字。" });
        }
        if (rooms.has(code)) {
          return sendTo(socketId, { type: "error", msg: "房间号已被占用，请换一个。" });
        }
      } else {
        code = makeCode();
      }
      const room = {
        code: code,
        ruleset: message.ruleset === "melee" ? "melee" : "standard",
        ownerId: socketId,
        closeAfterGame:false,
        password: message.password ? String(message.password) : null,
        adminMode: false,
        adminSuper: false,
        spectatorPause: false,
        modifyHp: true,
        modifySkill: true,
        adminSeats: new Set(),
        socketIds: new Set([socketId]),
        slots: [
          {
            id: "s0", type: "player", name: message.name || "房主",
            taken: true, socketId: socketId, seat: 0,
            connected: true, token: newToken()
          }
        ],
        started: false,
        state: null,
        lastResult: null,
        moves: new Map(),
        roundTimer: null
      };
      rooms.set(code, room);
      bySocket.set(socketId, { code: code, seat: 0 });
      sendTo(socketId, lobbyPayload(room, socketId));
      return;
    }

    if (type === "join") {
      const room = rooms.get(String(message.code || "").toUpperCase());
      if (!room) return sendTo(socketId, { type: "error", msg: "找不到房间。" });
      if (room.password && room.password !== String(message.password || "")) {
        return sendTo(socketId, { type: "error", msg: "房间密码错误。" });
      }
      if (room.started) return sendTo(socketId, { type: "error", msg: "游戏已开始，无法加入。" });
      if (bySocket.has(socketId)) return sendTo(socketId, { type: "error", msg: "你已经在一个房间里了。" });

      const slot = room.slots.find(function (s) { return s.type === "player" && !s.taken; });
      if (!slot) return sendTo(socketId, { type: "error", msg: "没有空位了。" });

      slot.taken = true;
      slot.connected = true;
      slot.token = newToken();
      slot.name = message.name || ("玩家 " + (slot.seat + 1));
      slot.socketId = socketId;
      room.socketIds.add(socketId);
      bySocket.set(socketId, { code: room.code, seat: slot.seat });
      renumber(room);
      broadcastLobby(room);
      return;
    }

    if (type === "add_slot") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId) return sendTo(socketId, { type: "error", msg: "只有房主可以添加座位。" });
      if (room.started) return sendTo(socketId, { type: "error", msg: "游戏已开始，不能改座位。" });
      if (room.slots.length >= MAX_SLOTS) return sendTo(socketId, { type: "error", msg: "最多 8 个座位。" });

      const seat = room.slots.length;
      const slotType = message.slotType === "ai" ? "ai" : "player";
      const slot = {
        id: "s" + (seat + 1),
        type: slotType,
        name: slotType === "ai" ? nextAIName(room) : "玩家 " + (seat + 1),
        taken: slotType === "ai",
        socketId: null,
        seat: seat,
        connected: slotType === "ai",
        token: null,
        personality: slotType === "ai" ? Personality.normalize(message.personality) : null
      };
      room.slots.push(slot);
      renumber(room);
      broadcastLobby(room);
      return;
    }

    if (type === "remove_slot") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId) return sendTo(socketId, { type: "error", msg: "只有房主可以移除座位。" });
      if (room.started) return sendTo(socketId, { type: "error", msg: "游戏已开始，不能改座位。" });
      const slot = room.slots.find(function (s) { return s.id === message.slotId; });
      if (!slot) return sendTo(socketId, { type: "error", msg: "没有这个座位。" });
      if (slot.socketId === room.ownerId) return sendTo(socketId, { type: "error", msg: "不能移除房主自己的座位。" });
      if (slot.type === "player" && slot.taken) return sendTo(socketId, { type: "error", msg: "该玩家已加入，不能移除。" });

      room.slots = room.slots.filter(function (s) { return s.id !== slot.id; });
      renumber(room);
      broadcastLobby(room);
      return;
    }

    if (type === "start") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId) return sendTo(socketId, { type: "error", msg: "只有房主可以开始。" });
      tryStart(room);
      return;
    }

    if (type === "reconnect") {
      const code = String(message.code || "").toUpperCase();
      const token = String(message.token || "");
      const room = rooms.get(code);
      if (!room) {
        return sendTo(socketId, { type: "error", code: "RECONNECT_FAIL", msg: "房间不存在。" });
      }
      const slot = room.slots.find(function (s) {
        const reconnectable = s.type === "player" || (s.type === "manager" && s.autoManager);
        return reconnectable && s.token && s.token === token;
      });
      if (!slot) {
        return sendTo(socketId, { type: "error", code: "RECONNECT_FAIL", msg: "重连凭证无效。" });
      }
      if (bySocket.has(socketId)) return;

      if (room.ownerId === slot.socketId || room.ownerResumeToken === token) {
        room.ownerId = socketId;
        delete room.ownerResumeToken;
      }

      // 清掉旧 socket 的映射
      if (slot.socketId && slot.socketId !== socketId) {
        room.socketIds.delete(slot.socketId);
        bySocket.delete(slot.socketId);
      }

      slot.socketId = socketId;
      slot.connected = true;
      room.socketIds.add(socketId);
      bySocket.set(socketId, { code: code, seat: slot.seat });

      if (!room.started) {
        sendTo(socketId, lobbyPayload(room, socketId));
        broadcastLobby(room);
        return;
      }

      if (room.state && room.state.phase === "gameover") {
        sendTo(socketId, {
          type: "gameover",
          ruleset: room.state.ruleset,
          seat: slot.seat,
          winner: room.state.winner,
          ranking: room.state.ranking,
          players: playersPayload(room),
          lastRound: room.lastResult || null,
          isOwner: room.ownerId === socketId,
          adminMode: !!room.adminMode,
          adminSuper: !!room.adminSuper,
          modifyHp: room.modifyHp !== false,
          modifySkill: room.modifySkill !== false,
          adminSeats: Array.from(room.adminSeats || []),
          roles: room.slots.map(function (s) { return roleOfSlot(s); }),
          ...archiveFields(room),
          maxRounds: room.state.maxRounds,
          slots: room.slots.map(function (s) { return { seat: s.seat, type: s.type, name: s.name }; })
        });
      } else if (room.state) {
        sendTo(socketId, {...roundStatePayload(room, slot.seat, room.lastResult || null, socketId),
          beforeRound:room.beforeRound || []});
      }

      broadcast(room, { type: "player_reconnected", seat: slot.seat, name: slot.name });
      if(room.state?.phase==="choosing") {
        updatePacing(room);
        notifySchedule(room);
      }
      return;
    }

    if (type === "restart") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId) return sendTo(socketId, { type: "error", msg: "只有房主可以重开。" });
      if (!room.started) return;
      if (room.roundTimer) {
        clearTimeout(room.roundTimer);
        room.roundTimer = null;
      }
      if (room.autoTimer) { clearTimeout(room.autoTimer); room.autoTimer = null; }
      room.started = false;
      room.closeAfterGame=false;
      room.beforeRound=null;
      room.state = null;
      room.lastResult = null;
      room.initialPlayers = null;
      room.roundStart = null;
      room.usedAdmin = false;
      room.snapshots = [];
      room.moves.clear();
      room.adminSeats = new Set();

      // 重开时，掉线的人类座位正式转为机器（不能一直占着玩家位）
      room.slots.forEach(function (s) {
        if (s.type === "player" && s.connected === false) {
          s.type = "ai";
          s.name = nextAIName(room);
          s.taken = true;
          s.socketId = null;
          s.token = null;
          s.personality = s.personality || Personality.DEFAULT;
        }
      });
      broadcastLobby(room);
      return;
    }

    if (type === "admin_mode") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId) {
        return sendTo(socketId, { type: "error", msg: "只有房主可以开启管理员模式。" });
      }
      const enabled = !!message.enabled;
      room.adminMode = enabled;
      if (enabled && room.started) room.usedAdmin = true;
      room.adminSuper = false;

      const info = bySocket.get(socketId);
      const ownerSlot = info ? room.slots[info.seat] : null;
      if (enabled) {
        // 房主本体自动成为“管理”类角色
        if (ownerSlot && ownerSlot.type === "player") {
          ownerSlot.type = "manager";
          ownerSlot.autoManager = true;
          ownerSlot.connected = true;
        }
      } else if (ownerSlot && ownerSlot.autoManager) {
        // 关闭管理员模式时，撤销自动提升（手动切换过的不动）
        ownerSlot.type = "player";
        ownerSlot.autoManager = false;
      }

      if (room.started) broadcastRound(room, null);
      else broadcastLobby(room);
      return;
    }

    if (type === "admin_super") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId || !room.adminMode) {
        return sendTo(socketId, { type: "error", msg: "只有管理员模式下的房主可以进入超级管理员模式。" });
      }
      room.adminSuper = !!message.enabled;
      if (room.started) broadcastRound(room, null);
      else broadcastLobby(room);
      return;
    }

    if (type === "admin_set_modify") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId || !room.adminMode) {
        return sendTo(socketId, { type: "error", msg: "管理员模式未开启。" });
      }
      if (message.hp != null) room.modifyHp = !!message.hp;
      if (message.skill != null) room.modifySkill = !!message.skill;
      if (room.started) broadcastRound(room, null);
      else broadcastLobby(room);
      return;
    }

    /*
     * Shift+左键头像：管理 ↔ 机器 切换。
     * - 机器 → 管理：直接提升，记录原人格供“继承”。
     * - 管理 → 机器：按 mode（inherit / random / 具体人格）恢复为机器。
     * - 玩家 → 管理：在线玩家直接拒绝；离线玩家可接管；超级管理员可 force 接管在线玩家。
     */
    if (type === "admin_switch_role") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId || !room.adminMode) {
        return sendTo(socketId, { type: "error", msg: "管理员模式未开启。" });
      }
      const seat = Number(message.seat);
      const slot = room.slots[seat];
      if (!slot) return sendTo(socketId, { type: "error", msg: "座位不存在。" });

      if (slot.type === "player") {
        const online = slot.connected !== false && slot.socketId &&
          room.socketIds.has(slot.socketId) && bySocket.get(slot.socketId) &&
          bySocket.get(slot.socketId).seat === seat;
        if (online && !room.adminSuper) {
          return sendTo(socketId, { type: "error", msg: "无法切换：该玩家在线。" });
        }
        if (online && room.adminSuper && !message.force) {
          return sendTo(socketId, { type: "error", msg: "无法切换：该玩家在线。超级管理员可选择“仍要接管”。" });
        }
        // 离线玩家或超级管理员强制接管 → 变成管理类
        if (online) {
          // 强制接管：把原玩家移出座位，变成观战
          room.socketIds.forEach(function (id) {
            const info = bySocket.get(id);
            if (id !== socketId && info && info.seat === seat) {
              bySocket.set(id, { code: room.code, seat: null });
              sendTo(id, { type: "notice", msg: "你已被超级管理员接管座位。" });
            }
          });
        }
        slot.type = "manager";
        slot.socketId = null;
        slot.token = null;
        slot.connected = true;
        slot.taken = true;
        slot.autoManager = false;
      } else if (slot.type === "manager") {
        const mode = message.mode || "inherit";
        let personality = null;
        if (mode === "random") {
          const types = Personality.KEYS;
          personality = types[Math.floor(Math.random() * types.length)];
        } else if (mode === "inherit") {
          personality = slot.prevPersonality || slot.personality || Personality.DEFAULT;
        } else {
          personality = Personality.normalize(mode);
        }
        slot.type = "ai";
        slot.socketId = null;
        slot.token = null;
        slot.connected = true;
        slot.personality = personality;
        slot.taken = true;
        slot.autoManager = false;
        if (room.state && room.state.players[seat]) room.state.players[seat].personality = personality;
      } else if (slot.type === "ai") {
        slot.prevPersonality = slot.personality || Personality.DEFAULT;
        slot.type = "manager";
        slot.socketId = null;
        slot.token = null;
        slot.connected = true;
        slot.taken = true;
        slot.autoManager = false;
      }

      if (room.state && room.state.players[seat]) {
        room.state.players[seat].isAI = slot.type === "ai";
      }
      if (room.started) { broadcastRound(room, null); updatePacing(room); }
      else broadcastLobby(room);
      return;
    }

    /* 管理员给“管理”类角色直接指定本回合技能 */
    if (type === "admin_set_move") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId || !room.adminMode || !room.started) {
        return sendTo(socketId, { type: "error", msg: "管理员模式未开启。" });
      }
      if (room.modifySkill === false) {
        return sendTo(socketId, { type: "error", msg: "技能修改已关闭。" });
      }
      const seat = Number(message.seat);
      const slot = room.slots[seat];
      if (!slot || slot.type !== "manager") {
        return sendTo(socketId, { type: "error", msg: "只有“管理”类角色可以修改技能，请先 Shift+左键切换。" });
      }
      const p = room.state.players[seat];
      if (!p || !p.alive || room.state.phase !== "choosing") {
        return sendTo(socketId, { type: "error", msg: "该角色当前不能出招。" });
      }
      const legal = Engine.getLegalActions(room.state, p.id);
      const action = message.action || {};
      const opt = legal.find(function (o) { return o.type === action.type && !o.dual; });
      if (!opt) return sendTo(socketId, { type: "error", msg: "该技能当前不可用（攒不足或破绽）。" });

      const normalized = { type: opt.type };
      if (opt.needsTarget) {
        const enemies = room.state.players.filter(function (x) {
          return x.alive && x.id !== p.id;
        });
        const wanted = action.target && enemies.some(function (e) { return e.id === action.target; })
          ? action.target : (enemies[0] ? enemies[0].id : null);
        normalized.target = wanted;
      }
      room.moves.set(seat, normalized);
      broadcast(room, { type: "move_received", seat: seat });
      if (room.moves.size >= humanSeats(room)) resolveRound(room);
      return;
    }

    /* 给机器角色随机一个名字（78 个英文名池） */
    if (type === "admin_rename_ai") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId) {
        return sendTo(socketId, { type: "error", msg: "只有房主可以给机器角色改名。" });
      }
      const seat = Number(message.seat);
      const slot = room.slots[seat];
      if (!slot || slot.type !== "ai") {
        return sendTo(socketId, { type: "error", msg: "只有机器角色可以随机名字。" });
      }
      const used = new Set(room.slots.map(function (s) { return s.name; }));
      const picked = Names.randomName(used, Math.random);
      if (!picked) return sendTo(socketId, { type: "error", msg: "名字池已经用完了。" });
      slot.name = picked;
      if (room.state && room.state.players[seat]) room.state.players[seat].name = picked;
      if (room.started) broadcastRound(room, null);
      else broadcastLobby(room);
      return;
    }

    if (type === "admin_set_zan") {
      const room = roomOf(socketId);
      if (!isAdmin(room, socketId) || !room.started) {
        return sendTo(socketId, { type: "error", msg: "管理员模式未开启。" });
      }
      if (room.modifyHp === false) {
        return sendTo(socketId, { type: "error", msg: "攒&HP 修改已关闭。" });
      }
      const seat = Number(message.seat);
      const p = room.state.players[seat];
      if (!p) return sendTo(socketId, { type: "error", msg: "座位不存在。" });
      p.zan = Math.max(0, Math.min(Engine.maxZan(room.state.ruleset), Number(message.zan) || 0));
      broadcastRound(room, null);
      return;
    }

    if (type === "admin_set_personality") {
      const room = roomOf(socketId);
      if (!isAdmin(room, socketId) || !room.started) {
        return sendTo(socketId, { type: "error", msg: "管理员模式未开启。" });
      }
      const seat = Number(message.seat);
      const slot = room.slots[seat];
      if (!slot) return sendTo(socketId, { type: "error", msg: "座位不存在。" });
      const value = Personality.normalize(message.personality);
      slot.personality = value;
      if (room.state.players[seat]) room.state.players[seat].personality = value;
      broadcastRound(room, null);
      return;
    }

    if (type === "admin_switch") {
      const room = roomOf(socketId);
      if (!isAdmin(room, socketId) || !room.started) {
        return sendTo(socketId, { type: "error", msg: "管理员模式未开启。" });
      }
      const seat = Number(message.seat);
      const target = room.slots[seat];
      if (!target) return sendTo(socketId, { type: "error", msg: "座位不存在。" });

      const info = bySocket.get(socketId);
      const currentSeat = info ? info.seat : null;

      // 不能直接接管其他真人玩家
      if (target.type === "player" && target.socketId && target.socketId !== socketId) {
        return sendTo(socketId, { type: "error", msg: "不能接管其他玩家。" });
      }

      if (currentSeat === seat) {
        // 把自己的座位交给 AI
        target.type = "ai";
        target.socketId = null;
        target.token = null;
        target.connected = true;
        target.personality = target.personality || Personality.DEFAULT;
        bySocket.set(socketId, { code: room.code, seat: null });
      } else {
        // 当前座位 → AI
        if (currentSeat != null && room.slots[currentSeat]) {
          const old = room.slots[currentSeat];
          old.type = "ai";
          old.socketId = null;
          old.token = null;
          old.connected = true;
          old.personality = old.personality || Personality.DEFAULT;
          old.name = nextAIName(room);
        }
        // 目标 AI 座位 → 管理员操作
        target.type = "manager";
        target.socketId = socketId;
        target.connected = true;
        target.token = target.token || newToken();
        bySocket.set(socketId, { code: room.code, seat: seat });
      }

      broadcastRound(room, null);
      updatePacing(room);
      return;
    }

    if (type === "admin_force_resolve") {
      const room = roomOf(socketId);
      if (!isAdmin(room, socketId) || !room.started) {
        return sendTo(socketId, { type: "error", msg: "管理员模式未开启。" });
      }
      forceResolve(room);
      return;
    }

    if (type === "admin_save" || type === "save_game") {
      const room = roomOf(socketId);
      if (!room || !room.state) {
        return sendTo(socketId, { type: "error", msg: "当前没有可保存的对局。" });
      }
      // 无论是否管理员、无论是否结束，房间成员都可以保存当前快照
      saveRoom(room, socketId);
      return;
    }

    if (type === "admin_set_hp") {
      const room = roomOf(socketId);
      if (!isAdmin(room, socketId) || !room.started) {
        return sendTo(socketId, { type: "error", msg: "管理员模式未开启。" });
      }
      if (room.modifyHp === false) {
        return sendTo(socketId, { type: "error", msg: "攒&HP 修改已关闭。" });
      }
      const seat = Number(message.seat);
      const p = room.state.players[seat];
      if (!p) return sendTo(socketId, { type: "error", msg: "座位不存在。" });
      const hp = Math.max(0, Math.min(999, Number(message.hp) || 0));
      p.hp = hp;
      p.maxHp = Math.max(p.maxHp, hp);
      if (hp <= 0) {
        p.alive = false;
        p.deathRound = room.state.round;
        p.deathTier = 0;
      } else {
        p.alive = true;
        p.deathRound = null;
        p.deathTier = null;
      }
      broadcastRound(room, null);
      updatePacing(room);
      return;
    }

    if (type === "admin_take") {
      const room = roomOf(socketId);
      if (!isAdmin(room, socketId) || !room.started) {
        return sendTo(socketId, { type: "error", msg: "管理员模式未开启。" });
      }
      const info = bySocket.get(socketId);
      const seat = Number(message.seat);
      const slot = room.slots[seat];
      if (!slot) return sendTo(socketId, { type: "error", msg: "座位不存在。" });
      if (slot.type === "player" && slot.socketId && slot.socketId !== socketId) {
        return sendTo(socketId, { type: "error", msg: "不能接管其他真人玩家。" });
      }
      slot.type = "manager";
      slot.socketId = null;
      slot.connected = true;
      slot.token = null;
      if (!info || info.seat !== seat) room.adminSeats.add(seat);
      broadcastRound(room, null);
      updatePacing(room);
      return;
    }

    if (type === "admin_release") {
      const room = roomOf(socketId);
      if (!isAdmin(room, socketId) || !room.started) {
        return sendTo(socketId, { type: "error", msg: "管理员模式未开启。" });
      }
      const info = bySocket.get(socketId);
      const seat = Number(message.seat);
      const slot = room.slots[seat];
      if (!slot || !info) return sendTo(socketId, { type: "error", msg: "座位不存在。" });

      if (seat === info.seat) {
        slot.type = "ai";
        slot.socketId = null;
        slot.token = null;
        slot.connected = true;
        slot.personality = slot.personality || Personality.DEFAULT;
        room.adminSeats.delete(seat);
        bySocket.set(socketId, { code: room.code, seat: null });
      } else if (room.adminSeats.has(seat)) {
        slot.type = "ai";
        slot.socketId = null;
        slot.token = null;
        slot.connected = true;
        slot.personality = slot.personality || Personality.DEFAULT;
        room.adminSeats.delete(seat);
      } else {
        return sendTo(socketId, { type: "error", msg: "你并没有控制这个座位。" });
      }
      broadcastRound(room, null);
      updatePacing(room);
      return;
    }

    if (type === "end_game") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId) {
        return sendTo(socketId, { type: "error", msg: "只有房主可以直接结束对局。" });
      }
      if (!room.started || !room.state) return;
      if (room.roundTimer) { clearTimeout(room.roundTimer); room.roundTimer = null; }
      if (room.autoTimer) { clearTimeout(room.autoTimer); room.autoTimer = null; }
      room.adminSuper = false;
      room.spectatorPause = false;
      room.state.phase = "gameover";
      room.state.ranking = Engine.computeRanking(room.state);
      const top = room.state.ranking.filter(function (r) { return r.rank === 1; });
      room.state.winner = top.length === 1 ? top[0].playerId : null;
      return finishGame(room);
    }

    if (type === "schedule_close") {
      const room=roomOf(socketId);
      if (!room || room.ownerId!==socketId || !room.started || room.state?.phase!=="choosing" ||
          typeof message.enabled!=="boolean") {
        return sendTo(socketId,{type:"error",msg:"只有对局中的房主可以安排局末关房。"});
      }
      room.closeAfterGame=message.enabled;
      notifySchedule(room);
      return;
    }

    if (type === "close_room") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId) {
        return sendTo(socketId, { type: "error", msg: "只有房主可以关闭房间。" });
      }
      broadcast(room, { type: "room_closed" });
      removeRoom(room);
      return;
    }

    /* 观看模式：所有真人阵亡但仍有观众在线时，由观众手动推进 AI 对局 */
    if (type === "next_round") {
      const room = roomOf(socketId);
      if (!room || !room.started || !room.state) return;
      if (room.state.phase !== "choosing") return;
      if (!room.spectatorPause) return;
      resolveRound(room);
      return;
    }
    if (type === "move") {
      const room = roomOf(socketId);
      if (!room || !room.started) return;
      const info = bySocket.get(socketId);
      if (!info || room.state.phase !== "choosing") return;

      const seat = message.seat != null ? Number(message.seat) : info.seat;
      const slot = seat != null ? room.slots[seat] : null;
      const owns = seat != null && (seat === info.seat ||
        (room.ownerId === socketId && (room.adminSeats.has(seat) || (slot && slot.type === "manager"))));
      if (!owns) return;
      if (!slot || (slot.type !== "player" && slot.type !== "manager") || slot.connected === false) return;
      if (room.state.players[seat] && !room.state.players[seat].alive) return;

      room.moves.set(seat, message.action || { type: "noop" });
      broadcast(room, { type: "move_received", seat: seat });

      if (room.moves.size >= humanSeats(room)) resolveRound(room);
      return;
    }

    if (type === "leave") {
      onDisconnect(socketId, true);
      return;
    }
  }

  function onDisconnect(socketId, voluntarilyLeft = false) {
    const info = bySocket.get(socketId);
    if (!info) return;
    const room = rooms.get(info.code);
    if (!room) return;

    bySocket.delete(socketId);
    room.socketIds.delete(socketId);

    // 管理员额外接管的座位在断线时交回 AI
    if (room.started && room.adminSeats && room.adminSeats.size) {
      room.adminSeats.forEach(function (seat) {
        const s = room.slots[seat];
        if (s && s.socketId === socketId && seat !== info.seat) {
          s.type = "ai";
          s.socketId = null;
          s.token = null;
          s.connected = true;
          s.personality = s.personality || Personality.DEFAULT;
        }
      });
      room.adminSeats.clear();
    }

    const slot = room.slots.find(function (s) { return s.socketId === socketId; });

    if (!room.started) {
      if (!slot) return; // 游客？

      // 离开者释放自己的座位（大厅不保留重连位）
      slot.taken = false;
      slot.socketId = null;
      slot.connected = false;
      slot.token = null;
      slot.name = "玩家 " + (slot.seat + 1);
      renumber(room);

      if (room.ownerId === socketId) {
        // 房主离开：把房主转给下一个真人，没人就关房
        const next = room.slots.find(function (s) {
          return s.type === "player" && s.socketId && room.socketIds.has(s.socketId);
        });
        if (next) {
          room.ownerId = next.socketId;
        } else {
          // 通知所有仍在线的人（包括离开者本人）
          room.socketIds.forEach(function (sid) { sendTo(sid, { type: "room_closed" }); });
          sendTo(socketId, { type: "room_closed" });
          rooms.delete(room.code);
          return;
        }
      }
      broadcastLobby(room);
      return;
    }

    // 游戏中离开：保留座位与 token，先交给 AI 托管，等待重连
    if (slot) {
      slot.socketId = null;
      slot.connected = false;
      broadcast(room, { type: "player_left", seat: slot.seat, name: slot.name });

      if (!voluntarilyLeft && room.state.phase === "gameover" && room.ownerId === socketId && slot.token) {
        room.ownerResumeToken = slot.token;
        return;
      }

      // 房主离开且还有真人 → 转让房主（游戏中房主无额外权限，仅标识）
      if (room.ownerId === socketId) {
        const next = slotPlayers(room).find(function (s) { return s.connected !== false && s.socketId; });
        if (next) room.ownerId = next.socketId;
      }

      if (room.state.phase==="choosing") notifySchedule(room);
      // 没有存活真人：有观众就暂停等 next_round；完全没人再自动推进
      if (humanSeats(room) === 0) {
        if (room.socketIds.size === 0) resolveRound(room);
        else updatePacing(room);
      } else if (room.state.phase === "choosing") {
        // 若在线真人都已出招 → 触发结算（掉线座位由 AI 出招）
        if (room.moves.size >= humanSeats(room)) resolveRound(room);
      }
      return;
    }

    // 房主/游客在游戏中断线且不在座位表里（理论上不会发生）
    if (room.ownerId === socketId) {
      const next = slotPlayers(room).find(function (s) { return s.socketId; });
      if (next) room.ownerId = next.socketId;
    }
  }

  /* 测试/调试用 */
  function _forceTimeout(code) {
    const room = rooms.get(code);
    if (!room || !room.started || room.state.phase !== "choosing") return;
    slotPlayers(room).forEach(function (slot) {
      if (!room.moves.has(slot.seat)) room.moves.set(slot.seat, { type: "noop" });
    });
    resolveRound(room);
  }

  function _clearTimers() {
    rooms.forEach(function (room) {
      if (room.roundTimer) {
        clearTimeout(room.roundTimer);
        room.roundTimer = null;
      }
      if (room.autoTimer) {
        clearTimeout(room.autoTimer);
        room.autoTimer = null;
      }
    });
  }

  return {
    handle: handle,
    onDisconnect: onDisconnect,
    rooms: rooms,
    _forceTimeout: _forceTimeout,
    _clearTimers: _clearTimers
  };
}

module.exports = { createRoomSystem: createRoomSystem, MAX_SLOTS: MAX_SLOTS };
