// 启动本地服务后运行 node tools/e2e-online.mjs。两个隔离的浏览器上下文各操作一席。
import { chromium } from "playwright";
import assert from "node:assert/strict";

const url=new URL("online.html", process.env.BASE_URL || "http://127.0.0.1:5173/").href;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || undefined});
try {
  const host=await browser.newPage(),guest=await browser.newPage();
  const errors=[];
  for(const page of [host,guest]) {
    page.setDefaultTimeout(6500);
    page.on("pageerror",error=>errors.push(error.message));
    await page.goto(url);
  }
  await host.fill("#nameInput","甲");
  await host.click("#createBtn");
  await host.waitForSelector("#roomCode");
  const code=await host.innerText("#roomCode");
  await host.click("#addPlayerBtn");
  await host.waitForSelector("#slotList > :nth-child(2)");
  await guest.click("#tabJoin");
  await guest.fill("#joinNameInput","乙");
  await guest.fill("#codeInput",code);
  await guest.click("#joinBtn");
  await host.click("#startBtn");
  await guest.waitForSelector('#onlineArena .is-me[data-seat="1"]');
  await guest.reload();
  await guest.waitForSelector('#onlineArena .is-me[data-seat="1"]');
  await host.waitForSelector('#onlineArena .is-me[data-seat="0"]');
  for(const page of [host,guest]) {
    await page.click("#onlineActionGrid [data-action=selfdestruct]");
    await page.click("#onlineConfirm");
  }
  for(const page of [host,guest]) {
    await page.click(".motion-controls button:last-child");
    await page.click("#onlineRevealBtn");
    await page.waitForSelector("#onlineEnd");
    assert.equal(await page.isVisible("#onlineCloseBtn"),page===host);
  }
  await host.reload();
  await host.click("#onlineReplayBtn");
  await host.click("#replayNextBtn");
  assert.match(await host.innerText("#replayMeta"),/第 1 回合/);
  await host.click("#replayCloseBtn");
  await host.click("#onlineRestartBtn");
  await guest.waitForSelector("#lobbyScreen");
  assert.equal(await guest.innerText("#roomCode"),code);
  host.once("dialog",dialog=>dialog.accept());
  await host.click("#closeRoomBtn");
  await guest.waitForSelector("#connectScreen");
  assert.deepEqual(errors,[]);
  console.log("联机双人开局、重连、终局复盘、房主重开和关房通过");
} finally {
  await browser.close();
}
