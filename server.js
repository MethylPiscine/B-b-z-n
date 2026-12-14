/*
 * 波波攒 · 静态服务器 + 联机房间 WebSocket 服务
 *
 * 用法：
 *   cd ver26.11.08
 *   node server.js
 * 然后打开 http://localhost:5173
 *
 * 联机入口：http://localhost:5173/online.html
 * 局域网内的其它设备用“本机 IP:5173/online.html”访问，用房间号加入。
 */
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { URL } = require("node:url");


const ws = require("./js/server/ws.js");
const { createRoomSystem } = require("./js/server/rooms.js");
const { setSeed } = require("./js/server/random.js");

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || "0.0.0.0";

/* ---------------- 启动参数 ---------------- */

function argValue(name) {
  const prefix = name + "=";
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === name) return true;
    if (arg.indexOf(prefix) === 0) return arg.slice(prefix.length);
  }
  return null;
}

const seedArg = process.env.BOBOZAN_SEED || argValue("--seed");
const SEED = seedArg && seedArg !== true ? setSeed(seedArg) : null;
const LOG_ENABLED = process.env.BOBOZAN_LOG === "1" || process.argv.indexOf("--log") >= 0;

let logStream = null;
if (LOG_ENABLED) {
  const logDir = path.join(ROOT, "logs");
  fs.mkdirSync(logDir, { recursive: true });
  logStream = fs.createWriteStream(path.join(logDir, "ws.log"), { flags: "a" });
}

function sanitize(value) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sanitize);
  const copy = Object.assign({}, value);
  delete copy.password;
  delete copy.token;
  if (Array.isArray(copy.slots)) copy.slots = copy.slots.map(sanitize);
  return copy;
}

function logEvent(kind, socketId, payload) {
  if (!logStream) return;
  try {
    logStream.write(JSON.stringify({
      time: new Date().toISOString(),
      kind: kind,
      socketId: socketId || null,
      payload: sanitize(payload)
    }) + "\n");
  } catch (error) { /* 日志失败不影响对局 */ }
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8"
};

function send(res, status, body, type) {
  res.writeHead(status, {
    "Content-Type": type || "text/plain; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

/* ---------------- 房间系统 ---------------- */

const sockets = new Map(); // socketId -> { socket, conn }
let socketCounter = 0;

const rooms = createRoomSystem(function (socketId, obj) {
  logEvent("out", socketId, obj);
  const client = sockets.get(socketId);
  if (client && client.conn) client.conn.send(obj);
});

/* ---------------- HTTP / 静态文件 ---------------- */

const server = http.createServer(function (req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch (error) {
    send(res, 400, "Bad Request");
    return;
  }

  if (pathname === "/api/health") {
    send(res, 200, JSON.stringify({ ok: true, service: "bobozan", time: Date.now() }), "application/json; charset=utf-8");
    return;
  }

  if (pathname === "/") pathname = "/index.html";

  const filePath = path.normalize(path.join(ROOT, pathname));
  const rootWithSep = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;
  if (filePath !== ROOT && !filePath.startsWith(rootWithSep)) {
    send(res, 403, "Forbidden");
    return;
  }

  fs.stat(filePath, function (statError, stat) {
    if (statError || !stat.isFile()) {
      send(res, 404, "Not Found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    fs.readFile(filePath, function (readError, data) {
      if (readError) {
        send(res, 500, "Internal Server Error");
        return;
      }
      send(res, 200, data, MIME[ext] || "application/octet-stream");
    });
  });
});

/* ---------------- WebSocket 升级 ---------------- */

server.on("upgrade", function (req, socket) {
  if (req.url !== "/ws" && req.url !== "/ws/") {
    socket.destroy();
    return;
  }
  if (!ws.upgrade(req, socket)) {
    socket.destroy();
    return;
  }

  const socketId = "s" + (++socketCounter);
  const client = { socket: socket, conn: null };
  logEvent("connect", socketId, { url: req.url });

  const onMessage = function (text) {
    let message;
    try {
      message = JSON.parse(text);
    } catch (error) {
      return;
    }
    logEvent("in", socketId, message);
    rooms.handle(socketId, message);
  };
  const onClose = function () {
    logEvent("disconnect", socketId, null);
    sockets.delete(socketId);
    rooms.onDisconnect(socketId);
  };

  client.conn = ws.attach(socket, onMessage, onClose);
  sockets.set(socketId, client);
});

async function startServer() {
  const table = require("./js/ai/table.js");
  for (const mode of ["standard","melee"]) await table.preloadServer(mode);
  server.listen(PORT, HOST, onListening);
}

function onListening() {
  logEvent("server_start", null, { port: PORT, host: HOST, seed: SEED, log: LOG_ENABLED });
  console.log("");
  if (SEED != null) console.log("  seed   " + SEED + "（可复现随机）");
  if (LOG_ENABLED) console.log("  log    " + path.join(ROOT, "logs", "ws.log"));
  console.log("  波波攒 · 服务器已启动（含联机房间）");
  console.log("  本地   http://localhost:" + PORT);
  console.log("  联机页 http://localhost:" + PORT + "/online.html");
  console.log("");

  const interfaces = os.networkInterfaces();
  Object.keys(interfaces).forEach(function (name) {
    (interfaces[name] || []).forEach(function (info) {
      if (info.family === "IPv4" && !info.internal) {
        console.log("  " + name + "  http://" + info.address + ":" + PORT + "/online.html");
      }
    });
  });
  console.log("");
  console.log("  Ctrl+C 停止");
}

startServer().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
