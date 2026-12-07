/*
 * 波波攒 · 英文名字池（78 个）
 *
 * 来源：xjy2020's Workshop/78_english_names.xlsx
 * 26 个字母 × 男 / 女 / 中性。
 * 服务端用于给机器角色随机名字；浏览器也可以复用。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BoBoZanNames = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const NAMES = [
    "Albedo", "Amber", "Ash",
    "Bennett", "Bella", "Blair",
    "Caleb", "Candace", "Casey",
    "Diluc", "Daisy", "Dana",
    "Ethan", "Eula", "Ellis",
    "Felix", "Fischl", "Finley",
    "Gabriel", "Ganyu", "Gray",
    "Heizou", "Hazel", "Harper",
    "Itto", "Iris", "Indie",
    "James", "Jean", "Jordan",
    "Kaeya", "Kate", "Kai",
    "Liam", "Lisa", "Logan",
    "Mason", "Mona", "Morgan",
    "Noah", "Nahida", "Noel",
    "Oliver", "Olivia", "Oakley",
    "Peter", "Paimon", "Parker",
    "Quentin", "Qiqi", "Quinn",
    "Ryan", "Rosaria", "Riley",
    "Samuel", "Sucrose", "Sky",
    "Thoma", "Tara", "Taylor",
    "Ulysses", "Uma", "Unity",
    "Venti", "Vodyanitsa", "Vesper",
    "Wriothesley", "Willow", "Wren",
    "Xavier", "Xiangling", "Xan",
    "Yuri", "Yanfei", "Yuki",
    "Zhongli", "Zoe", "Zen"
  ];

  /* 从名字池里随机挑一个不在 used 里的名字 */
  function randomName(used, rng) {
    rng = rng || Math.random;
    const taken = used instanceof Set ? used : new Set(used || []);
    const pool = NAMES.filter(function (name) { return !taken.has(name); });
    if (!pool.length) return null;
    return pool[Math.floor(rng() * pool.length)];
  }

  return {
    NAMES: NAMES,
    randomName: randomName
  };
});
