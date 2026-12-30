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
const wss = new WebSocketServer({ noServer: true });
const PORT = Number(process.env.PORT || 3000);
const sessions = new Map();
const devicesByCode = new Map();
const pending = new Map();
const MAX_PENDING = 100;
const SESSION_TTL = 60 * 60 * 1000;
const REQUEST_TIMEOUT = 30000;

function log(event, details = {}) {
  console.log(new Date().toISOString(), event, JSON.stringify(details));
}
function cleanCode(value) {
  return String(value || "").replace(/\D/g, "").slice(0, 8);
}
function makeId() {
  return crypto.randomBytes(18).toString("base64url");
}
function publicSession(session) {
  return { session_id: session.id, device_name: session.deviceName, root: session.root, connected: session.socket.readyState === WebSocket.OPEN, expires_at: new Date(session.expiresAt).toISOString() };
}
function getSession(id) {
  const s = sessions.get(String(id || ""));
  if (!s || s.expiresAt < Date.now() || s.socket.readyState !== WebSocket.OPEN) throw new Error("Session is missing, expired, or disconnected. Ask the user to run aimcp again and pair with the new code.");
  return s;
}
function deviceRequest(session, operation, args = {}) {
  if (pending.size >= MAX_PENDING) return Promise.reject(new Error("Server is busy; retry shortly."));
  const requestId = makeId();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error("Termux device request timed out."));
    }, REQUEST_TIMEOUT);
    pending.set(requestId, { resolve, reject, timer, sessionId: session.id });
    session.socket.send(JSON.stringify({ type: "request", id: requestId, operation, args }));
    log("DEVICE_REQUEST", { session: session.id, operation, args: safeLogArgs(args) });
  });
}
function safeLogArgs(args) {
  const out = { ...args };
  if (out.content) out.content = "[content omitted]";
  return out;
}
function toolText(value) {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}
function registerMcpTools(mcp) {
  mcp.tool("pair_device", "Pair with a currently running Termux aimcp session using the 8-digit code shown in Termux. Ask the user for this code before calling.", { code: z.string().min(8).max(8) }, async ({ code }) => {
    const normalized = cleanCode(code);
    const device = devicesByCode.get(normalized);
    if (!device || device.socket.readyState !== WebSocket.OPEN) throw new Error("That code is invalid or the Termux session is offline. Ask the user to check the current code.");
    if (device.pairedSessionId) throw new Error("This Termux session has already been paired. Restart aimcp to generate a new code.");
    const session = { id: makeId(), socket: device.socket, deviceName: device.deviceName || "Termux device", root: device.root || "~", expiresAt: Date.now() + SESSION_TTL };
    device.pairedSessionId = session.id;
    sessions.set(session.id, session);
    log("DEVICE_PAIRED", { session: session.id, device: session.deviceName, root: session.root });
    return toolText({ paired: true, ...publicSession(session), permissions: ["list", "read", "write", "mkdir", "delete", "move", "search", "stat"] });
  });
  mcp.tool("list_files", "List files and folders in the paired Termux directory. Requires session_id from pair_device.", { session_id: z.string(), path: z.string().default(".") }, async ({ session_id, path }) => toolText(await deviceRequest(getSession(session_id), "list", { path })));
  mcp.tool("read_file", "Read a UTF-8 text file from the paired Termux directory.", { session_id: z.string(), path: z.string(), max_bytes: z.number().int().min(1).max(1000000).default(200000) }, async ({ session_id, path, max_bytes }) => toolText(await deviceRequest(getSession(session_id), "read", { path, max_bytes })));
  mcp.tool("write_file", "Create or replace a UTF-8 text file in the paired Termux directory. Use only when the user has requested the change.", { session_id: z.string(), path: z.string(), content: z.string().max(1000000) }, async ({ session_id, path, content }) => toolText(await deviceRequest(getSession(session_id), "write", { path, content })));
  mcp.tool("create_folder", "Create a folder, including missing parent folders.", { session_id: z.string(), path: z.string() }, async ({ session_id, path }) => toolText(await deviceRequest(getSession(session_id), "mkdir", { path })));
  mcp.tool("delete_file", "Delete a file or empty folder. Recursive folder deletion is intentionally not supported.", { session_id: z.string(), path: z.string() }, async ({ session_id, path }) => toolText(await deviceRequest(getSession(session_id), "delete", { path })));
  mcp.tool("move_file", "Move or rename a file or folder inside the permitted Termux root.", { session_id: z.string(), from: z.string(), to: z.string() }, async ({ session_id, from, to }) => toolText(await deviceRequest(getSession(session_id), "move", { from, to })));
  mcp.tool("search_files", "Search file and folder names under a directory.", { session_id: z.string(), query: z.string().min(1).max(200), path: z.string().default("."), limit: z.number().int().min(1).max(500).default(100) }, async ({ session_id, query, path, limit }) => toolText(await deviceRequest(getSession(session_id), "search", { query, path, limit })));
  mcp.tool("file_info", "Get file metadata such as type, size, and modified time.", { session_id: z.string(), path: z.string() }, async ({ session_id, path }) => toolText(await deviceRequest(getSession(session_id), "stat", { path })));
  mcp.tool("disconnect_device", "Disconnect and revoke the paired Termux session.", { session_id: z.string() }, async ({ session_id }) => {
    const s = getSession(session_id);
    sessions.delete(session_id);
    for (const [code, d] of devicesByCode) if (d.pairedSessionId === session_id) devicesByCode.delete(code);
    try { s.socket.send(JSON.stringify({ type: "revoke" })); } catch {}
    log("SESSION_REVOKED", { session: session_id });
    return toolText({ disconnected: true });
  });
}

app.get("/", (_req, res) => res.type("html").send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>AI MCP Termux Bridge</title><style>body{font:16px system-ui;background:#0b1020;color:#e8eefc;max-width:760px;margin:50px auto;padding:20px}code{color:#7ee7b5}a{color:#8bb7ff}.box{background:#151d33;padding:18px;border-radius:14px}</style></head><body><h1>AI MCP · Termux Bridge</h1><div class="box"><p>Remote filesystem bridge is running.</p><p>MCP endpoint: <code>/mcp</code></p><p>Device WebSocket: <code>/device</code></p><p>Health: <a href="/health">/health</a> · API docs: <a href="/docs">/docs</a></p></div><p>ChatGPT connection does not require a static server credential. Pairing still requires the one-time code displayed by the user's Termux session.</p></body></html>`));
app.get("/health", (_req, res) => res.json({ ok: true, service: "aimcp", connected_devices: devicesByCode.size, paired_sessions: sessions.size, uptime_seconds: Math.floor(process.uptime()) }));
app.get("/docs", (_req, res) => res.type("html").send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>AI MCP API Docs</title><style>body{font:15px system-ui;background:#0b1020;color:#e8eefc;max-width:850px;margin:35px auto;padding:20px;line-height:1.6}pre,code{background:#17213a;padding:3px 7px;border-radius:6px;color:#8de8bd}h2{margin-top:30px}a{color:#9bc2ff}</style></head><body><h1>AI MCP · API Documentation</h1><p>Streamable HTTP MCP endpoint: <code>POST /mcp</code> (also GET and DELETE for MCP transport lifecycle).</p><h2>Pairing flow</h2><ol><li>Run <code>aimcp</code> on the phone.</li><li>The phone opens an outbound WebSocket to <code>/device</code> and registers its temporary 8-digit code.</li><li>AI calls MCP tool <code>pair_device</code> with the code the user provides.</li><li>AI uses the returned <code>session_id</code> with filesystem tools.</li></ol><h2>MCP tools</h2><ul><li><code>pair_device</code></li><li><code>list_files</code>, <code>read_file</code>, <code>write_file</code></li><li><code>create_folder</code>, <code>delete_file</code>, <code>move_file</code></li><li><code>search_files</code>, <code>file_info</code>, <code>disconnect_device</code></li></ul><h2>Security</h2><p>The MCP HTTP endpoint has no static bearer/API key. The temporary pairing code is still required to access a phone. File paths are constrained to the root selected on the phone. Arbitrary shell execution is not exposed. Sessions are memory-only and expire after one hour or when the phone disconnects.</p><h2>Health</h2><p><code>GET /health</code> reports service health and active connection counts.</p><p><a href="/">Service home</a></p></body></html>`));

server.on("upgrade", (req, socket, head) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  if (pathname !== "/device") return socket.destroy();
  wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req));
});
wss.on("connection", ws => {
  let registeredCode = null;
  let device = null;
  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.type === "register") {
      const code = cleanCode(msg.code);
      if (code.length !== 8 || devicesByCode.has(code)) {
        ws.send(JSON.stringify({ type: "registered", ok: false, error: "Invalid or duplicate code" }));
        ws.close();
        return;
      }
      registeredCode = code;
      device = { socket: ws, deviceName: String(msg.device_name || "Termux device").slice(0, 80), root: String(msg.root || "~").slice(0, 200), pairedSessionId: null };
      devicesByCode.set(code, device);
      ws.send(JSON.stringify({ type: "registered", ok: true }));
      log("DEVICE_ONLINE", { device: device.deviceName, root: device.root });
      return;
    }
    if (msg.type === "result" && msg.id) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new Error(msg.error || "Termux operation failed."));
    }
  });
  ws.on("close", () => {
    if (registeredCode) devicesByCode.delete(registeredCode);
    if (device?.pairedSessionId) sessions.delete(device.pairedSessionId);
    for (const [id, p] of pending) if (device?.pairedSessionId === p.sessionId) {
      clearTimeout(p.timer); pending.delete(id); p.reject(new Error("Termux device disconnected."));
    }
    log("DEVICE_OFFLINE", { device: device?.deviceName || "unregistered" });
  });
});
// Stateless Streamable HTTP: create a fresh MCP server + transport for each POST.
// Reusing one transport across unrelated HTTP clients can break initialization and cause HTTP 500s.
app.get("/mcp", (_req, res) => {
  res.set("Allow", "POST");
  res.status(405).json({
    error: "This is an MCP endpoint, not a browser page. Connect an MCP client to this URL using Streamable HTTP POST."
  });
});
app.delete("/mcp", (_req, res) => {
  res.set("Allow", "POST");
  res.status(405).json({ error: "This server uses stateless MCP requests; DELETE is not supported." });
});
app.post("/mcp", async (req, res) => {
  const requestId = makeId();
  const mcp = new McpServer({ name: "aimcp-termux-bridge", version: "1.0.1" });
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
      message: error?.message || String(error),
      stack: process.env.NODE_ENV === "development" ? error?.stack : undefined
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
  res.status(error?.status || 400).json({ error: "Invalid HTTP request", message: error?.message || "Bad request" });
});

server.listen(PORT, "0.0.0.0", () => log("SERVER_LISTENING", { port: PORT }));
process.on("SIGTERM", () => {
  log("SERVER_SHUTDOWN");
  for (const s of sessions.values()) try { s.socket.close(); } catch {}
  server.close(() => process.exit(0));
});
