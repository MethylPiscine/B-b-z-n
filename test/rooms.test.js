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
    for (let round = 1; round <= 25; round++) {
      sys.handle(owner,{type:"move",action:{type:"zan"}});
      sys.handle(rejoined,{type:"move",action:{type:"defense"}});
    }
    const result = lastFor(rejoined, "gameover");
    assert.equal(result.history.length, 25);
    const {archive,initialPlayers,snapshots,history}=result;
    const saved=require("../js/game-files.js").readMatch({...archive,initialPlayers,snapshots,history});
    assert.equal(saved.usedAdmin,false);
    assert.equal(saved.players[0].zan,cap);
    assert.deepEqual(saved.snapshots[0].changes,[]);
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

test("房间：机器座位忽略旧版人格参数", function () {
  const t = makeSystem();
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "ai", personality: "default" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  assert.ok(!Object.hasOwn(state.slots[1],"personality"));
  assert.ok(!Object.hasOwn(state.slots[1],"personalityName"));

  sys.handle(p2, { type: "join", code: state.code, name: "小明" });
  sys.handle(owner, { type: "start" });
  sys._clearTimers();

  const round = t.lastFor(owner, "round_state");
  assert.ok(!Object.hasOwn(round.players[1],"personality"));
  assert.ok(!Object.hasOwn(round.players[1],"personalityName"));
  assert.equal(round.players[1].isAI, true);
});

test("联机终局后仍可保存完整对局", function () {
  const saveDir = path.join(os.tmpdir(), "bobozan-saves-" + Date.now());
  const t = makeSystem({ saveDir: saveDir });
  const sys = t.sys;

  sys.handle(owner, { type: "create", name: "房主" });
  sys.handle(owner, { type: "add_slot", slotType: "player" });
  const state = t.lastFor(owner, "room_state");
  sys.handle(p2,{type:"join",code:state.code,name:"乙"});
  sys.handle(owner, { type: "start" });
  sys.handle(p2,{type:"move",action:{type:"noop"}});
  sys._clearTimers();

  sys.handle(owner, { type: "move", action: { type: "selfdestruct" } });
  const gameover = t.sent("gameover").pop();
  assert.ok(gameover, "应收到 gameover");

  sys.handle(owner, { type: "save_game" });
  const ok = t.sent("save_ok").pop();
  assert.ok(ok, "应返回 save_ok");
  assert.ok(ok.file && fs.existsSync(ok.file), "保存文件应存在");
  const data = JSON.parse(fs.readFileSync(ok.file, "utf8"));
  assert.ok(Array.isArray(data.history));
  assert.equal(data.winner, "p2");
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

  sys.handle(owner,{type:"move",action:{type:"selfdestruct"}});
  sys.handle(p2, { type: "save_game" });
  const ok = t.sent("save_ok").pop();
  assert.ok(ok && fs.existsSync(ok.file), "普通成员也能保存");
  const raw=fs.readFileSync(ok.file,"utf8");
  const file=require("../js/game-files.js").readMatch(raw);
  assert.deepEqual(file.currentChanges,[]);
  assert.equal(file.players[0].hp,6);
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
  sys.handle(owner, { type: "rename_ai", seat: 1 });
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

test("复盘数据：新存档包含初始玩家、每回合快照和完整历史", function (ctx) {
  // 本例要保存进入第二回合的非终局，固定对手出防，避免随机自爆使第一回合直接结束。
  ctx.mock.method(AI,"choose",()=>({type:"defense"}));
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

test("联机房主也只能为自己出招，旧版调试指令不再生效",t=>{
  const {sys,lastFor}=makeSystem();
  t.after(()=>sys._clearTimers());
  sys.handle(owner,{type:"create",name:"甲"});
  sys.handle(owner,{type:"add_slot",slotType:"player"});
  sys.handle(owner,{type:"add_slot",slotType:"ai"});
  const lobby=lastFor(owner,"room_state");
  assert.ok(!("adminMode" in lobby));
  sys.handle(p2,{type:"join",code:lobby.code,name:"乙"});
  sys.handle(owner,{type:"start"});
  const room=sys.rooms.get(lobby.code);
  const before=structuredClone(room.state);
  for(const op of ["mode","super","switch_role","take","switch","set_hp","set_zan","set_move",
    "set_modify","set_personality","force_resolve","release","rename_ai","save"]) {
    sys.handle(owner,{type:"admin_"+op,seat:1,enabled:true,force:true,hp:1,zan:15,action:{type:"zan"}});
  }
  for(const seat of [1,2]) sys.handle(owner,{type:"move",seat,action:{type:"zan"}});
  sys.handle(p2,{type:"move",seat:0,action:{type:"zan"}});
  sys.handle(owner,{type:"rename_ai",seat:2});
  assert.deepEqual(room.state,before);
  assert.equal(room.moves.size,0);
  assert.deepEqual(room.slots.map(s=>s.type),["player","player","ai"]);
  assert.equal(room.slots[2].name,before.players[2].name);
  assert.ok(!("adminSeats" in lastFor(owner,"round_state")));
  sys.handle(owner,{type:"move",seat:0,action:{type:"defense"}});
  assert.equal(room.moves.size,1);
  assert.equal(room.moves.get(0).type,"defense");
});

test("房主重开刷新模拟种子，重连保留，重新采样首轮方案", t=>{
  const {sys,lastFor}=makeSystem();
  t.after(()=>sys._clearTimers());
  sys.handle(owner,{type:"create",name:"甲"});
  const {code,token}=lastFor(owner,"room_state");
  for(let i=0;i<3;i++) sys.handle(owner,{type:"add_slot",slotType:"ai"});
  const room=sys.rooms.get(code);
  let serial=0;
  t.mock.method(Math,"random",()=> (++serial%1000)/1000);
  sys.handle(owner,{type:"start"});
  const first=room.aiSeed;
  const plan=()=>AI.strategies.multiplayer.distribution(room.state,"p2",room.aiSeed);
  const initial=plan();
  sys.onDisconnect(owner);
  sys.handle("back",{type:"reconnect",code,token});
  assert.equal(room.ownerId,"back");
  assert.equal(room.aiSeed,first);
  // 唯一真人掉线会推进一回合，重连只保证本局种子不变。
  sys.handle("back",{type:"end_game"});
  sys.handle("back",{type:"restart"});
  sys.handle("back",{type:"start"});
  assert.notEqual(room.aiSeed,first);
  assert.notDeepEqual(plan(),initial);
  const calls=t.mock.method(AI,"choose");
  sys.handle("back",{type:"move",action:{type:"zan"}});
  assert.equal(calls.mock.calls.length,3);
  for(const call of calls.mock.calls) assert.equal(call.arguments[3],room.aiSeed);
});

/* A4 使用新版大厅消息，旧客户端的回归测试仍走原路。 */
const policy=(multi="hard",duel="same",temperature=1)=>({version:1,multi,duel,temperature});
function newLobby(t,opts={},code="A401",sys=makeSystem(opts)) {
  const owner="u"+code,send=msg=>sys.sys.handle(owner,msg);
  send({type:"create",aiVersion:1,code,name:"房主"});
  const room=sys.sys.rooms.get(code);
  const add=()=>send({type:"add_slot",slotType:"ai",aiVersion:1});
  const set=(i,ai)=>send({type:"set_ai",slotId:room.slots[i].id,ai});
  const move=()=>send({type:"move",action:{type:"defense"}});
  t.after(()=>sys.sys._clearTimers());
  return {sys,owner,room,add,set,move,send};
}
test("B5.2 旧 dt2 和不同 D 座位经重连、回放接管和重开仍保留独立设置",async t=>{
  const {room,owner,sys,send,add,set}=newLobby(t,{},"B520");
  add();add();add();
  const configs=[policy("d3","joint"),policy("d5","dp-lp"),policy("d8","same")];
  set(1,policy("dt2","joint"));set(2,configs[1]);set(3,configs[2]);
  const token=sys.lastFor(owner,"room_state").token;
  assert.deepEqual(room.slots.slice(1).map(s=>s.ai),configs);
  send({type:"start"});
  for(let i=0;room.preparing&&i<800;i++)await new Promise(resolve=>setTimeout(resolve,25));
  assert(room.started,sys.lastFor(owner,"error")?.msg);
  const seed=room.aiSeed;
  sys.sys.onDisconnect(owner);
  const back=msg=>sys.sys.handle("back52",msg);
  back({type:"reconnect",token,code:room.code});
  assert.equal(sys.lastFor("back52","round_state").round,1);
  assert.equal(room.aiSeed,seed);
  back({type:"move",action:{type:"defense"}});await room.pendingAI;
  const report=room.snapshots[0].ai.slice(1);
  assert.deepEqual(report.map(r=>r.strategy),["d3","d5","d8"]);
  assert.deepEqual(report.map(r=>r.config),configs);
  back({type:"end_game"});
  const msg=sys.lastFor("back52","gameover");
  const data={...msg.archive,initialPlayers:msg.initialPlayers,snapshots:msg.snapshots,history:msg.history};
  const replay=require("../js/test-session").takeover(data,1,{seat:0});
  assert.deepEqual(replay.controls.slice(1).map(c=>c.ai),configs);
  back({type:"restart"});
  assert.deepEqual(room.slots.slice(1).map(s=>s.ai),configs);
});
test("A4 大厅权限、非法参数、人数变更、开局锁定及模型缺失",async t=>{
  const {room,owner,sys,add,set,send}=newLobby(t,{unavailableTables:new Set(["standard"])});
  add();add();
  assert.deepEqual(room.slots[1].ai,policy());
  sys.sys.handle("visitor",{type:"set_ai",slotId:room.slots[1].id,ai:policy("joint")});
  assert.equal(sys.lastFor("visitor","error").type,"error");
  for(const bad of [null,{...policy(),url:"x"},policy("hard","dt2"),policy("hard","table",4),policy("unknown")]) {
    set(1,bad);
    assert.deepEqual(room.slots[1].ai,policy());
  }
  set(1,policy("ppo96"));add();send({type:"start"});
  assert.equal(room.started,false);
  assert.match(sys.lastFor(owner,"error").msg,/PPO/);
  set(1,policy("hard","table"));send({type:"start"});
  assert.equal(room.started,false);
  assert.match(sys.lastFor(owner,"error").msg,/双人表/);
  set(1,policy("joint"));send({type:"start"});
  assert.equal(room.started,true);
  set(1,policy());
  assert.deepEqual(room.slots[1].ai,policy("joint"));
});
test("A4 同时运行两房，后台结果与路由逐席一致，保存、双人切换及重开",async t=>{
  const a=newLobby(t),b=newLobby(t,{},"A402",a.sys);
  for(const x of [a,b]){
    x.add();x.add();x.set(1,policy("joint"));x.set(2,policy("hard","joint"));
    x.send({type:"start"});x.room.aiSetup.seed=x.room.aiSeed=x===a?16:23;x.move();
  }
  await Promise.all([a.room.pendingAI,b.room.pendingAI]);
  for(const {room,send,sys,owner} of [a,b]){
    assert.equal(room.snapshots.length,1);
    const s=room.aiSetup,seed=room.aiSeed;
    const state=require("../js/game-files").toState(s);
    const rows=await AI.router.decideRound(state,s.controls.map(c=>c.ai||null),await AI.router.match(seed));
    assert.deepEqual(room.snapshots[0].ai.map(r=>r?.key),rows.map(r=>r?.key));
    send({type:"move",action:{type:"selfdestruct"}});
    await room.pendingAI;
    assert.ok(room.spectatorPause,JSON.stringify([seed,room.state.players.map(p=>p.alive),room.snapshots[1]?.ai?.map(r=>r?.key)]));
    if(room.state.phase==="choosing") {
      send({type:"next_round"});await room.pendingAI;
      assert.equal(room.snapshots.at(-1).ai[2].strategy,"joint");
      assert.equal(room.snapshots.at(-1).ai[2].phase,"duel");
    }
    send({type:"end_game"});
    const m=sys.lastFor(owner,"gameover");
    const data={...m.archive,initialPlayers:m.initialPlayers,snapshots:m.snapshots,history:m.history};
    assert.equal(require("../js/test-session").takeover(data,1,{seat:0}).controls[2].ai.duel,"joint");
    send({type:"restart"});send({type:"start"});
    assert.notEqual(room.aiSeed,seed);
    assert.deepEqual(room.slots[1].ai,policy("joint"));
  }
});
test("A4 结束、关房和重开丢弃旧结果，重复提交不能改动作",async t=>{
  for(const op of ["end_game","restart","close_room"]){
    let done;
    const {room,send,move,add}=newLobby(t,{decideAI:async(g,seats)=>{
      assert.equal(g.moves,undefined);
      return new Promise(resolve=>done=resolve);
    }});
    add();send({type:"start"});move();
    const pending=room.pendingAI;
    send({type:"move",action:{type:"selfdestruct"}});
    assert.equal(room.moves.get(0).type,"defense");
    send({type:op});done([]);await pending;
    assert.equal(room.snapshots.length,0);
  }
});
test("A4 工作线程错误有明确回退记录，断线席沿用兼容配置",async t=>{
  const {room,send,add,move,sys}=newLobby(t,{decideAI:async()=>{throw Error("测试异常")}});
  add();send({type:"add_slot",slotType:"player"});
  sys.sys.handle("guest",{type:"join",code:room.code,name:"玩家"});
  send({type:"start"});sys.sys.onDisconnect("guest");move();
  await room.pendingAI;
  assert.equal(room.snapshots[0].ai[2].config.duel,"table");
  assert.match(room.snapshots[0].ai[1].reason,/启发式/);
});

test("A4 两个房间同秒保存，局面及策略互不覆盖",t=>{
  const saveDir=fs.mkdtempSync(path.join(os.tmpdir(),"bobozan-a4-"));
  const a=newLobby(t,{saveDir}),b=newLobby(t,{},"A402",a.sys);
  for(const x of [a,b]) {
    x.add();
    x.set(1,policy(x===a?"joint":"hard"));
    x.send({type:"start"});x.send({type:"save_game"});
  }
  const files=a.sys.sent("save_ok").map(m=>m.file);
  assert.equal(new Set(files).size,2);
  const saves=files.map(f=>JSON.parse(fs.readFileSync(f,"utf8")));
  assert.deepEqual(saves.map(s=>s.room),["A401","A402"]);
  assert.deepEqual(saves.map(s=>s.setup.controls[1].ai.multi),["joint","hard"]);
});
