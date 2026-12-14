"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRoomSystem } = require("../js/server/rooms.js");
const AI = require("../js/ai.js");
const Names = require("../js/data/names.js");

/* ------------------------------------------------------------------ *
 * 测试辅助：捕获发送
 * ------------------------------------------------------------------ */

function makeSystem(opts) {
  const out = [];
  const sys = createRoomSystem(function (socketId, obj) {
    out.push({ socketId: socketId, obj: obj });
  }, opts);
  function sent(type) {
    return out.filter(function (x) { return x.obj.type === type; }).map(function (x) { return x.obj; });
  }
  function lastFor(socketId, type) {
    for (let i = out.length - 1; i >= 0; i--) {
      if (out[i].socketId === socketId && out[i].obj.type === type) return out[i].obj;
    }
    return null;
  }
  function clear() { out.length = 0; }
  return { sys: sys, out: out, sent: sent, lastFor: lastFor, clear: clear };
}

const owner = "s1";
const p2 = "s2";

for (const [ruleset, cap] of [["standard", 25], ["melee", 6]]) {
  test("联机 " + ruleset + "：模式贯穿建房、重连、终局和重开", t => {
    const { sys, lastFor } = makeSystem();
    t.after(() => sys._clearTimers());
    sys.handle(owner, { type: "create", name: "房主", ruleset });
    sys.handle(owner, { type: "add_slot", slotType: "player" });
    const { code, token: ownerToken } = lastFor(owner, "room_state");
    sys.handle(p2, { type: "join", code, name: "玩家" });
    const joined = lastFor(p2, "room_state");
    assert.equal(joined.ruleset, ruleset);
    sys.handle(owner, { type: "start" });
    assert.equal(lastFor(p2, "game_started").maxRounds, 25);
    assert.equal(lastFor(p2, "round_state").ruleset, ruleset);
    sys.onDisconnect(p2);
    const rejoined = "s3";
    sys.handle(rejoined, { type: "reconnect", code, token: joined.token });
    assert.equal(lastFor(rejoined, "round_state").ruleset, ruleset);
    sys.handle(owner, { type: "admin_mode", enabled: true });
    sys.handle(owner, { type: "admin_set_zan", seat: 0, zan: 2 });
    sys.handle(owner, { type: "admin_set_zan", seat: 0, zan: 99 });
    assert.equal(lastFor(rejoined, "round_state").players[0].zan, cap);
    for (let round = 1; round <= 25; round++) {
      for (const seat of [owner, rejoined]) {
        sys.handle(seat, { type: "move", action: { type: "defense" } });
      }
    }
    const result = lastFor(rejoined, "gameover");
    assert.equal(result.history.length, 25);
    const {archive,initialPlayers,snapshots,history}=result;
    const saved=require("../js/game-files.js").readMatch({...archive,initialPlayers,snapshots,history});
    assert.equal(saved.usedAdmin,true);
    assert.equal(saved.snapshots[0].before[0].zan,cap);
    assert.deepEqual(saved.snapshots[0].changes,[{playerId:"p1",field:"zan",before:0,after:cap}]);
    assert.deepEqual(saved.snapshots[1].changes,[]);
    assert.ok(!JSON.stringify(saved).includes(ownerToken));
    assert.equal(result.winner, "p1");
    assert.deepEqual(result.ranking.map(row => row.rank), [1, 2]);
    sys.onDisconnect(owner);
    const returningOwner = "s4";
    sys.handle(returningOwner, { type: "reconnect", code, token: ownerToken });
    assert.equal(lastFor(returningOwner, "gameover").isOwner, true);
    assert.equal(lastFor(returningOwner, "gameover").ruleset, ruleset);
    assert.equal(result.history[24].events.at(-1).reason, "limit");
    assert.deepEqual(lastFor(returningOwner, "gameover").history, result.history);
    sys.handle(returningOwner, { type: "restart" });
    assert.equal(lastFor(rejoined, "room_state").ruleset, ruleset);
    sys.handle(returningOwner, { type: "start" });
    assert.equal(lastFor(rejoined, "round_state").ruleset, ruleset);
    assert.equal(lastFor(rejoined, "round_state").round, 1);
  });
}

test("房主建房 → 加机器/玩家位 → 玩家加入 → 开局", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  let state = t.lastFor(owner, "room_state");
  assert.ok(state);
  assert.equal(state.code.length, 4);
  assert.equal(state.slots.length, 1);
  assert.equal(state.slots[0].type, "player");
  assert.equal(state.slots[0].taken, true);

  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  state = t.lastFor(owner, "room_state");
  assert.equal(state.slots.length, 3);
  assert.equal(state.slots[1].type, "ai");
  assert.equal(state.slots[2].type, "player");
  assert.equal(state.slots[2].taken, false);

  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  const p2State = t.lastFor(p2, "room_state");
  assert.ok(p2State);
  assert.equal(p2State.seat, 2, "小明应坐在第一个玩家空位（座位 2）");
  assert.equal(p2State.slots[2].taken, true);

  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  const started = t.lastFor(owner, "game_started");
  assert.ok(started);
  assert.equal(started.players.length, 3);
  assert.equal(started.players[1].isAI, true);
  assert.equal(started.players[2].name, "小明");

  const round = t.lastFor(owner, "round_state");
  assert.ok(round);
  assert.equal(round.round, 1);
  assert.equal(round.players.length, 3);

  t.clear();
});

test("玩家加入后，房主不能移除已占用的玩家位；可以移除 AI 位", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  let state = t.lastFor(owner, "room_state");
  const playerSlotId = state.slots[1].id;

  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  t.clear();

  sys.handle(owner, { type: "remove_slot", slotId: playerSlotId });
  const err = t.sent("error").pop();
  assert.ok(err, "移除已占用的玩家位应报错");

  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  state = t.lastFor(owner, "room_state");
  const aiSlotId = state.slots.find(function (s) { return s.type === "ai"; }).id;
  sys.handle(owner, { type: "remove_slot", slotId: aiSlotId });
  state = t.lastFor(owner, "room_state");
  assert.equal(state.slots.length, 2, "AI 位应能移除");
});

test("一回合：两个真人出招 → AI 自动出招 → 结算 → 进入下一回合", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  t.clear();

  sys.handle(owner, { type: "move", action: { type: "zan" } });
  assert.equal(t.sent("round_state").length, 0, "还差小明未出招");

  sys.handle(p2, { type: "move", action: { type: "zan" } });
  const round = t.lastFor(owner, "round_state");
  assert.ok(round, "双方出招后应结算并广播下一回合");
  assert.equal(round.round, 2);
  assert.ok(round.lastRound, "round_state 应带上上一回合的 lastRound");
  assert.equal(round.lastRound.actions.length, 3, "三个座位都要有动作");

  t.sys._clearTimers();
});

test("回合超时：没出招的真人按无行动处理", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  t.clear();

  sys.handle(owner, { type: "move", action: { type: "zan" } });
  sys._forceTimeout(state.code); // 小明超时 → 无行动，直接结算

  const round = t.lastFor(owner, "round_state");
  assert.ok(round);
  assert.equal(round.round, 2);

  t.sys._clearTimers();
});

test("游戏中真人断线 → 座位转为 AI 托管，对局继续", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  t.clear();

  // 小明断线（还没出招）
  sys.onDisconnect(p2);
  const left = t.sent("player_left").pop();
  assert.ok(left, "应广播 player_left");
  assert.equal(left.seat, 2, "left=" + JSON.stringify(left));

  // 房主出招；此时真人只剩房主，出招后立即结算
  sys.handle(owner, { type: "move", action: { type: "zan" } });
  const round = t.lastFor(owner, "round_state");
  assert.ok(round, "断线座位转 AI 后对局继续");
  assert.equal(round.round, 2);

  t.sys._clearTimers();
});

test("大厅里房主离开会转让房主；没人则关房", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });

  sys.onDisconnect(owner);
  const p2State = t.lastFor(p2, "room_state");
  assert.equal(p2State.isOwner, true, "小明应接管房主");

  // 小明也离开 → 关房
  sys.onDisconnect(p2);
  const closed = t.sent("room_closed").pop();
  assert.ok(closed);
});

test("房间密码：错误密码不能加入，正确密码可以", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主", password: "1234" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state2 = t.lastFor(owner, "room_state");

  sys.handle(p2, { type: "join", code: state2.code, name: "小明", password: "0000" });
  const err = t.sent("error").pop();
  assert.ok(err);
  assert.equal(err.msg, "房间密码错误。");

  sys.handle(p2, { type: "join", code: state2.code, name: "小明", password: "1234" });
  const joined = t.lastFor(p2, "room_state");
  assert.ok(joined);
  assert.equal(joined.seat, 1);
});

test("游戏中断线后可以用 token 重连回原座位", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  const token = t.lastFor(p2, "room_state").token;
  assert.ok(token, "加入后应拿到重连 token");

  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  t.clear();

  // 小明掉线 → AI 托管；房主出招后结算
  sys.onDisconnect(p2);
  sys.handle(owner, { type: "move", action: { type: "zan" } });
  const round = t.lastFor(owner, "round_state");
  assert.ok(round);
  assert.equal(round.round, 2);

  // 新 socket 用 token 重连
  const p2b = "s3";
  sys.handle(p2b, { type: "reconnect", code: state.code, token: token });
  const resumed = t.lastFor(p2b, "round_state");
  assert.ok(resumed, "重连后应收到当前回合状态");
  assert.equal(resumed.seat, 2);
  assert.equal(resumed.lastRound.eventsVersion, 1);
  assert.deepEqual(resumed.lastRound.events, round.lastRound.events);
  assert.equal(resumed.players[2].connected, true);
  assert.equal(resumed.players[2].isAI, false);

  const back = t.sent("player_reconnected").pop();
  assert.ok(back);
  assert.equal(back.seat, 2);

  t.sys._clearTimers();
});

test("无效的重连 token 返回 RECONNECT_FAIL", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  const state = t.lastFor(owner, "room_state");
  sys.handle("s9", { type: "reconnect", code: state.code, token: "bad-token" });
  const err = t.sent("error").pop();
  assert.ok(err);
  assert.equal(err.code, "RECONNECT_FAIL");
});

test("房间最多 8 个座位", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  for (let i = 0; i < 7; i++) {
    sys.handle(owner, { type: "add_slot", slotType: "ai" });
  }
  let state = t.lastFor(owner, "room_state");
  assert.equal(state.slots.length, 8);

  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  const err = t.sent("error").pop();
  assert.ok(err);
  assert.equal(err.msg, "最多 8 个座位。");
});

test("有人阵亡后不会阻塞其他玩家结算", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  const room = sys.rooms.get(state.code);
  // 小明阵亡（客户端不会再出招），房主出招后应直接结算
  room.state.players[2].alive = false;
  room.state.players[2].hp = 0;

  t.clear();
  sys.handle(owner, { type: "move", action: { type: "zan" } });
  const round = t.lastFor(owner, "round_state");
  assert.ok(round, "阵亡玩家不应阻塞结算");
  assert.equal(round.round, 2);

  t.sys._clearTimers();
});

test("只剩机器时会自动推进，不会卡住", async function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  const room = sys.rooms.get(state.code);
  // 给两个机器加高血量，确保它们不会在测试的几回合内互相打死
  room.state.players[1].hp = 100;
  room.state.players[1].maxHp = 100;
  room.state.players[2].hp = 100;
  room.state.players[2].maxHp = 100;
  // 两个真人玩家都阵亡，且没有观众在线，只剩两个机器
  room.state.players[0].alive = false;
  room.state.players[0].hp = 0;
  room.state.players[3].alive = false;
  room.state.players[3].hp = 0;
  sys.onDisconnect(owner);
  sys.onDisconnect(p2);

  sys._forceTimeout(state.code);
  const roundAfter = room.state.round;
  await new Promise(function (resolve) { setTimeout(resolve, 350); });

  assert.ok(room.state.round > roundAfter || room.state.phase === "gameover", "只剩机器时应继续推进或直接结束，不能卡住");
  t.sys._clearTimers();
});

test("房间：机器座位可以配置人格", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai", personality: "default" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  assert.equal(state.slots[1].personality, "default");
  assert.equal(state.slots[1].personalityName, "默认");

  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  const round = t.lastFor(owner, "round_state");
  assert.equal(round.players[1].personality, "default");
  assert.equal(round.players[1].personalityName, "默认");
  assert.equal(round.players[1].isAI, true);
});

test("管理员模式：改攒、改人格、切换控制、强制结算", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai", personality: "default" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  const room = sys.rooms.get(state.code);
  sys.handle(owner, { type: "admin_mode", enabled: true });

  // 改攒
  sys.handle(owner, { type: "admin_set_zan", seat: 1, zan: 7 });
  assert.equal(room.state.players[1].zan, 7);

  // 改人格
  sys.handle(owner, { type: "admin_set_personality", seat: 1, personality: "default" });
  assert.equal(room.slots[1].personality, "default");
  assert.equal(room.state.players[1].personality, "default");

  // 房主切换到机器座位
  sys.handle(owner, { type: "admin_switch", seat: 1 });
  const ownerInfo = t.lastFor(owner, "round_state");
  assert.equal(ownerInfo.seat, 1, "房主应接管机器座位");
  assert.equal(ownerInfo.players[0].isAI, true, "原座位应交给 AI");
  assert.equal(ownerInfo.players[1].isAI, false, "目标座位应由房主操作");

  // 房主出招，小明未出招 → 强制结算
  sys.handle(owner, { type: "move", action: { type: "zan" } });
  sys.handle(owner, { type: "admin_force_resolve" });
  const after = t.lastFor(owner, "round_state");
  assert.ok(after);
  assert.equal(after.round, 2);

  t.sys._clearTimers();
});

test("管理员模式：对局结束后保存对局数据", function () {
  const saveDir = path.join(os.tmpdir(), "bobozan-saves-" + Date.now());
  const t = makeSystem({ saveDir: saveDir });
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "admin_mode", enabled: true });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  // 固定 AI 座位为 noop，避免它随机“吸”掉自爆导致结果不稳定
  sys.handle(owner, { type: "admin_switch_role", seat: 1 });
  sys.handle(owner, { type: "admin_set_move", seat: 1, action: { type: "noop" } });

  // 房主自爆 → 房主死亡，AI 存活 → 对局结束
  sys.handle(owner, { type: "move", action: { type: "selfdestruct" } });
  const gameover = t.sent("gameover").pop();
  assert.ok(gameover, "应收到 gameover");

  sys.handle(owner, { type: "admin_save" });
  const ok = t.sent("save_ok").pop();
  assert.ok(ok, "应返回 save_ok");
  assert.ok(ok.file && fs.existsSync(ok.file), "保存文件应存在");
  const data = JSON.parse(fs.readFileSync(ok.file, "utf8"));
  assert.ok(Array.isArray(data.history));
  assert.equal(data.winner, "p2");
});

test("管理员可以同时接管多个机器并分别出招", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  sys.handle(owner, { type: "admin_mode", enabled: true });

  sys.handle(owner, { type: "admin_take", seat: 1 });
  sys.handle(owner, { type: "admin_take", seat: 2 });
  const room = sys.rooms.get(state.code);
  assert.equal(room.adminSeats.size, 2);

  sys.handle(owner, { type: "move", seat: 0, action: { type: "zan" } });
  sys.handle(owner, { type: "move", seat: 1, action: { type: "zan" } });
  sys.handle(owner, { type: "move", seat: 2, action: { type: "zan" } });

  const round = t.lastFor(owner, "round_state");
  assert.ok(round);
  assert.equal(round.round, 2);
  t.sys._clearTimers();
});

test("普通成员也可以随时保存对局", function () {
  const saveDir = path.join(os.tmpdir(), "bobozan-saves-any-" + Date.now());
  const t = makeSystem({ saveDir: saveDir });
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  sys.handle(owner,{type:"admin_mode",enabled:true});
  for(const hp of [4,3,5]) sys.handle(owner,{type:"admin_set_hp",seat:0,hp});
  sys.handle(owner,{type:"move",action:{type:"selfdestruct"}});
  sys.handle(p2, { type: "save_game" });
  const ok = t.sent("save_ok").pop();
  assert.ok(ok && fs.existsSync(ok.file), "普通成员也能保存");
  const raw=fs.readFileSync(ok.file,"utf8");
  const file=require("../js/game-files.js").readMatch(raw);
  assert.deepEqual(file.currentChanges,[{playerId:"p1",field:"hp",before:6,after:5}]);
  assert.equal(file.players[0].hp,5);
  assert.ok(!raw.includes("selfdestruct") && !raw.includes(state.token));
  t.sys._clearTimers();
});

test("房主可以直接结束未完成的对局", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  sys.handle(owner, { type: "end_game" });
  const over = t.sent("gameover").pop();
  assert.ok(over, "应广播 gameover");
  assert.ok(Array.isArray(over.ranking));
  assert.equal(over.ranking.length, 2);
  t.sys._clearTimers();
});

test("房主可以关闭房间并通知所有成员", function () {
  const t = makeSystem();
  const sys = t.sys;
  sys.handle(owner, { type: "create", name: "房主" });
  const code = t.lastFor(owner, "room_state").code;
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  sys.handle(p2, { type: "join", code: code, name: "玩家" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  sys.handle(p2, { type: "close_room" });
  const denied = t.sent("error").pop();
  assert.ok(denied && /房主/.test(denied.msg || ""), "非房主关闭应被拒绝");

  sys.handle(owner, { type: "close_room" });
  const closed = t.sent("room_closed").pop();
  assert.ok(closed, "应广播 room_closed");
  t.sys._clearTimers();
});

/* ------------------------------------------------------------------ *
 * 管理员模式重写（ver26.11.09）
 * ------------------------------------------------------------------ */

test("管理员模式：房主自动成为管理，并广播角色与修改开关", function () {
  const t = makeSystem();
  const sys = t.sys;
  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "admin_mode", enabled: true });
  const state = t.lastFor(owner, "room_state");
  assert.equal(state.slots[0].type, "manager");
  assert.equal(state.roles[0], "manager");
  assert.equal(state.adminSuper, false);
  assert.equal(state.modifyHp, true);
  assert.equal(state.modifySkill, true);
  t.sys._clearTimers();
});

test("管理员模式：关闭攒&HP修改后拒绝改值，重新打开后恢复", function () {
  const t = makeSystem();
  const sys = t.sys;
  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  sys.handle(owner, { type: "admin_mode", enabled: true });

  sys.handle(owner, { type: "admin_set_modify", hp: false });
  sys.handle(owner, { type: "admin_set_hp", seat: 0, hp: 3 });
  let err = t.sent("error").pop();
  assert.ok(err && /修改已关闭/.test(err.msg), "关闭后应拒绝改 HP");

  sys.handle(owner, { type: "admin_set_modify", hp: true });
  sys.handle(owner, { type: "admin_set_hp", seat: 0, hp: 3 });
  const round = t.lastFor(owner, "round_state");
  assert.equal(round.modifyHp, true);
  const room = sys.rooms.get(t.lastFor(owner, "room_state") ? t.lastFor(owner, "room_state").code : round.code);
  t.sys._clearTimers();
});

test("管理员模式：Shift+左键的服务器语义——机器↔管理↔机器", function () {
  const t = makeSystem();
  const sys = t.sys;
  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai", personality: "default" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  const code = t.lastFor(owner, "room_state").code;
  sys.handle(owner, { type: "admin_mode", enabled: true });

  sys.handle(owner, { type: "admin_switch_role", seat: 1 });
  const room = sys.rooms.get(code);
  assert.equal(room.slots[1].type, "manager");
  assert.equal(room.slots[1].prevPersonality, "default");

  // 管理 → 机器：继承原人格
  sys.handle(owner, { type: "admin_switch_role", seat: 1, mode: "inherit" });
  assert.equal(room.slots[1].type, "ai");
  assert.equal(room.slots[1].personality, "default");

  // 管理 → 机器：随机人格
  sys.handle(owner, { type: "admin_switch_role", seat: 1 });
  sys.handle(owner, { type: "admin_switch_role", seat: 1, mode: "random" });
  assert.equal(room.slots[1].type, "ai");
  assert.ok(room.slots[1].personality);

  t.sys._clearTimers();
});

test("管理员模式：技能修改只对管理角色开放，并受开关控制", function () {
  const t = makeSystem();
  const sys = t.sys;
  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  sys.handle(owner, { type: "admin_mode", enabled: true });

  // 机器角色不能直接改技能
  sys.handle(owner, { type: "admin_set_move", seat: 1, action: { type: "zan" } });
  let err = t.sent("error").pop();
  assert.ok(err && /管理/.test(err.msg), "机器角色应提示先切换");

  sys.handle(owner, { type: "admin_switch_role", seat: 1 });
  sys.handle(owner, { type: "admin_set_modify", skill: false });
  sys.handle(owner, { type: "admin_set_move", seat: 1, action: { type: "zan" } });
  err = t.sent("error").pop();
  assert.ok(err && /技能修改已关闭/.test(err.msg));

  sys.handle(owner, { type: "admin_set_modify", skill: true });
  sys.handle(owner, { type: "admin_set_move", seat: 1, action: { type: "zan" } });
  const received = t.sent("move_received").pop();
  assert.ok(received && received.seat === 1);

  t.sys._clearTimers();
});

test("管理员模式：在线玩家不能直接切换，超级管理员可强制接管", function () {
  const t = makeSystem();
  const sys = t.sys;
  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  let state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  sys.handle(owner, { type: "admin_mode", enabled: true });

  sys.handle(owner, { type: "admin_switch_role", seat: 1 });
  let err = t.sent("error").pop();
  assert.ok(err && /在线/.test(err.msg), "在线玩家应被拒绝");

  sys.handle(owner, { type: "admin_super", enabled: true });
  sys.handle(owner, { type: "admin_switch_role", seat: 1, force: true });
  const room = sys.rooms.get(state.code);
  assert.equal(room.slots[1].type, "manager");

  t.sys._clearTimers();
});

test("管理员模式：超级管理员在本局结束后自动退出", function () {
  const t = makeSystem();
  const sys = t.sys;
  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  sys.handle(owner, { type: "admin_mode", enabled: true });
  sys.handle(owner, { type: "admin_super", enabled: true });

  const code = t.lastFor(owner, "room_state").code;
  const room = sys.rooms.get(code);
  assert.equal(room.adminSuper, true);

  sys.handle(owner, { type: "move", action: { type: "selfdestruct" } });
  assert.equal(room.state.phase, "gameover");
  assert.equal(room.adminSuper, false, "对局结束后超级管理员应自动退出");

  t.sys._clearTimers();
});

test("机器名字：78 个名字池完整且可随机加载", function () {
  assert.equal(Names.NAMES.length, 78);
  assert.equal(new Set(Names.NAMES).size, 78);
  assert.equal(Names.NAMES[0][0], "A");
  assert.equal(Names.NAMES[77][0], "Z");

  const t = makeSystem();
  const sys = t.sys;
  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  const before = t.lastFor(owner, "room_state").slots[1].name;
  sys.handle(owner, { type: "admin_rename_ai", seat: 1 });
  const after = t.lastFor(owner, "room_state").slots[1].name;
  assert.notEqual(after, before);
  assert.ok(Names.NAMES.indexOf(after) >= 0, "新名字应来自 78 名字池");

  t.sys._clearTimers();
});

test("随机种子：mulberry32 同种子可复现、不同种子不同", function () {
  const { mulberry32 } = require("../js/server/random.js");
  const a = mulberry32(12345);
  const b = mulberry32(12345);
  const c = mulberry32(54321);
  const seqA = [a(), a(), a(), a()];
  const seqB = [b(), b(), b(), b()];
  const seqC = [c(), c(), c(), c()];
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  seqA.forEach(function (n) { assert.ok(n >= 0 && n < 1); });
});

/* ------------------------------------------------------------------ *
 * 观看模式：所有真人阵亡后暂停，由观众推进（ver26.11.09）
 * ------------------------------------------------------------------ */

test("观看模式：真人全灭但仍有观众时暂停 AI 对局，next_round 手动推进", function (testContext) {
  const t = makeSystem();
  const sys = t.sys;
  testContext.after(() => sys._clearTimers());
  testContext.mock.method(AI, "choose", () => ({ type: "defense" }));

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  const room = sys.rooms.get(state.code);
  // 给 AI 高血量，并留 3 个 AI，避免“吸自爆”导致只剩 1 个 AI 提前 gameover
  [2, 3, 4].forEach(function (seat) {
    room.state.players[seat].hp = 100;
    room.state.players[seat].maxHp = 100;
  });

  // 两个真人同时自爆 → 两个 AI 存活，进入观看模式
  sys.handle(owner, { type: "move", action: { type: "selfdestruct" } });
  sys.handle(p2, { type: "move", action: { type: "selfdestruct" } });

  const round = t.lastFor(owner, "round_state");
  assert.equal(room.state.round, 2);
  assert.equal(room.spectatorPause, true, "应暂停等待观众");
  assert.equal(round.spectatorMode, true);
  assert.equal(round.paused, true);
  assert.ok(!room.autoTimer, "有观众时不应自动推进");
  assert.ok(!room.roundTimer, "观看模式不应保留 90 秒 timer");

  // 观众点下一回合 → 只推进一回合，然后继续暂停
  sys.handle(owner, { type: "next_round" });
  assert.equal(room.state.round, 3);
  assert.equal(room.spectatorPause, true);

  // 所有人离开 → 恢复自动推进
  sys.onDisconnect(owner);
  sys.onDisconnect(p2);
  assert.equal(room.socketIds.size, 0);
  t.sys._clearTimers();
});

test("观看模式：无观众时仍自动推进，不会卡住", function () {
  const saveDir = path.join(os.tmpdir(), "bobozan-watch-" + Date.now());
  const t = makeSystem({ saveDir: saveDir });
  const sys = t.sys;
  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  sys.handle(owner, { type: "leave" });
  sys.handle(p2, { type: "leave" });
  const room = sys.rooms.get(state.code);
  assert.ok(room);
  assert.equal(room.socketIds.size, 0);
  // 没有观众时，autoTimer 会安排自动推进（或已立即推进）
  assert.ok(room.autoTimer || room.state.round > 1 || room.state.phase === "gameover");
  t.sys._clearTimers();
});

/* ------------------------------------------------------------------ *
 * 自定义房间号
 * ------------------------------------------------------------------ */

test("房间号：可以自填，未填随机，重复/非法会被拒绝", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主", code: "room1" });
  let state = t.lastFor(owner, "room_state");
  assert.equal(state.code, "ROOM1", "自填房间号会转大写");

  // 重复
  sys.handle(p2, { type: "create", name: "第二", code: "ROOM1" });
  let err = t.sent("error").pop();
  assert.ok(err && /占用/.test(err.msg));

  // 非法
  sys.handle(otherSocket(), { type: "create", name: "第三", code: "A!" });
  err = t.sent("error").pop();
  assert.ok(err && /字母或数字/.test(err.msg));

  // 未填 → 随机 4 位
  const t2 = makeSystem();
  t2.sys.handle(owner, { type: "create", name: "随机" });
  const randomState = t2.lastFor(owner, "room_state");
  assert.equal(randomState.code.length, 4);

  t.sys._clearTimers();
  t2.sys._clearTimers();
});

function otherSocket() {
  return "s9";
}

test("复盘数据：新存档包含初始玩家、每回合快照和完整历史", function () {
  const saveDir = path.join(os.tmpdir(), "bobozan-replay-" + Date.now());
  const t = makeSystem({ saveDir: saveDir });
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  sys.handle(owner, { type: "move", action: { type: "zan" } });
  const round = t.lastFor(owner, "round_state");
  assert.ok(round);
  assert.equal(round.round, 2);

  sys.handle(owner, { type: "save_game" });
  const ok = t.sent("save_ok").pop();
  assert.ok(ok && fs.existsSync(ok.file));
  const data = JSON.parse(fs.readFileSync(ok.file, "utf8"));

  assert.ok(Array.isArray(data.initialPlayers) && data.initialPlayers.length === 2);
  assert.ok(Array.isArray(data.snapshots) && data.snapshots.length === 1);
  assert.equal(data.snapshots[0].round, 1);
  assert.equal(data.snapshots[0].players.length, 2);
  assert.ok(Array.isArray(data.history) && data.history.length === 1);

  t.sys._clearTimers();
});

test("重连：round_state 与 gameover 都带 isOwner，结束时仍能识别房主", function () {
  const saveDir = path.join(os.tmpdir(), "bobozan-reconnect-owner-" + Date.now());
  const t = makeSystem({ saveDir: saveDir });
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  const state = t.lastFor(owner, "room_state");
  const token = state.token;
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  // 打一回合，产生快照
  sys.handle(owner, { type: "move", action: { type: "zan" } });
  assert.equal(t.lastFor(owner, "round_state").isOwner, true, "进行中的 round_state 应带 isOwner");

  // 结束并断线，再用 token 重连到已结束的房间
  sys.handle(owner, { type: "end_game" });
  sys.onDisconnect(owner);
  sys._clearTimers();
  sys.handle(owner, { type: "reconnect", code: state.code, token: token });

  const over = t.lastFor(owner, "gameover");
  assert.ok(over, "重连到已结束房间应收到 gameover");
  assert.equal(over.isOwner, true, "重连后仍应识别房主");
  assert.ok(Array.isArray(over.snapshots) && over.snapshots.length >= 1, "gameover 应带复盘快照");
  assert.ok(Array.isArray(over.initialPlayers));

  t.sys._clearTimers();
});

test("观看模式：房主可以强制结束本局", function (testContext) {
  const t = makeSystem();
  const sys = t.sys;
  testContext.after(() => sys._clearTimers());
  testContext.mock.method(AI, "choose", () => ({ type: "defense" }));

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  sys.handle(owner, { type: "add_slot", slotType: "ai" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();
  const room = sys.rooms.get(state.code);

  sys.handle(owner, { type: "move", action: { type: "selfdestruct" } });
  sys.handle(p2, { type: "move", action: { type: "selfdestruct" } });
  assert.equal(room.spectatorPause, true);

  sys.handle(owner, { type: "end_game" });
  assert.equal(room.state.phase, "gameover");
  assert.equal(room.spectatorPause, false, "强制结束后应清除观看暂停");
  const over = t.sent("gameover").pop();
  assert.ok(over && Array.isArray(over.ranking), "应广播 gameover 与排名");
  assert.ok(Array.isArray(over.snapshots));

  t.sys._clearTimers();
});

test("局末关房：只有房主可预约，房主先离开也保留安排，发完战绩再释放房号", t=>{
  const {sys,lastFor,sent}=makeSystem();
  t.after(()=>sys._clearTimers());
  sys.handle(owner,{type:"create",name:"甲"});
  const {code}=lastFor(owner,"room_state");
  for(const id of [p2,"s3"]) {
    sys.handle(owner,{type:"add_slot",slotType:"player"});
    sys.handle(id,{type:"join",code,name:id});
  }
  sys.handle(owner,{type:"start"});
  for(const id of [owner,p2,"s3"]) sys.handle(id,{type:"move",action:{type:id===owner?"selfdestruct":"defense"}});
  const view=lastFor(owner,"round_state");
  assert.equal(view.players[0].deathRound,1);
  assert.equal(view.players[0].deathTier,3);
  sys.handle(p2,{type:"schedule_close",enabled:true});
  assert.match(lastFor(p2,"error").msg,/房主/);
  sys.handle(owner,{type:"schedule_close",enabled:true});
  sys.handle(owner,{type:"schedule_close",enabled:false});
  assert.equal(lastFor(owner,"close_schedule").enabled,false);
  sys.handle(owner,{type:"schedule_close",enabled:true});
  sys.handle(owner,{type:"leave"});
  assert.equal(lastFor(p2,"close_schedule").isOwner,true);
  assert.equal(sys.rooms.get(code).closeAfterGame,true);
  sys.handle(p2,{type:"move",action:{type:"selfdestruct"}});
  sys.handle("s3",{type:"move",action:{type:"defense"}});
  for(const id of [p2,"s3"]) {
    const final=lastFor(id,"gameover");
    assert.equal(final.roomClosed,true);
    assert.equal(final.ranking.find(r=>r.playerId===view.players[0].id).rank,3);
    assert.equal(final.history.length,2);
    assert.equal(final.snapshots.length,2);
  }
  assert.equal(sent("room_closed").length,0);
  assert.equal(sys.rooms.has(code),false);
  sys.handle(p2,{type:"create",code,name:"乙"});
  assert.ok(sys.rooms.has(code));
});

test("局末关房：阵亡者刷新恢复观战名次与原始背包，正常关房未预约时可重开",t=>{
  const {sys,lastFor}=makeSystem();
  t.after(()=>sys._clearTimers());
  t.mock.method(AI,"choose",()=>({type:"defense"}));
  sys.handle(owner,{type:"create",name:"甲"});
  const {code}=lastFor(owner,"room_state");
  sys.handle(owner,{type:"add_slot",slotType:"player"});
  sys.handle(owner,{type:"add_slot",slotType:"ai"});
  sys.handle(p2,{type:"join",code,name:"乙"});
  const token=lastFor(p2,"room_state").token;
  sys.handle(owner,{type:"start"});
  sys.rooms.get(code).state.players[0].temporarySkill="reflect";
  sys.handle(owner,{type:"move",action:{type:"useTemporary"}});
  sys.handle(p2,{type:"move",action:{type:"selfdestruct"}});
  sys.onDisconnect(p2);
  sys.handle("returning",{type:"reconnect",token,code});
  const view=lastFor("returning","round_state");
  assert.equal(view.players[1].deathTier,3);
  assert.equal(view.beforeRound[0].temporarySkill,"reflect");
  assert.equal(view.players[0].temporarySkill,null);
  sys.handle(owner,{type:"end_game"});
  assert.equal(lastFor("returning","gameover").roomClosed,false);
  sys.handle(owner,{type:"restart"});
  assert.equal(sys.rooms.get(code).beforeRound,null);
});
