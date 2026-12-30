"use strict";

const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { WebSocketServer, WebSocket } = require("ws");
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { z } = require("zod");

const app = express();
app.use(express.json({ limit: "2mb" }));

const server = http.createServer(app);
const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 1024 * 1024,
  perMessageDeflate: false
});

const PORT = Number(process.env.PORT || 3000);
const sessions = new Map();
const devicesByCode = new Map();
const devicesById = new Map();
const pending = new Map();

const SESSION_TTL = 60 * 60 * 1000;
const PAIR_CODE_TTL = 5 * 60 * 1000;
const RECONNECT_GRACE = 90 * 1000;
const REQUEST_TIMEOUT = 60 * 1000;
const MAX_PENDING = 100;
const HEARTBEAT_INTERVAL = 25 * 1000;

function log(event, details = {}) {
  console.log(new Date().toISOString(), event, JSON.stringify(details));
}

function makeId() {
  return crypto.randomBytes(24).toString("base64url");
}

function cleanCode(value) {
  return String(value || "").replace(/\D/g, "").slice(0, 8);
}

function isOpen(ws) {
  return !!ws && ws.readyState === WebSocket.OPEN;
}

function safeLogArgs(args) {
  const out = { ...args };
  if (Object.prototype.hasOwnProperty.call(out, "content")) {
    out.content = "[content omitted]";
  }
  return out;
}

function toolText(value) {
  return {
    content: [{
      type: "text",
      text: typeof value === "string" ? value : JSON.stringify(value, null, 2)
    }]
  };
}

function getSession(id) {
  const session = sessions.get(String(id || ""));
  if (!session || session.expiresAt <= Date.now()) {
    if (session) sessions.delete(session.id);
    throw new Error("Session expired. Run aimcp again and pair using its current code.");
  }
  return session;
}

function sendPending(item) {
  const device = devicesById.get(item.deviceId);
  if (!device || !isOpen(device.socket)) return false;

  try {
    device.socket.send(JSON.stringify({
      type: "request",
      id: item.id,
      session_id: item.sessionId,
      operation: item.operation,
      args: item.args
    }));
    item.sentAt = Date.now();
    log("DEVICE_REQUEST", {
      session: item.sessionId,
      operation: item.operation,
      request_id: item.id,
      args: safeLogArgs(item.args)
    });
    return true;
  } catch (error) {
    log("DEVICE_SEND_ERROR", { request_id: item.id, message: error.message });
    return false;
  }
}

function deviceRequest(session, operation, args = {}) {
  if (pending.size >= MAX_PENDING) {
    return Promise.reject(new Error("AIMCP server is busy. Retry shortly."));
  }

  const id = makeId();

  return new Promise((resolve, reject) => {
    const item = {
      id,
      sessionId: session.id,
      deviceId: session.deviceId,
      operation,
      args,
      resolve,
      reject,
      sentAt: null,
      timer: null
    };

    item.timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("Termux did not respond within 60 seconds. Check the phone connection and retry."));
    }, REQUEST_TIMEOUT);

    pending.set(id, item);
    sendPending(item);
  });
}

function registerMcpTools(mcp) {
  mcp.tool(
    "pair_device",
    "Pair with the user's currently running Termux AIMCP client using its current 8-digit code.",
    { code: z.string().regex(/^\d{8}$/) },
    async ({ code }) => {
      const normalized = cleanCode(code);
      const device = devicesByCode.get(normalized);

      if (!device || device.codeExpiresAt <= Date.now() || !isOpen(device.socket)) {
        throw new Error("Pairing code is invalid or expired. Ask the user to check the current code in Termux.");
      }
      if (device.pairedSessionId && sessions.has(device.pairedSessionId)) {
        throw new Error("This Termux client is already paired. Use its existing session or restart aimcp.");
      }

      const session = {
        id: makeId(),
        deviceId: device.deviceId,
        socket: device.socket,
        deviceName: device.deviceName,
        root: device.root,
        createdAt: Date.now(),
        expiresAt: Date.now() + SESSION_TTL
      };

      device.pairedSessionId = session.id;
      sessions.set(session.id, session);

      try {
        device.socket.send(JSON.stringify({
          type: "paired",
          session_id: session.id,
          expires_at: new Date(session.expiresAt).toISOString()
        }));
      } catch {}

      log("DEVICE_PAIRED", {
        session: session.id,
        device: device.deviceName,
        root: device.root
      });

      return toolText({
        paired: true,
        session_id: session.id,
        device_name: session.deviceName,
        root: session.root,
        expires_at: new Date(session.expiresAt).toISOString(),
        reconnect_grace_seconds: RECONNECT_GRACE / 1000,
        permissions: ["list", "read", "write", "mkdir", "delete", "move", "search", "stat"]
      });
    }
  );

  mcp.tool("list_files", "List files and folders inside the selected Termux root.", {
    session_id: z.string(),
    path: z.string().default(".")
  }, async ({ session_id, path }) => {
    const s = getSession(session_id);
    return toolText(await deviceRequest(s, "list", { path }));
  });

  mcp.tool("read_file", "Read a UTF-8 text file. Binary files and oversized files are rejected.", {
    session_id: z.string(),
    path: z.string(),
    max_bytes: z.number().int().min(1).max(1000000).default(200000)
  }, async ({ session_id, path, max_bytes }) => {
    const s = getSession(session_id);
    return toolText(await deviceRequest(s, "read", { path, max_bytes }));
  });

  mcp.tool("write_file", "Create or replace a UTF-8 text file inside the selected root.", {
    session_id: z.string(),
    path: z.string(),
    content: z.string().max(1000000)
  }, async ({ session_id, path, content }) => {
    const s = getSession(session_id);
    return toolText(await deviceRequest(s, "write", { path, content }));
  });

  mcp.tool("create_folder", "Create a folder and missing parent folders inside the selected root.", {
    session_id: z.string(),
    path: z.string()
  }, async ({ session_id, path }) => {
    const s = getSession(session_id);
    return toolText(await deviceRequest(s, "mkdir", { path }));
  });

  mcp.tool("delete_file", "Delete a file or an empty folder. Non-empty folder deletion is blocked.", {
    session_id: z.string(),
    path: z.string()
  }, async ({ session_id, path }) => {
    const s = getSession(session_id);
    return toolText(await deviceRequest(s, "delete", { path }));
  });

  mcp.tool("move_file", "Move or rename a file or folder inside the selected root.", {
    session_id: z.string(),
    from: z.string(),
    to: z.string()
  }, async ({ session_id, from, to }) => {
    const s = getSession(session_id);
    return toolText(await deviceRequest(s, "move", { from, to }));
  });

  mcp.tool("search_files", "Search file and folder names under a directory in the selected root.", {
    session_id: z.string(),
    query: z.string().min(1).max(200),
    path: z.string().default("."),
    limit: z.number().int().min(1).max(500).default(100)
  }, async ({ session_id, query, path, limit }) => {
    const s = getSession(session_id);
    return toolText(await deviceRequest(s, "search", { query, path, limit }));
  });

  mcp.tool("file_info", "Get file or folder metadata.", {
    session_id: z.string(),
    path: z.string()
  }, async ({ session_id, path }) => {
    const s = getSession(session_id);
    return toolText(await deviceRequest(s, "stat", { path }));
  });

  mcp.tool("disconnect_device", "Revoke the paired Termux session.", {
    session_id: z.string()
  }, async ({ session_id }) => {
    const s = getSession(session_id);
    sessions.delete(s.id);

    const device = devicesById.get(s.deviceId);
    if (device && device.pairedSessionId === s.id) {
      device.pairedSessionId = null;
      if (isOpen(device.socket)) {
        try { device.socket.send(JSON.stringify({ type: "revoke", session_id: s.id })); } catch {}
      }
    }

    for (const [id, item] of pending) {
      if (item.sessionId === s.id) {
        clearTimeout(item.timer);
        pending.delete(id);
        item.reject(new Error("AIMCP session was disconnected."));
      }
    }

    log("SESSION_REVOKED", { session: s.id });
    return toolText({ disconnected: true });
  });
}

app.get("/", (_req, res) => {
  res.type("html").send("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>AIMCP</title></head><body style=\"font:16px system-ui;background:#0b1020;color:#e8eefc;max-width:760px;margin:50px auto;padding:20px\"><h1>AIMCP · Termux Bridge</h1><p>Service is running.</p><p>MCP endpoint: <code>/mcp</code></p><p>Device WebSocket: <code>/device</code></p><p><a href=\"/health\">Health status</a></p></body></html>");
});

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "aimcp",
    version: "1.1.0",
    connected_devices: [...devicesById.values()].filter(d => isOpen(d.socket)).length,
    paired_sessions: sessions.size,
    pending_requests: pending.size,
    uptime_seconds: Math.floor(process.uptime())
  });
});

server.on("upgrade", (req, socket, head) => {
  let pathname;
  try {
    pathname = new URL(req.url, "http://localhost").pathname;
  } catch {
    socket.destroy();
    return;
  }

  if (pathname !== "/device") {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req));
});

wss.on("connection", ws => {
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });

  let device = null;
  let registered = false;

  ws.on("message", raw => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      ws.close(1003, "Invalid JSON");
      return;
    }

    if (!registered && msg.type === "register") {
      const code = cleanCode(msg.code);
      const deviceId = String(msg.device_id || "");

      if (!/^\d{8}$/.test(code) || !/^[a-zA-Z0-9_-]{16,100}$/.test(deviceId)) {
        ws.send(JSON.stringify({ type: "registered", ok: false, error: "Invalid device registration." }));
        ws.close(1008, "Invalid registration");
        return;
      }

      const existing = devicesById.get(deviceId);
      if (existing && existing.code !== code) {
        ws.send(JSON.stringify({ type: "registered", ok: false, error: "Device identity conflict. Restart aimcp to create a fresh session." }));
        ws.close(1008, "Device identity conflict");
        return;
      }

      const codeOwner = devicesByCode.get(code);
      if (codeOwner && codeOwner.deviceId !== deviceId && isOpen(codeOwner.socket)) {
        ws.send(JSON.stringify({ type: "registered", ok: false, error: "Pairing code collision. Restart aimcp." }));
        ws.close(1008, "Code collision");
        return;
      }

      device = existing || {
        deviceId,
        code,
        pairedSessionId: null,
        socket: null,
        offlineTimer: null
      };

      if (device.offlineTimer) clearTimeout(device.offlineTimer);
      if (device.socket && device.socket !== ws && isOpen(device.socket)) {
        try { device.socket.close(4001, "Replaced by reconnect"); } catch {}
      }

      device.socket = ws;
      device.deviceName = String(msg.device_name || "Termux device").slice(0, 80);
      device.root = String(msg.root || "~").slice(0, 500);
      device.codeExpiresAt = device.pairedSessionId ? Number.MAX_SAFE_INTEGER : Date.now() + PAIR_CODE_TTL;
      devicesById.set(deviceId, device);
      devicesByCode.set(code, device);
      registered = true;

      const session = device.pairedSessionId ? sessions.get(device.pairedSessionId) : null;
      if (session) {
        session.socket = ws;
        session.root = device.root;
        session.expiresAt = Date.now() + SESSION_TTL;
        ws.send(JSON.stringify({
          type: "paired",
          session_id: session.id,
          resumed: true,
          expires_at: new Date(session.expiresAt).toISOString()
        }));

        for (const item of pending.values()) {
          if (item.deviceId === deviceId) sendPending(item);
        }
      }

      ws.send(JSON.stringify({ type: "registered", ok: true, resumed: !!session }));
      log("DEVICE_ONLINE", {
        device: device.deviceName,
        root: device.root,
        resumed: !!session
      });
      return;
    }

    if (!registered || !device) {
      ws.close(1008, "Register first");
      return;
    }

    if (msg.type === "result" && msg.id) {
      const item = pending.get(String(msg.id));
      if (!item || item.deviceId !== device.deviceId) return;

      pending.delete(item.id);
      clearTimeout(item.timer);

      if (msg.ok === true) item.resolve(msg.result);
      else item.reject(new Error(String(msg.error || "Termux operation failed.")));

      return;
    }

    if (msg.type === "ping") {
      try { ws.send(JSON.stringify({ type: "pong", at: Date.now() })); } catch {}
    }
  });

  ws.on("close", () => {
    if (!device || device.socket !== ws) return;

    device.socket = null;
    const session = device.pairedSessionId ? sessions.get(device.pairedSessionId) : null;

    if (session) {
      session.socket = null;
      device.offlineTimer = setTimeout(() => {
        if (!device.socket && device.pairedSessionId === session.id) {
          sessions.delete(session.id);
          device.pairedSessionId = null;
          log("SESSION_EXPIRED_OFFLINE", { session: session.id });
          for (const [id, item] of pending) {
            if (item.sessionId === session.id) {
              clearTimeout(item.timer);
              pending.delete(id);
              item.reject(new Error("Termux did not reconnect in time. Run aimcp and pair again."));
            }
          }
        }
      }, RECONNECT_GRACE);
    } else {
      devicesByCode.delete(device.code);
      devicesById.delete(device.deviceId);
    }

    log("DEVICE_OFFLINE", { device: device.deviceName || "Termux device" });
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch { ws.terminate(); }
  }

  const now = Date.now();

  for (const [code, device] of devicesByCode) {
    if (!device.pairedSessionId && device.codeExpiresAt <= now) {
      devicesByCode.delete(code);
      devicesById.delete(device.deviceId);
      if (isOpen(device.socket)) device.socket.close(4002, "Pairing code expired");
    }
  }

  for (const [id, session] of sessions) {
    if (session.expiresAt <= now) {
      sessions.delete(id);
      const device = devicesById.get(session.deviceId);
      if (device && device.pairedSessionId === id) {
        device.pairedSessionId = null;
        if (isOpen(device.socket)) {
          try { device.socket.send(JSON.stringify({ type: "revoke", session_id: id })); } catch {}
        }
      }
      log("SESSION_EXPIRED", { session: id });
    }
  }
}, HEARTBEAT_INTERVAL);
heartbeat.unref();

app.get("/mcp", (_req, res) => {
  res.set("Allow", "POST");
  res.status(405).json({
    error: "Connect an MCP client to this URL using Streamable HTTP POST."
  });
});

app.delete("/mcp", (_req, res) => {
  res.set("Allow", "POST");
  res.status(405).json({ error: "Stateless MCP transport does not support DELETE." });
});

app.post("/mcp", async (req, res) => {
  const requestId = makeId();
  const mcp = new McpServer({ name: "aimcp-termux-bridge", version: "1.1.0" });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  let cleaned = false;

  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    try { await transport.close(); } catch {}
    try { await mcp.close(); } catch {}
  };

  res.once("close", () => { void cleanup(); });

  try {
    registerMcpTools(mcp);
    await mcp.connect(transport);
    log("MCP_REQUEST", { id: requestId, method: req.body?.method || "unknown" });
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    log("MCP_ERROR", {
      id: requestId,
      message: error?.message || String(error)
    });

    if (!res.headersSent) {
      res.status(500).json({
        error: "MCP request failed",
        message: error?.message || "Unknown server error",
        request_id: requestId
      });
    } else if (!res.writableEnded) {
      res.end();
    }

    await cleanup();
  }
});

app.use((error, _req, res, _next) => {
  log("HTTP_ERROR", { message: error?.message || String(error) });
  if (res.headersSent) return res.end();
  res.status(error?.status || 400).json({
    error: "Invalid HTTP request",
    message: error?.message || "Bad request"
  });
});

server.listen(PORT, "0.0.0.0", () => {
  log("SERVER_LISTENING", { port: PORT, version: "1.1.0" });
});

function shutdown() {
  log("SERVER_SHUTDOWN");
  clearInterval(heartbeat);

  for (const ws of wss.clients) {
    try { ws.close(1001, "Server shutting down"); } catch {}
  }

  for (const [id, item] of pending) {
    clearTimeout(item.timer);
    item.reject(new Error("AIMCP server is restarting."));
    pending.delete(id);
  }

  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
