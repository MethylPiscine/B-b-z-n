/*
 * 零依赖静态服务器。
 *   node serve.js
 * 然后打开 http://localhost:5173
 *
 * 绑定 0.0.0.0，同一局域网内的设备也可以用本机 IP 访问。
 */
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { URL } = require("node:url");

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || "0.0.0.0";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".bzp": "application/octet-stream",
  ".bzv": "application/octet-stream",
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

const catalog=require("./js/server/model-catalog").startCatalog();
for(const warning of catalog.warnings)console.warn("[AI]",warning);
const server = http.createServer(function (req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch (error) {
    send(res, 400, "Bad Request");
    return;
  }

  if(pathname==="/models/catalog.json")return send(res,200,JSON.stringify(catalog),MIME[".json"]);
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
    if(req.method==="HEAD"){
      res.writeHead(200,{"Content-Type":MIME[ext],"Content-Length":stat.size});
      return res.end();
    }
    if(stat.size>1024*1024&&[".bzp",".bzv",".json"].includes(ext)){
      res.writeHead(200,{"Content-Type":MIME[ext],"Content-Length":stat.size,"Cache-Control":"no-cache"});
      const stream=fs.createReadStream(filePath);
      stream.on("error",()=>res.destroy());
      res.on("close",()=>stream.destroy());
      stream.pipe(res);
      return;
    }
    fs.readFile(filePath, function (readError, data) {
      if (readError) {
        send(res, 500, "Internal Server Error");
        return;
      }
      send(res, 200, data, MIME[ext] || "application/octet-stream");
    });
  });
});

server.listen(PORT, HOST, function () {
  console.log("");
  console.log("  波波攒 · 本地服务器已启动");
  console.log("  Local:   http://localhost:" + PORT);
  console.log("  Network: http://<本机局域网 IP>:" + PORT);
  console.log("");

  const interfaces = os.networkInterfaces();
  Object.keys(interfaces).forEach(function (name) {
    (interfaces[name] || []).forEach(function (info) {
      if (info.family === "IPv4" && !info.internal) {
        console.log("  " + name + ": http://" + info.address + ":" + PORT);
      }
    });
  });
  console.log("");
  console.log("  Ctrl+C 停止");
});
