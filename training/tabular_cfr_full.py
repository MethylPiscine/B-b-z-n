#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
波波攒 · Tabular CFR（完整 2 人规则）离线训练

包含全部技能与结算：
  攒/十攒/无限攒、点/刀/枪/火球/海啸/重锤/摄神/核弹、
  防御/反弹/遁地/高防/波/希望人没事/封闭/结界、吸、自爆。

规则 schema：training/game_schema_full.json
状态 10 维：hp0 hp1 zan0 zan1 flaw0 flaw1 pending0 pending1 inf0 inf1
初始 regrets=0 → 全均等权重。

用法：
  node tools/export-game-schema-full.js
  python training/tabular_cfr_full.py --passes 10 --max-states 5000
  python training/tabular_cfr_full.py --query --state "6 6 10 10 0 0 0 0 0 0"
  python training/tabular_cfr_full.py --selftest

说明：
  - 完整状态空间很大，默认从 --state 出发 BFS 枚举“可达状态”，
    用 --max-states 控制规模；不是穷举所有抽象组合。
  - 每轮对每个可达状态，用“采样的对手动作 + 自己全部动作”更新 regret；
    这是 external-sampling 风格的 tabular CFR，适合本地离线跑。
"""

import argparse
import ast
import json
import os
import random
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
SCHEMA_PATH = os.path.join(BASE, "game_schema_full.json")
OUT_PATH = os.path.join(BASE, "cfr_strategy_full.json")
MAX_DEPTH = 60


class Game:
    def __init__(self, schema):
        self.max_hp = schema["maxHp"]
        self.max_zan = schema["maxZan"]
        self.max_flaw = schema["maxFlaw"]
        self.actions = schema["actions"]

    def legal(self, state, p):
        hp = state[p]
        zan = state[2 + p]
        flaw = state[4 + p]
        inf = state[8 + p]
        if hp <= 0:
            return []
        if flaw > 0:
            return ["selfdestruct", "noop"]
        out = []
        for name, a in self.actions.items():
            if name == "zanInf" and inf:
                continue
            cost = 0 if inf else a.get("cost", 0)
            if cost <= zan:
                out.append(name)
        return out

    def is_terminal(self, state):
        return state[0] <= 0 or state[1] <= 0

    def terminal_value(self, state, p):
        hp0, hp1 = state[0], state[1]
        if hp0 <= 0 and hp1 <= 0:
            return 0.0
        if hp0 > 0 and hp1 > 0:
            return 0.0
        if p == 0:
            return 1.0 if hp0 > 0 else -1.0
        return 1.0 if hp1 > 0 else -1.0

    def step(self, state, a0, a1):
        hp = [state[0], state[1]]
        zan = [state[2], state[3]]
        flaw = [state[4], state[5]]
        pending = [state[6], state[7]]
        inf = [bool(state[8]), bool(state[9])]
        actions = [a0, a1]
        defense = [None, None]
        pending_death = [False, False]

        def acting(p):
            return hp[p] > 0 or pending_death[p]

        def damage(p, amount, tier):
            if amount >= 999:
                hp[p] = 0
            else:
                hp[p] -= amount
            if hp[p] <= 0:
                hp[p] = 0
                if tier == "dao":
                    pending_death[p] = True
                else:
                    pending_death[p] = False

        # 声明 + 扣费
        for p in (0, 1):
            a = self.actions[actions[p]]
            if a.get("kind") == "defense":
                defense[p] = actions[p]
            if not inf[p]:
                zan[p] = max(0, zan[p] - a.get("cost", 0))

        # 刀
        for p in (0, 1):
            if actions[p] == "dao" and acting(p) and acting(1 - p):
                if defense[1 - p] != "wave":
                    damage(1 - p, 2, "dao")

        # 吸（自爆）
        sd = [actions[0] == "selfdestruct", actions[1] == "selfdestruct"]
        for p in (0, 1):
            if actions[p] == "absorb" and sd[1 - p] and acting(p):
                sd[1 - p] = False
                sd[p] = True

        # 自爆
        for p in (0, 1):
            if sd[p] and acting(p):
                damage(p, 999, "selfdestruct")
                if acting(1 - p) and defense[1 - p] != "barrier":
                    damage(1 - p, 3, "selfdestruct")
        for p in (0, 1):
            if pending_death[p]:
                pending_death[p] = False
                hp[p] = 0

        def mental_blocked(target, attack):
            if defense[target] == "barrier":
                return True
            if defense[target] == "closure" and self.actions[attack].get("mental"):
                zan[target] = min(self.max_zan, zan[target] + 1)
                return True
            return False

        def hit_with_defense(attacker, target, name, dmg):
            if defense[target] == "barrier":
                return
            if name in ("nuke", "chui") and defense[target] == "reflect":
                damage(attacker, dmg, "reflect")
                damage(target, 999, "reflect")
                return
            if defense[target] == "dodge" and name in ("dian", "qiang", "fireball", "chui", "nuke"):
                return
            if defense[target] == "gaofang" and name == "chui":
                return
            if defense[target] == "defense" and name in ("dian", "qiang", "fireball"):
                return
            if defense[target] == "reflect":
                if name == "dian":
                    return
                if name == "qiang":
                    damage(attacker, 6, "qiang")
                    return
                if name == "fireball":
                    damage(target, 3, "fireball")
                    damage(attacker, 9, "fireball")
                    return
            damage(target, dmg, name)

        # 核弹（速度5）
        if not (actions[0] == "nuke" and actions[1] == "nuke" and acting(0) and acting(1)):
            for p in (0, 1):
                if actions[p] == "nuke" and acting(p) and acting(1 - p):
                    hit_with_defense(p, 1 - p, "nuke", 36)

        # 重锤 / 摄神（速度7）
        a_s = 0 if actions[0] == "sheshen" else (1 if actions[1] == "sheshen" else None)
        a_c = 0 if actions[0] == "chui" else (1 if actions[1] == "chui" else None)
        if a_s is not None and a_c is not None and acting(a_s) and acting(a_c):
            damage(a_c, 4, "chui")
            if acting(a_c):
                if inf[a_c]:
                    inf[a_c] = False
                else:
                    pending[a_c] = min(9, pending[a_c] + 1)
        elif actions[0] == "sheshen" and actions[1] == "sheshen" and acting(0) and acting(1):
            pass
        elif actions[0] == "chui" and actions[1] == "chui" and acting(0) and acting(1):
            pass
        else:
            for p in (0, 1):
                if actions[p] not in ("sheshen", "chui") or not acting(p) or not acting(1 - p):
                    continue
                t = 1 - p
                if actions[p] == "sheshen":
                    if defense[0] == "xiwang" or defense[1] == "xiwang":
                        continue
                    if mental_blocked(t, "sheshen"):
                        continue
                    damage(t, 24, "sheshen")
                    if acting(t):
                        if inf[t]:
                            inf[t] = False
                        else:
                            pending[t] = min(9, pending[t] + 1)
                else:
                    hit_with_defense(p, t, "chui", 21)

        # 海啸 / 火球（速度9）
        a_h = 0 if actions[0] == "haixiao" else (1 if actions[1] == "haixiao" else None)
        a_f = 0 if actions[0] == "fireball" else (1 if actions[1] == "fireball" else None)
        if a_h is not None and a_f is not None and acting(a_h) and acting(a_f):
            damage(a_f, 3, "haixiao")
        elif actions[0] == "haixiao" and actions[1] == "haixiao" and acting(0) and acting(1):
            pass
        elif actions[0] == "fireball" and actions[1] == "fireball" and acting(0) and acting(1):
            pass
        else:
            for p in (0, 1):
                if actions[p] == "haixiao" and acting(p) and acting(1 - p):
                    t = 1 - p
                    if mental_blocked(t, "haixiao"):
                        continue
                    if actions[t] in ("zan", "zan10", "zanInf"):
                        continue
                    damage(t, 12, "haixiao")
                elif actions[p] == "fireball" and acting(p) and acting(1 - p):
                    hit_with_defense(p, 1 - p, "fireball", 12)

        # 枪（速度10）
        if not (actions[0] == "qiang" and actions[1] == "qiang" and acting(0) and acting(1)):
            for p in (0, 1):
                if actions[p] == "qiang" and acting(p) and acting(1 - p):
                    hit_with_defense(p, 1 - p, "qiang", 6)

        # 点（速度11）
        if not (actions[0] == "dian" and actions[1] == "dian" and acting(0) and acting(1)):
            for p in (0, 1):
                if actions[p] != "dian" or not acting(p) or not acting(1 - p):
                    continue
                t = 1 - p
                if actions[t] == "absorb":
                    damage(t, 12, "dian")
                    continue
                hit_with_defense(p, t, "dian", 1)

        # 吸（攒，速度12）
        for p in (0, 1):
            if actions[p] != "absorb" or not acting(p):
                continue
            t = 1 - p
            if actions[t] in ("zan", "zan10", "zanInf") and acting(t):
                a = self.actions[actions[t]]
                zan[p] = min(self.max_zan, zan[p] + a.get("zanGain", 0))
                if a.get("infinity"):
                    inf[p] = True
                if a.get("flaw"):
                    pending[t] = min(9, pending[t] + a["flaw"])
                actions[t] = "noop"

        # 攒类（速度13）
        for p in (0, 1):
            if actions[p] in ("zan", "zan10", "zanInf") and acting(p):
                a = self.actions[actions[p]]
                zan[p] = min(self.max_zan, zan[p] + a.get("zanGain", 0))
                if a.get("infinity"):
                    inf[p] = True
                if a.get("flaw"):
                    pending[p] = min(9, pending[p] + a["flaw"])

        zan = [max(0, min(self.max_zan, z)) for z in zan]
        next_flaw = []
        for p in (0, 1):
            if hp[p] > 0:
                next_flaw.append(min(self.max_flaw, max(0, flaw[p] - 1) + pending[p]))
            else:
                next_flaw.append(0)
        return (hp[0], hp[1], zan[0], zan[1],
                next_flaw[0], next_flaw[1], 0, 0,
                1 if inf[0] else 0, 1 if inf[1] else 0)


class Trainer:
    def __init__(self, game, seed=1):
        self.game = game
        self.rng = random.Random(seed)
        self.regrets = {}
        self.strategy_sum = {}
        self.V = {}
        self.alpha = 0.25
        self.visited = 0
        self.avg = {}  # 加载后的平均策略

    def info_key(self, state, p):
        q = 1 - p
        return (state[p], state[2 + p], state[4 + p], state[6 + p], state[8 + p],
                state[q], state[2 + q], state[4 + q], state[6 + q], state[8 + q])

    @staticmethod
    def regret_matching(regrets):
        pos = [max(0.0, r) for r in regrets]
        total = sum(pos)
        if total <= 1e-12:
            return [1.0 / len(regrets)] * len(regrets)
        return [x / total for x in pos]

    def init_state(self, state, p):
        legal = self.game.legal(state, p)
        if not legal:
            return []
        key = self.info_key(state, p)
        if key not in self.regrets:
            self.regrets[key] = [0.0] * len(legal)
            self.strategy_sum[key] = [0.0] * len(legal)
            self.visited += 1
        return legal

    def current_strategy(self, state, p):
        legal = self.init_state(state, p)
        if not legal:
            return {}, []
        probs = self.regret_matching(self.regrets[self.info_key(state, p)])
        return dict(zip(legal, probs)), legal

    def avg_strategy(self, state, p):
        legal = self.game.legal(state, p)
        if not legal:
            return {}, []
        key = self.info_key(state, p)
        if key in self.avg:
            probs = self.avg[key]
            return dict(zip(legal, probs)), legal
        legal2 = self.init_state(state, p)
        if not legal2:
            return {}, []
        total = sum(self.strategy_sum[key])
        if total > 0:
            probs = [x / total for x in self.strategy_sum[key]]
        else:
            probs = [1.0 / len(legal2)] * len(legal2)
        return dict(zip(legal2, probs)), legal2

    def value(self, state, p):
        if self.game.is_terminal(state):
            return self.game.terminal_value(state, p)
        return self.V.get((state, p), 0.0)

    def sample(self, strat):
        r = self.rng.random()
        acc = 0.0
        for a, p in strat.items():
            acc += p
            if r <= acc:
                return a
        return list(strat.keys())[-1]

    def update_state(self, state):
        for p in (0, 1):
            my_strat, my_legal = self.current_strategy(state, p)
            opp_strat, opp_legal = self.current_strategy(state, 1 - p)
            if not my_legal or not opp_legal:
                continue
            opp_action = self.sample(opp_strat)
            rewards = []
            for a in my_legal:
                nxt = self.game.step(state, a, opp_action) if p == 0 else self.game.step(state, opp_action, a)
                rewards.append(self.value(nxt, p))
            value = sum(my_strat[a] * rewards[i] for i, a in enumerate(my_legal))
            key = self.info_key(state, p)
            for i in range(len(my_legal)):
                self.regrets[key][i] = max(0.0, self.regrets[key][i] + rewards[i] - value)
                self.strategy_sum[key][i] += my_strat[my_legal[i]]
            self.V[(state, p)] = self.V.get((state, p), 0.0) * (1 - self.alpha) + value * self.alpha

    def reachable_states(self, start, max_states):
        seen = set()
        queue = [start]
        order = []
        while queue and len(order) < max_states:
            s = queue.pop(0)
            if s in seen:
                continue
            seen.add(s)
            if self.game.is_terminal(s):
                continue
            order.append(s)
            l0 = self.game.legal(s, 0)
            l1 = self.game.legal(s, 1)
            for a in l0:
                for b in l1:
                    nxt = self.game.step(s, a, b)
                    if not self.game.is_terminal(nxt) and nxt not in seen:
                        queue.append(nxt)
        return order

    def train(self, states, passes):
        for p in (0, 1):
            for s in states:
                self.init_state(s, p)
        order = list(states)
        for pi in range(passes):
            self.rng.shuffle(order)
            for s in order:
                self.update_state(s)
            print("  第 %d/%d 轮完成，信息集：%d" % (pi + 1, passes, self.visited))

    def save(self):
        data = []
        for k, sums in self.strategy_sum.items():
            total = sum(sums)
            probs = [x / total for x in sums] if total > 0 else [1.0 / len(sums)] * len(sums)
            data.append({"key": list(k), "avg": probs})
        with open(OUT_PATH, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        return OUT_PATH

    def load(self):
        if not os.path.exists(OUT_PATH):
            return 0
        with open(OUT_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        for item in data:
            key = tuple(item["key"])
            probs = item.get("avg", [])
            if probs:
                self.avg[key] = probs
        return len(self.avg)

    def simulate(self, state, p0_strat, p1_strat, games):
        wins = {0: 0, 1: 0, -1: 0}
        for _ in range(games):
            s = state
            for _d in range(MAX_DEPTH):
                a0 = self.sample(p0_strat)
                a1 = self.sample(p1_strat)
                s = self.game.step(s, a0, a1)
                if self.game.is_terminal(s):
                    break
            if s[0] > 0 and s[1] > 0:
                wins[-1] += 1
            elif s[0] > 0:
                wins[0] += 1
            else:
                wins[1] += 1
        return wins


def selftest(game):
    cases = []
    s = game.step((6, 6, 6, 1, 0, 0, 0, 0, 0, 0), "nuke", "reflect")
    cases.append(("核弹 vs 反弹", s[0] == 0 and s[1] == 0, s))
    s = game.step((6, 6, 5, 4, 0, 0, 0, 0, 0, 0), "sheshen", "chui")
    cases.append(("摄神 vs 重锤", s[0] == 6 and s[1] == 2 and s[5] == 1, s))
    s = game.step((6, 6, 3, 2, 0, 0, 0, 0, 0, 0), "haixiao", "fireball")
    cases.append(("海啸 vs 火球", s[0] == 6 and s[1] == 3, s))
    s = game.step((6, 6, 3, 1, 0, 0, 0, 0, 0, 0), "haixiao", "closure")
    cases.append(("封闭 vs 海啸", s[0] == 6 and s[1] == 6 and s[3] == 1, s))
    s = game.step((6, 6, 6, 4, 0, 0, 0, 0, 0, 0), "nuke", "barrier")
    cases.append(("结界 vs 核弹", s[0] == 6 and s[1] == 6, s))
    s = game.step((6, 6, 5, 1, 0, 0, 0, 0, 0, 0), "sheshen", "xiwang")
    cases.append(("希望 vs 摄神", s[0] == 6 and s[1] == 6 and s[5] == 0, s))
    s = game.step((6, 6, 0, 0, 0, 0, 0, 0, 0, 0), "zan10", "noop")
    cases.append(("十攒", s[2] == 10 and s[4] == 1, s))
    s = game.step((6, 6, 0, 0, 0, 0, 0, 0, 0, 0), "zanInf", "noop")
    cases.append(("无限攒", s[8] == 1 and s[4] == 3, s))
    s = game.step((6, 6, 0, 0, 0, 0, 0, 0, 0, 0), "absorb", "zan10")
    cases.append(("吸十攒", s[2] == 10 and s[5] == 1, s))

    ok = True
    for name, passed, st in cases:
        print("%s  %s  -> %s" % ("PASS" if passed else "FAIL", name, st))
        ok = ok and passed
    return ok


def main():
    ap = argparse.ArgumentParser(description="波波攒完整 2 人 Tabular CFR")
    ap.add_argument("--passes", type=int, default=10)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--max-states", type=int, default=5000)
    ap.add_argument("--state", default="6 6 0 0 0 0 0 0 0 0")
    ap.add_argument("--query", action="store_true")
    ap.add_argument("--only-query", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--eval", action="store_true")
    ap.add_argument("--games", type=int, default=200)
    args = ap.parse_args()

    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        game = Game(json.load(f))

    if args.selftest:
        sys.exit(0 if selftest(game) else 1)

    start = tuple(int(x) for x in args.state.split())
    if len(start) != 10:
        print("状态格式：hp0 hp1 zan0 zan1 flaw0 flaw1 pending0 pending1 inf0 inf1")
        sys.exit(1)

    trainer = Trainer(game, seed=args.seed)
    if args.query or args.only_query:
        n = trainer.load()
        print("已加载策略条目：%d" % n)
        for p in (0, 1):
            s, _ = trainer.avg_strategy(start, p)
            top = sorted(s.items(), key=lambda x: -x[1])[:12]
            print("玩家 %d 策略（平均策略）：" % p)
            for a, prob in top:
                print("  %-12s %.3f" % (a, prob))
        if n == 0:
            print("注意：未找到训练结果，显示的是均匀初始策略。")
        return

    states = trainer.reachable_states(start, args.max_states)
    print("可达状态数：%d（上限 %d）" % (len(states), args.max_states))
    trainer.train(states, args.passes)
    print("策略已保存：%s" % trainer.save())

    for p in (0, 1):
        s, _ = trainer.avg_strategy(start, p)
        top = sorted(s.items(), key=lambda x: -x[1])[:12]
        print("玩家 %d 初始平均策略：" % p)
        for a, prob in top:
            print("  %-12s %.3f" % (a, prob))

    if args.eval:
        p0, _ = trainer.avg_strategy(start, 0)
        p1, _ = trainer.avg_strategy(start, 1)
        wins = trainer.simulate(start, p0, p1, args.games)
        print("平均策略 vs 自身（%d 局）：P0 胜 %d，P1 胜 %d，平 %d" % (args.games, wins[0], wins[1], wins[-1]))


if __name__ == "__main__":
    main()
