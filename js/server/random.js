/*
 * 波波攒 · 可复现随机数
 *
 * 用法：
 *   node server.js --seed 12345
 *   BOBOZAN_SEED=12345 node server.js
 *
 * 会把 Math.random 替换成 mulberry32，名字池、AI、CFR 采样都会复现。
 */
"use strict";

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setSeed(seed) {
  const value = Number(seed);
  if (!Number.isFinite(value)) return null;
  Math.random = mulberry32(value >>> 0);
  return value >>> 0;
}

module.exports = {
  mulberry32: mulberry32,
  setSeed: setSeed
};
