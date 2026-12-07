#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
波波攒 · Tabular Regret-Matching 离线训练（双人零和基础模式）

按照《多玩家同行动AI设计.docx》的第一步：
先实现 tabular CFR / regret-matching 自博弈，作为理论基线。

说明：
  同时行动游戏里，完整 CFR 递归会指数爆炸；
  这里用“逐回合蒙特卡洛 regret-matching”：
    - 每局从初始状态开始，双方按当前 regret-matching 策略采样；
    - 回合结束按真实规则推进；
    - 用最终名次效用（+1/0/-1）回传，更新路径上每个信息集的动作 regret；
    - 初始 regrets=0，因此初始策略为全均等权重。

规则/状态接口：
  - 规则：training/game_schema.json（tools/export-game-schema.js 生成）
  - 状态：--state "hp0 hp1 zan0 zan1 flaw0 flaw1"

用法：
  python training/tabular_cfr.py --iters 2000 --seed 1
  python training/tabular_cfr.py --state "6 6 0 0 0 0"
  python training/tabular_cfr.py --eval --games 200

输出：
  training/cfr_strategy.json
"""

import argparse
import ast
import json
import os
import random
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
SCHEMA_PATH = os.path.join(BASE, "game_schema.json")
OUT_PATH = os.path.join(BASE, "cfr_strategy.json")

MAX_DEPTH = 60


class Game:
    def __init__(self, schema):
        self.max_hp = schema["maxHp"]
        self.max_zan = schema["maxZan"]
        self.actions = schema["actions"]

    def legal(self, state, p):
        hp = state[p]
        zan = state[2 + p]
        flaw = state[4 + p]
        if hp <= 0:
            return []
        if flaw > 0:
            return ["selfdestruct", "noop"]
        return [name for name, a in self.actions.items() if a.get("cost", 0) <= zan]

    def is_terminal(self, state):
        return state[0] <= 0 or state[1] <= 0

    def terminal_value(self, state, p):
        hp0, hp1 = state[0], state[1]
        if hp0 <= 0 and hp1 <= 0:
            return 0.0
        if hp0 > 0 and hp1 > 0:
            return 0.0  # 达到深度上限仍未分胜负，按平局
        if p == 0:
            return 1.0 if hp0 > 0 else -1.0
        return 1.0 if hp1 > 0 else -1.0

    def step(self, state, a0, a1):
        hp = [state[0], state[1]]
        zan = [state[2], state[3]]
        flaw = [state[4], state[5]]
        pending = [0, 0]
        defense = [None, None]
        actions = [a0, a1]

        def alive(p):
            return hp[p] > 0

        def damage(p, amount):
            if hp[p] > 0:
                hp[p] -= amount
                if hp[p] <= 0:
                    hp[p] = 0

        for p in (0, 1):
            a = self.actions[actions[p]]
            if a.get("kind") == "defense":
                defense[p] = actions[p]
            zan[p] = max(0, zan[p] - a.get("cost", 0))

        # 刀
        for p in (0, 1):
            if actions[p] == "dao" and alive(p) and alive(1 - p):
                damage(1 - p, 2)

        # 吸（自爆）
        sd = [actions[0] == "selfdestruct", actions[1] == "selfdestruct"]
        for p in (0, 1):
            if actions[p] == "absorb" and sd[1 - p] and alive(p):
                sd[1 - p] = False
                sd[p] = True

        # 自爆
        for p in (0, 1):
            if sd[p] and alive(p):
                damage(p, 999)
                damage(1 - p, 3)

        # 火球 / 枪 / 点
        for name, dmg in (("fireball", 12), ("qiang", 6), ("dian", 1)):
            for p in (0, 1):
                if actions[p] != name or not alive(p):
                    continue
                t = 1 - p
                if not alive(t):
                    continue
                d = defense[t]
                if d in ("defense", "dodge"):
                    continue
                if d == "reflect":
                    if name == "dian":
                        continue
                    if name == "qiang":
                        damage(p, 6)
                    else:
                        damage(p, 9)
                        damage(t, 3)
                    continue
                damage(t, dmg)

        # 吸（攒）
        for p in (0, 1):
            if actions[p] != "absorb" or not alive(p):
                continue
            t = 1 - p
            if actions[t] in ("zan", "tenzan") and alive(t):
                gain = self.actions[actions[t]].get("zanGain", 0)
                zan[p] = min(self.max_zan, zan[p] + gain)
                if actions[t] == "tenzan":
                    pending[t] += 1
                actions[t] = "noop"

        # 攒类
        for p in (0, 1):
            if actions[p] in ("zan", "tenzan") and alive(p):
                gain = self.actions[actions[p]].get("zanGain", 0)
                zan[p] = min(self.max_zan, zan[p] + gain)
                if actions[p] == "tenzan":
                    pending[p] += 1

        zan = [max(0, min(self.max_zan, z)) for z in zan]
        next_flaw = []
        for p in (0, 1):
            next_flaw.append(max(0, flaw[p] - 1) + pending[p] if hp[p] > 0 else 0)

        return (max(0, hp[0]), max(0, hp[1]), zan[0], zan[1], next_flaw[0], next_flaw[1])


class Trainer:
    def __init__(self, game, seed=1):
        self.game = game
        self.rng = random.Random(seed)
        self.regrets = {}
        self.strategy_sum = {}
        self.V = {}
        self.alpha = 0.2
        self.avg_util = {0: 0.0, 1: 0.0}
        self.visits = {0: 0, 1: 0}
        self.visited = 0

    def info_key(self, state, p):
        return (state[p], state[2 + p], state[4 + p],
                state[1 - p], state[3 - p], state[5 - p])

    @staticmethod
    def regret_matching(regrets):
        pos = [max(0.0, r) for r in regrets]
        total = sum(pos)
        if total <= 1e-12:
            return [1.0 / len(regrets)] * len(regrets)
        return [x / total for x in pos]

    def strategy(self, state, p):
        legal = self.game.legal(state, p)
        if not legal:
            return {}, []
        key = self.info_key(state, p)
        if key not in self.regrets:
            self.regrets[key] = [0.0] * len(legal)
            self.strategy_sum[key] = [0.0] * len(legal)
            self.visited += 1
        probs = self.regret_matching(self.regrets[key])
        return dict(zip(legal, probs)), legal

    def avg_strategy(self, state, p):
        legal = self.game.legal(state, p)
        if not legal:
            return {}, []
        key = self.info_key(state, p)
        total = sum(self.strategy_sum.get(key, []))
        if key in self.strategy_sum and total > 0:
            probs = [x / total for x in self.strategy_sum[key]]
        else:
            probs = [1.0 / len(legal)] * len(legal)
        return dict(zip(legal, probs)), legal

    def sample(self, strat):
        r = self.rng.random()
        acc = 0.0
        for a, p in strat.items():
            acc += p
            if r <= acc:
                return a
        return list(strat.keys())[-1]

    def value(self, state, p):
        if self.game.is_terminal(state):
            return self.game.terminal_value(state, p)
        return self.V.get((state, p), 0.0)

    def train(self, iters, start):
        for _ in range(iters):
            state = start
            depth = 0
            while not self.game.is_terminal(state) and depth < MAX_DEPTH:
                s0, legal0 = self.strategy(state, 0)
                s1, legal1 = self.strategy(state, 1)

                # 完整枚举双方动作（不采样），用 V 作为后续价值
                for p, my_strat, my_legal, opp_strat, opp_legal in (
                    (0, s0, legal0, s1, legal1),
                    (1, s1, legal1, s0, legal0),
                ):
                    key = self.info_key(state, p)
                    rewards = []
                    for a in my_legal:
                        r = 0.0
                        for b in opp_legal:
                            if p == 0:
                                nxt = self.game.step(state, a, b)
                            else:
                                nxt = self.game.step(state, b, a)
                            r += opp_strat[b] * self.value(nxt, p)
                        rewards.append(r)
                    value = sum(my_strat[a] * rewards[i] for i, a in enumerate(my_legal))
                    for i in range(len(my_legal)):
                        self.regrets[key][i] = max(0.0, self.regrets[key][i] + rewards[i] - value)
                        self.strategy_sum[key][i] += my_strat[my_legal[i]]
                    self.V[(state, p)] = self.V.get((state, p), 0.0) * (1 - self.alpha) + value * self.alpha

                a0 = self.sample(s0)
                a1 = self.sample(s1)
                state = self.game.step(state, a0, a1)
                depth += 1

    @staticmethod
    def enumerate_states(max_hp, max_zan, max_flaw):
        states = []
        for hp0 in range(1, max_hp + 1):
            for hp1 in range(1, max_hp + 1):
                for z0 in range(0, max_zan + 1):
                    for z1 in range(0, max_zan + 1):
                        for f0 in range(0, max_flaw + 1):
                            for f1 in range(0, max_flaw + 1):
                                states.append((hp0, hp1, z0, z1, f0, f1))
        return states

    def train_enumerate(self, passes, max_hp, max_zan, max_flaw):
        states = self.enumerate_states(max_hp, max_zan, max_flaw)
        print("枚举状态数：%d（hp 1-%d, zan 0-%d, flaw 0-%d）" % (
            len(states), max_hp, max_zan, max_flaw))
        for p in (0, 1):
            for state in states:
                self.legal_init(state, p)
        order = list(states)
        for pass_index in range(passes):
            self.rng.shuffle(order)
            for state in order:
                for p in (0, 1):
                    my_strat, my_legal = self.strategy(state, p)
                    opp_strat, opp_legal = self.strategy(state, 1 - p)
                    key = self.info_key(state, p)
                    rewards = []
                    for a in my_legal:
                        r = 0.0
                        for b in opp_legal:
                            if p == 0:
                                nxt = self.game.step(state, a, b)
                            else:
                                nxt = self.game.step(state, b, a)
                            r += opp_strat[b] * self.value(nxt, p)
                        rewards.append(r)
                    value = sum(my_strat[a] * rewards[i] for i, a in enumerate(my_legal))
                    for i in range(len(my_legal)):
                        self.regrets[key][i] = max(0.0, self.regrets[key][i] + rewards[i] - value)
                        self.strategy_sum[key][i] += my_strat[my_legal[i]]
                    self.V[(state, p)] = self.V.get((state, p), 0.0) * (1 - self.alpha) + value * self.alpha
            print("  第 %d/%d 轮完成，信息集：%d" % (pass_index + 1, passes, self.visited))
        return states

    def legal_init(self, state, p):
        legal = self.game.legal(state, p)
        if not legal:
            return
        key = self.info_key(state, p)
        if key not in self.regrets:
            self.regrets[key] = [0.0] * len(legal)
            self.strategy_sum[key] = [0.0] * len(legal)
            self.visited += 1
    def save(self):
        data = {repr(k): self.strategy_sum[k] for k in self.strategy_sum}
        with open(OUT_PATH, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        return OUT_PATH

    def load(self, path):
        if not os.path.exists(path):
            return False
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        for k, v in data.items():
            key = ast.literal_eval(k)
            self.strategy_sum[key] = [float(x) for x in v]
            self.regrets.setdefault(key, [0.0] * len(v))
        self.visited = len(self.strategy_sum)
        return True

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


def main():
    ap = argparse.ArgumentParser(description="波波攒 Tabular Regret-Matching 离线训练")
    ap.add_argument("--iters", type=int, default=2000)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--games", type=int, default=200)
    ap.add_argument("--state", default="6 6 0 0 0 0", help="hp0 hp1 zan0 zan1 flaw0 flaw1")
    ap.add_argument("--eval", action="store_true")
    ap.add_argument("--only-query", action="store_true")
    ap.add_argument("--enumerate", action="store_true", help="枚举所有双人状态并训练")
    ap.add_argument("--passes", type=int, default=3)
    ap.add_argument("--max-hp", type=int, default=6)
    ap.add_argument("--max-zan", type=int, default=10)
    ap.add_argument("--max-flaw", type=int, default=1)
    args = ap.parse_args()

    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        schema = json.load(f)
    game = Game(schema)
    start = tuple(int(x) for x in args.state.split())
    if len(start) != 6:
        print("状态格式：hp0 hp1 zan0 zan1 flaw0 flaw1")
        sys.exit(1)

    trainer = Trainer(game, seed=args.seed)
    if not args.only_query:
        if args.enumerate:
            trainer.train_enumerate(args.passes, args.max_hp, args.max_zan, args.max_flaw)
        else:
            trainer.train(args.iters, start)
        print("训练完成，访问信息集：%d" % trainer.visited)
        out = trainer.save()
        print("策略已保存：%s" % out)

    if args.only_query and not loaded:
        print("未找到训练结果 %s，以下为初始均等权重（regrets=0）。" % OUT_PATH)
    for p in (0, 1):
        s, _ = trainer.avg_strategy(start, p)
        top = sorted(s.items(), key=lambda x: -x[1])[:8]
        print("玩家 %d 初始策略（平均策略，按概率从高到低）：" % p)
        for a, prob in top:
            print("  %-10s %.3f" % (a, prob))

    if args.eval:
        p0, _ = trainer.strategy(start, 0)
        p1, _ = trainer.strategy(start, 1)
        wins = trainer.simulate(start, p0, p1, args.games)
        print("策略 vs 自身（%d 局）：P0 胜 %d，P1 胜 %d，平 %d" % (args.games, wins[0], wins[1], wins[-1]))
        uniform0 = {a: 1.0 / len(p0) for a in p0}
        uniform1 = {a: 1.0 / len(p1) for a in p1}
        w0 = trainer.simulate(start, p0, uniform1, args.games)
        print("CFR P0 vs 均匀 P1：P0 胜 %d，P1 胜 %d，平 %d" % (w0[0], w0[1], w0[-1]))
        w1 = trainer.simulate(start, uniform0, p1, args.games)
        print("均匀 P0 vs CFR P1：P0 胜 %d，P1 胜 %d，平 %d" % (w1[0], w1[1], w1[-1]))


if __name__ == "__main__":
    main()
