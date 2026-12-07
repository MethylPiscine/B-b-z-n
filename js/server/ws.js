/*
 * 波波攒 · 极简 WebSocket 服务端实现（零依赖）
 *
 * 只支持：
 *  - 握手升级
 *  - 文本帧（单帧，不做分片；浏览器发小 JSON 不会分片）
 *  - ping → pong
 *  - close
 */
"use strict";

const crypto = require("node:crypto");

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/* HTTP Upgrade 握手，成功返回 true */
function upgrade(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key) return false;
  const accept = crypto.createHash("sha1").update(key + GUID).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\n" +
    "Connection: Upgrade\r\n" +
    "Sec-WebSocket-Accept: " + accept + "\r\n\r\n"
  );
  return true;
}

/* 服务端 → 客户端：控制帧（opcode 0x9 ping / 0xA pong）或文本帧（0x1） */
function encodeFrame(opcode, payload) {
  const data = Buffer.from(payload || "", "utf8");
  const len = data.length;
  const first = 0x80 | opcode;
  let header;
  if (len < 126) {
    header = Buffer.from([first, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = first;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = first;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

/* 服务端 → 客户端：文本帧（不掩码） */
function encodeText(payload) {
  return encodeFrame(0x1, payload);
}

/* 尝试从缓冲中解析一帧；数据不足返回 null */
function tryParseFrame(buffer) {
  if (buffer.length < 2) return null;
  const b0 = buffer[0];
  const b1 = buffer[1];
  const opcode = b0 & 0x0f;
  const fin = (b0 & 0x80) !== 0;
  const masked = (b1 & 0x80) !== 0;

  let len = b1 & 0x7f;
  let offset = 2;
  if (len === 126) {
    if (buffer.length < 4) return null;
    len = buffer.readUInt16BE(2);
    offset = 4;
  } else if (len === 127) {
    if (buffer.length < 10) return null;
    len = Number(buffer.readBigUInt64BE(2));
    offset = 10;
  }

  let mask = null;
  if (masked) {
    if (buffer.length < offset + 4) return null;
    mask = buffer.slice(offset, offset + 4);
    offset += 4;
  }
  if (buffer.length < offset + len) return null;

  let payload = buffer.slice(offset, offset + len);
  if (masked) {
    payload = Buffer.from(payload);
    for (let i = 0; i < payload.length; i++) {
      payload[i] = payload[i] ^ mask[i % 4];
    }
  }
  return { consumed: offset + len, opcode: opcode, fin: fin, payload: payload };
}

/* 给一个 socket 挂载 ws 解析，返回 send(obj) 接口 */
function attach(socket, onMessage, onClose) {
  let buffer = Buffer.alloc(0);

  socket.on("data", function (chunk) {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const frame = tryParseFrame(buffer);
      if (!frame) break;
      buffer = buffer.slice(frame.consumed);
      if (frame.opcode === 0x1) {
        try {
          onMessage(frame.payload.toString("utf8"));
        } catch (error) { /* 忽略坏消息 */ }
      } else if (frame.opcode === 0x8) {
        socket.end();
        onClose();
        return;
      } else if (frame.opcode === 0x9) {
        socket.write(encodeFrame(0xA, frame.payload)); // pong
      }
    }
  });
  socket.on("close", onClose);
  socket.on("error", function () { /* 忽略 */ });

  return {
    send: function (obj) {
      if (!socket.destroyed) socket.write(encodeText(JSON.stringify(obj)));
    }
  };
}

module.exports = { upgrade: upgrade, encodeText: encodeText, attach: attach };
