/*
 * 管理员模式 E2E（Playwright）
 *
 * 前置：
 *   npm install --save-dev playwright
 *   npx playwright install chromium
 *   node server.js            # 或 npm run dev
 *
 * 运行：
 *   node tools/e2e-admin.mjs
 *   BASE_URL=http://localhost:5173 node tools/e2e-admin.mjs
 */
import { chromium } from "playwright";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5173";
const results = [];
function ok(name, condition, detail) {
  results.push({ name, ok: !!condition, detail: detail || "" });
  console.log((condition ? "  PASS " : "  FAIL ") + name + (detail ? "  (" + detail + ")" : ""));
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined
});
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.on("dialog", function (dialog) { dialog.accept(); });

async function dismissSettings() {
  const overlay = page.locator("#settingsOverlay:not([hidden])");
  if (await overlay.count()) await page.click("#settingsCloseBtn");
}

try {
  await page.goto(BASE + "/online.html", { waitUntil: "networkidle" });
  await dismissSettings();
  await page.fill("#nameInput", "E2E房主");
  await page.click("#createBtn");
  await page.waitForSelector("#lobbyScreen:not([hidden])", { timeout: 5000 });

  await page.click("#addAiBtn");
  await page.waitForSelector(".slot-load", { timeout: 5000 });
  const aiName = (await page.textContent("#slotList .slot-row:nth-child(2) .slot-name") || "").trim();
  ok("机器角色从 78 名字池取名", aiName.length > 0 && /^[A-Z]/.test(aiName), aiName);
  ok("机器座位旁有加载按钮", await page.locator(".slot-load").count() === 1);

  const before = aiName;
  await page.click(".slot-load");
  await page.waitForFunction(function (oldName) {
    const el = document.querySelector("#slotList .slot-row:nth-child(2) .slot-name");
    return el && el.textContent.trim() !== oldName;
  }, before, { timeout: 5000 });
  const after = (await page.textContent("#slotList .slot-row:nth-child(2) .slot-name") || "").trim();
  ok("加载按钮会随机改名", after !== before, before + " -> " + after);

  await page.click("#startBtn");
  await page.waitForSelector("#gameScreen:not([hidden])", { timeout: 5000 });
  await page.waitForSelector("#onlineArena .player-card", { timeout: 5000 });
  const gridText = await page.textContent("#onlineActionGrid");
  ok("防御行显示封闭/结界", gridText.indexOf("封闭") >= 0 && gridText.indexOf("结界") >= 0);
  ok("功能区显示购拳/蓄力/出拳/嘲讽",
    ["购拳", "蓄力", "出拳", "嘲讽"].every(function (name) { return gridText.indexOf(name) >= 0; }));
  const rowLabels = await page.locator("#onlineActionGrid .action-row-label").allTextContents();
  ok("攻击拆成物理/精神两行", rowLabels.some(function (t) { return t.indexOf("物理") >= 0; }) &&
    rowLabels.some(function (t) { return t.indexOf("精神") >= 0; }));

  await page.click("#adminToggleBtn");
  await page.waitForSelector("#adminPanel:not([hidden])", { timeout: 5000 });
  ok("管理员面板出现", true);
  ok("2×2 四个 Off/On 按钮", await page.locator("#adminToggleGrid [data-mod]").count() === 4);

  const cards = page.locator("#onlineArena .player-card");
  ok("房主卡片有管理角色环", await cards.nth(0).evaluate(function (el) {
    return el.classList.contains("role-manager");
  }));
  ok("机器卡片有机器角色环", await cards.nth(1).evaluate(function (el) {
    return el.classList.contains("role-machine");
  }));

  const avatars = page.locator("#onlineArena .player-card .avatar");
  await avatars.nth(1).click({ button: "right" });
  await page.waitForSelector("#adminContextMenu", { timeout: 5000 });
  const menuText = await page.textContent("#adminContextMenu");
  ok("右键机器头像弹出菜单", menuText.indexOf("先 Shift+左键切换为管理") >= 0);
  ok("菜单有攒/HP 输入", await page.locator('#adminContextMenu [data-field="hp"]').count() === 1);
  await page.keyboard.press("Escape");

  await page.keyboard.down("Shift");
  await avatars.nth(1).click();
  await page.keyboard.up("Shift");
  await page.waitForFunction(function () {
    const el = document.querySelectorAll("#onlineArena .player-card")[1];
    return el && el.classList.contains("role-manager");
  }, null, { timeout: 5000 });
  ok("Shift+左键把机器切换为管理", true);

  await avatars.nth(1).click({ button: "right" });
  await page.waitForSelector("#adminContextMenu", { timeout: 5000 });
  await page.click('#adminContextMenu [data-role="skill"]');
  await page.waitForSelector("#adminSkillPicker", { timeout: 5000 });
  ok("技能小窗四行分类", await page.locator("#adminSkillPicker .skill-group").count() === 4);
  const pickerText = await page.textContent("#adminSkillPicker");
  ok("技能小窗包含封闭/结界", pickerText.indexOf("封闭") >= 0 && pickerText.indexOf("结界") >= 0);
  await page.locator('#adminSkillPicker .skill-chip[data-type="zan"]').hover();
  await page.waitForTimeout(700);
  const desc = (await page.textContent("#adminSkillPicker #adminSkillDesc") || "").trim();
  ok("悬浮延迟显示技能说明", desc.length > 4, desc.slice(0, 24));
  await page.keyboard.press("Escape");

  await page.keyboard.type("super", { delay: 40 });
  await page.waitForSelector("#adminSuperTag:not([hidden])", { timeout: 5000 });
  ok("SUPER 序列进入超级管理员", true);

  // 复盘：回到连接页，上传示例 JSON 并翻页
  await page.goto(BASE + "/online.html", { waitUntil: "networkidle" });
  await dismissSettings();
  await page.click("#openReplayBtn");
  await page.setInputFiles("#replayFile", path.join(process.cwd(), "test", "fixtures", "replay-sample.json"));
  await page.waitForSelector("#replayOverlay:not([hidden])", { timeout: 5000 });
  ok("上传 JSON 打开复盘", true);
  const progress1 = (await page.textContent("#replayProgress") || "").trim();
  ok("复盘从开局帧开始", progress1 === "1 / 3", progress1);
  await page.click("#replayNextBtn");
  const progress2 = (await page.textContent("#replayProgress") || "").trim();
  ok("复盘下一回合", progress2 === "2 / 3", progress2);
  await page.click("#replayCloseBtn");
  ok("复盘可关闭", true);
} catch (error) {
  console.error("E2E 失败:", error);
  results.push({ name: "unexpected", ok: false, detail: String(error && error.message || error) });
} finally {
  await browser.close();
}

const failed = results.filter(function (r) { return !r.ok; });
console.log("");
console.log("E2E: " + (results.length - failed.length) + "/" + results.length + " passed");
if (failed.length) process.exitCode = 1;
