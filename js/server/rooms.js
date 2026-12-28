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
const Names = require("../data/names.js");

// 存活两人时优先查表，包括多人开局的残局。
AI.setLevel("table");
const SeatAI=require("./seat-ai");
const Plan=require("../ai/seat-plan");
const R=AI.router;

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

  function slotPlayers(room) {
    return room.slots.filter(function (s) {
      return s.type === "player";
    });
  }

  function clonePlayers(players) {
    return JSON.parse(JSON.stringify(players || []));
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
        connected: slot ? (slot.type === "ai" || slot.connected !== false) : true,
        isAI: slot ? slot.type === "ai" || slot.connected === false : false,
      };
    });
  }

  function roundStatePayload(room, seat, lastRound, socketId) {
    const st = room.state;
    return {
      type: "round_state",
      aiReport:room.aiReport,
      deciding:!!room.deciding,
      ruleset: st.ruleset,
      round: st.round,
      maxRounds: st.maxRounds,
      seat: seat,
      isOwner: room.ownerId === socketId,
      players: playersPayload(room),
      lastRound: lastRound !== undefined ? lastRound : st.lastRound,
      closeAfterGame: !!room.closeAfterGame,
      submittedSeats: room.deciding?room.slots.map(s=>s.seat):Array.from(room.moves.keys()),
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
      type: "room_state", aiVersion:1,
      ruleset: room.ruleset,
      code: room.code,
      started: room.started,
      isOwner: isOwner,
      seat: seatInfo ? seatInfo.seat : null,
      token: mySlot ? mySlot.token || null : null,
      hasPassword: !!room.password,
      slots: room.slots.map(function (s) {
        return { id: s.id, type: s.type, name: s.name, ai:s.type==="ai"?Plan.preference(s.ai):undefined, taken: s.taken, connected: s.type === "ai" || s.connected !== false };
      })
    };
  }

  /* 每个在线成员收到各自的 room_state */
  function broadcastLobby(room) {
    room.preparing=null;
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
    if(room.deciding) return;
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
        baseline:room.roundStart,setup:room.aiSetup
      }),
      room:room.code,
      slots:room.slots.map(s=>({seat:s.seat,type:s.type,name:s.name,
        connected:s.connected!==false}))
    };
  }

  // 复用原消息中的大数组。存档不包含房间密钥、重连凭据或未揭示的行动。
  function archiveFields(room) {
    const {initialPlayers,snapshots,history,...archive}=roomMatch(room);
    return {initialPlayers,snapshots,history,archive};
  }

  // 先把完整战绩和复盘交给每位在线玩家，再释放房号。
  function finishGame(room) {
    room.deciding=null;
    const st=room.state;
    if (room.roundTimer) clearTimeout(room.roundTimer);
    if (room.autoTimer) clearTimeout(room.autoTimer);
    room.roundTimer=room.autoTimer=null;
    room.spectatorPause=false;
    broadcast(room,{
      type:"gameover",endedByOwner:!!room.endedByOwner,aiReport:room.aiReport,ruleset:st.ruleset,winner:st.winner,ranking:st.ranking,
      players:playersPayload(room),lastRound:room.lastResult || null,
      ...archiveFields(room),maxRounds:st.maxRounds,roomClosed:!!room.closeAfterGame,
      slots:room.slots.map(s=>({seat:s.seat,type:s.type,name:s.name}))
    });
    if(room.closeAfterGame) removeRoom(room);
  }

  function resolveRound(room) {
    if(room.deciding) return;
    if (room.roundTimer) {
      clearTimeout(room.roundTimer);
      room.roundTimer = null;
    }
    const st = room.state;
    if (!st || st.phase !== "choosing") return;

    const seats=room.slots.map((s,i)=>st.players[i].alive&&(s.type==="ai"||s.connected===false)?
      R.normalize(s.type==="ai"?(room.aiSetup?.controls[i]?.ai??s.ai):undefined):null);
    const beforeRound=playersPayload(room);
    if(room.routed&&seats.some(Boolean)) {
      // 锁定本回合的控制权与提交。工作线程只接收引擎状态。
      const moves=new Map(room.moves),token={},round=st.round;
      room.deciding=token;
      const stale=()=>rooms.get(room.code)!==room||room.state!==st||st.phase!=="choosing"||st.round!==round||room.deciding!==token;
      const calculation=(options.decideAI||SeatAI.decide)(Engine.cloneState(st),seats,room.aiSeed,stale);
      room.pendingAI=calculation.catch(e=>{
        if(stale()) return;
        console.warn("[AI]",room.code,round,e.message);
        return SeatAI.fallback(st,seats);
      }).then(rows=>{
        if(stale()) return;
        room.deciding=null;
        const actions=rows.map((r,i)=>r?.action||moves.get(i)||{type:"noop"});
        const report=rows.map(r=>r&&({
          seat:r.seat,phase:r.phase,policy:r.policy,strategy:r.strategy,source:r.source,reason:r.reason,
          config:r.config,key:r.key
        }));
        settle(room,actions,beforeRound,report);
      }).catch(error=>{
        // 不重复结算可能已经写入历史的回合。
        if(rooms.get(room.code)!==room||room.state!==st) return;
        room.deciding=null;
        console.error("[AI] 回合结算失败",room.code,round,error);
        broadcast(room,{type:"error",msg:"回合结算失败，请房主结束本局后重开。"});
      });
      return;
    }
    const actions = st.players.map(function (p, i) {
      if (!p.alive) return {type:"noop"};
      const slot = room.slots[i];
      // 机器座位，或掉线的人类座位 → 由 AI 托管
      if (slot && (slot.type === "ai" || slot.connected === false)) return AI.choose(st, p.id, Math.random, room.aiSeed);
      return room.moves.get(i) || { type: "noop" };
    });

    settle(room,actions,beforeRound,null);
  }

  function settle(room,actions,beforeRound,report) {
    const st=room.state;
    room.aiReport=report;
    room.beforeRound=beforeRound;
    const before=clonePlayers(st.players);
    Engine.resolveRound(st, actions);
    room.moves.clear();
    room.snapshots = room.snapshots || [];
    const sources=room.beforeRound.map(p=>p.isAI?"ai":"manual");
    const snapshot=Files.snapshot(st,before,room.roundStart,sources);
    if(report) snapshot.ai=report;
    room.snapshots.push(snapshot);
    const last = st.lastRound; // beginRound 会清掉 lastRound，先保存
    room.lastResult = last;

    if (st.phase === "gameover") return finishGame(room);

    Engine.beginRound(st);
    room.roundStart=clonePlayers(st.players);
    broadcastRound(room, last);
    updatePacing(room);
  }

  function preview(room) {
    return Engine.createGame({mode:"online",ruleset:room.ruleset,players:room.slots.map(s=>({
      id:"p"+(s.seat+1),name:s.name,isAI:s.type==="ai"
    }))});
  }

  function tryStart(room) {
    if(room.preparing) return;
    if (room.started) return sendTo(room.ownerId, { type: "error", msg: "游戏已经开始了。" });
    if (room.slots.length < 2) return sendTo(room.ownerId, { type: "error", msg: "至少需要 2 个座位才能开始。" });
    const emptyPlayer = room.slots.find(function (s) { return s.type === "player" && !s.taken; });
    if (emptyPlayer) return sendTo(room.ownerId, { type: "error", msg: "还有玩家空位没有加入。" });

    const state=preview(room);
    const seats=room.slots.map(s=>s.type==="ai"?Plan.preference(s.ai):null);
    const routed=room.modern||room.slots.some(s=>s.ai);
    if(routed) {
      const fail=msg=>sendTo(room.ownerId,{type:"error",msg});
      try {
        for(const c of seats) if(c) SeatAI.validate(state,c);
        if(room.slots.some(s=>s.ai?.duel==="table")&&(options.unavailableTables?.has(state.ruleset)||!AI.strategies.table.isReady(state.ruleset)))
          throw Error("服务器双人表未就绪，请检查模型或更换双人策略");
      } catch(e) {return fail(e.message);}
      const needsDP=seats.some(c=>c?.duel==="dp-lp"||R.isD(c?.multi));
      const lock=seats.some(c=>Plan.automatic(c)||["dp-table","cfr"].includes(c?.duel));
      if(lock||needsDP||seats.some(c=>[c?.multi,c?.duel].includes("ppo96"))) {
        const token=room.preparing={};
        const ready=lock?SeatAI.lock(state,seats,()=>room.preparing!==token):needsDP?SeatAI.prepare(state,seats,()=>room.preparing!==token):R.prepare(state,seats);
        ready.then(resolved=>{
          if(rooms.get(room.code)!==room||room.preparing!==token) return;
          room.preparing=null;
          begin(room,state,lock?resolved:seats,routed);
        },e=>{
          if(rooms.get(room.code)!==room||room.preparing!==token) return;
          room.preparing=null;
          console.warn("[AI]",e.message);
          fail(lock?"指定策略未就绪，请检查模型或改选自动选择":needsDP?"DP-LP 或同局模型加载或校验失败，请检查服务器模型":"PPO 96 加载或校验失败，请检查服务器模型");
        });
        return;
      }
    }
    begin(room,state,seats,routed);
  }

  function begin(room,state,seats,routed) {
    if (room.autoTimer) { clearTimeout(room.autoTimer); room.autoTimer = null; }
    room.state=state;
    room.routed=routed;
    room.aiReport=null;
    room.endedByOwner=false;
    // 每次开局独立采样，断线重连保留原种子。服务端 --seed 可复现整个序列。
    room.aiSeed = Math.floor(Math.random()*0x100000000);
    room.aiSetup=routed?{...Files.position(state,{seed:room.aiSeed,controls:seats.map(ai=>
      ai?{default:"ai",ai,preset:null}:{default:"manual",preset:null})}),randomProtocol:"match-v1"}:null;
    room.initialPlayers = clonePlayers(room.state.players);
    room.roundStart = room.initialPlayers;
    room.snapshots = [];
    room.started = true;
    room.moves = new Map();
    room.spectatorPause = false;

    broadcast(room, { type: "game_started", players: playersPayload(room), maxRounds: room.state.maxRounds });
    broadcastRound(room, null);
    updatePacing(room);
  }

  function saveRoom(room, socketId) {
    try {
      fs.mkdirSync(saveDir, { recursive: true });
      const now = new Date();
      const pad = function (n) { return String(n).padStart(2, "0"); };
      const name = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
        "_" + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + ".json";
      let file=path.join(saveDir,name);
      const data=Files.stringify(roomMatch(room));
      // 同一秒内来自不同房间或多位玩家的保存请求不能互相覆盖。
      try {fs.writeFileSync(file,data,{encoding:"utf8",flag:"wx"});}
      catch(e) {
        if(e.code!=="EEXIST") throw e;
        file=path.join(saveDir,name.slice(0,-5)+"_"+crypto.randomUUID()+".json");
        fs.writeFileSync(file,data,{encoding:"utf8",flag:"wx"});
      }
      sendTo(socketId, { type: "save_ok", file: file });
    } catch (error) {
      sendTo(socketId, { type: "error", msg: "保存失败：" + error.message });
    }
  }

  /* ---------------- 消息处理 ---------------- */

  function handle(socketId, message) {
    if (!message || typeof message.type !== "string") return;
    const type = message.type;
    if((type==="create"||type==="join")&&message.name!=null&&typeof message.name!=="string")
      return sendTo(socketId,{type:"error",msg:"请输入有效昵称。"});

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
        modern:message.aiVersion===1,
        ruleset: message.ruleset === "melee" ? "melee" : "standard",
        ownerId: socketId,
        closeAfterGame:false,
        password: message.password ? String(message.password) : null,
        spectatorPause: false,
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
        id: "s" + (room.slotSerial=(room.slotSerial||1)+1),
        ai:slotType==="ai"&&message.aiVersion===1?(message.autoSeats===true?Plan.fresh():R.normalize({multi:"hard",duel:"same"})):undefined,
        type: slotType,
        name: slotType === "ai" ? nextAIName(room) : "玩家 " + (seat + 1),
        taken: slotType === "ai",
        socketId: null,
        seat: seat,
        connected: slotType === "ai",
        token: null,
      };
      room.slots.push(slot);
      renumber(room);
      broadcastLobby(room);
      return;
    }

    if(type==="set_ai") {
      const room=roomOf(socketId);
      const fail=msg=>sendTo(socketId,{type:"error",msg});
      if(!room||room.ownerId!==socketId||room.started) return fail("仅房主可在大厅配置策略");
      const slot=room.slots.find(s=>s.id===message.slotId&&s.type==="ai");
      if(!slot) return fail("电脑座位不存在");
      try {slot.ai=SeatAI.validate(preview(room),message.ai);}
      catch(e) {return fail(e.message);}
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
        const reconnectable = s.type === "player";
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
          type: "gameover",endedByOwner:!!room.endedByOwner,aiReport:room.aiReport,
          ruleset: room.state.ruleset,
          seat: slot.seat,
          winner: room.state.winner,
          ranking: room.state.ranking,
          players: playersPayload(room),
          lastRound: room.lastResult || null,
          isOwner: room.ownerId === socketId,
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
      room.deciding=room.pendingAI=room.aiSetup=room.aiReport=null;
      room.closeAfterGame=false;
      room.beforeRound=null;
      room.state = null;
      room.lastResult = null;
      room.initialPlayers = null;
      room.roundStart = null;
      room.snapshots = [];
      room.moves.clear();

      // 重开时，掉线的人类座位正式转为机器（不能一直占着玩家位）
      room.slots.forEach(function (s) {
        if (s.type === "player" && s.connected === false) {
          s.type = "ai";
          s.name = nextAIName(room);
          s.taken = true;
          s.socketId = null;
          s.token = null;
        }
      });
      broadcastLobby(room);
      return;
    }

    /* 给机器角色随机一个名字（78 个英文名池） */
    if (type === "rename_ai") {
      const room = roomOf(socketId);
      if (!room || room.ownerId !== socketId) {
        return sendTo(socketId, { type: "error", msg: "只有房主可以给机器角色改名。" });
      }
      if (room.started) return sendTo(socketId,{type:"error",msg:"只能在大厅更换机器名字。"});
      const seat = Number(message.seat);
      const slot = room.slots[seat];
      if (!slot || slot.type !== "ai") {
        return sendTo(socketId, { type: "error", msg: "只有机器角色可以随机名字。" });
      }
      const used = new Set(room.slots.map(function (s) { return s.name; }));
      const picked = Names.randomName(used, Math.random);
      if (!picked) return sendTo(socketId, { type: "error", msg: "名字池已经用完了。" });
      slot.name = picked;
      broadcastLobby(room);
      return;
    }

    if (type === "save_game") {
      const room = roomOf(socketId);
      if (!room || !room.state) {
        return sendTo(socketId, { type: "error", msg: "当前没有可保存的对局。" });
      }
      saveRoom(room, socketId);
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
      room.spectatorPause = false;
      room.deciding=null;
      room.endedByOwner=true;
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
      if (!info || room.deciding || room.state.phase !== "choosing") return;

      const seat = message.seat != null ? Number(message.seat) : info.seat;
      const slot = room.slots[seat];
      if (seat !== info.seat || !slot || slot.type !== "player" ||
          slot.socketId !== socketId || slot.connected === false) return;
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
      if(!room.deciding) room.moves.delete(slot.seat);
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
        else if (!voluntarilyLeft && slot.token) room.ownerResumeToken = slot.token;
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
