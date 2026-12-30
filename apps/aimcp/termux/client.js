#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const WebSocket = require("ws");

const CONFIG_FILE = path.join(os.homedir(), ".aimcp", "config.json");
let config;
let socket;
let reconnectTimer;
let stopped = false;
let paired = false;

function out(label, message) {
  const time = new Date().toLocaleTimeString();
  console.log(`[${time}] [AIMCP] [${label}] ${message}`);
}
function loadConfig() {
  try { config = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")); }
  catch { console.error("AIMCP is not configured. Run the installer again."); process.exit(1); }
  if (!config.server || !config.root) { console.error("Invalid ~/.aimcp/config.json"); process.exit(1); }
  config.root = path.resolve(config.root.replace(/^~/, os.homedir()));
}
function randomCode() {
  return String(crypto.randomInt(10000000, 100000000));
}
function isInside(root, target) {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel));
}
function safePath(input, allowMissing = false) {
  if (typeof input !== "string" || !input || input.includes("\0")) throw new Error("Invalid path.");
  const candidate = path.resolve(config.root, input);
  if (!isInside(config.root, candidate)) throw new Error("Access denied: path is outside the selected root.");
  let current = candidate;
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  const realExisting = fs.realpathSync(current);
  if (!isInside(config.root, realExisting)) throw new Error("Access denied: symlink escapes the selected root.");
  if (!allowMissing && !fs.existsSync(candidate)) throw new Error("Path does not exist.");
  if (fs.existsSync(candidate)) {
    const realTarget = fs.realpathSync(candidate);
    if (!isInside(config.root, realTarget)) throw new Error("Access denied: symlink escapes the selected root.");
    return realTarget;
  }
  if (!allowMissing) throw new Error("Path does not exist.");
  return candidate;
}
function displayPath(target) {
  const rel = path.relative(config.root, target);
  return rel || ".";
}
function walk(dir, callback, state) {
  if (state.count >= state.limit) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (state.count >= state.limit) break;
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    callback(full, entry);
    state.count++;
    if (entry.isDirectory()) walk(full, callback, state);
  }
}
function handle(operation, args) {
  const p = (v, missing = false) => safePath(v, missing);
  switch (operation) {
    case "list": {
      const dir = p(args.path || ".");
      if (!fs.statSync(dir).isDirectory()) throw new Error("Not a directory.");
      const entries = fs.readdirSync(dir, { withFileTypes: true }).map(e => {
        const full = path.join(dir, e.name);
        const st = fs.lstatSync(full);
        return { name: e.name, type: e.isDirectory() ? "directory" : e.isFile() ? "file" : e.isSymbolicLink() ? "symlink" : "other", size: st.size, modified: st.mtime.toISOString() };
      });
      out("LIST", `${displayPath(dir)} · ${entries.length} entries`);
      return { path: displayPath(dir), entries };
    }
    case "read": {
      const file = p(args.path);
      if (!fs.statSync(file).isFile()) throw new Error("Not a regular file.");
      const max = Math.min(Number(args.max_bytes) || 200000, 1000000);
      const st = fs.statSync(file);
      if (st.size > max) throw new Error(`File is ${st.size} bytes; limit is ${max} bytes.`);
      const content = fs.readFileSync(file);
      if (content.includes(0)) throw new Error("Binary file detected. Text reading is not supported for this file.");
      out("READ", `${displayPath(file)} · ${st.size} bytes`);
      return { path: displayPath(file), size: st.size, content: content.toString("utf8") };
    }
    case "write": {
      const file = p(args.path, true);
      const parent = fs.realpathSync(path.dirname(file));
      if (!isInside(config.root, parent)) throw new Error("Parent directory escapes the selected root.");
      if (fs.existsSync(file) && !fs.statSync(file).isFile()) throw new Error("Target is not a regular file.");
      fs.writeFileSync(file, String(args.content ?? ""), { encoding: "utf8", mode: 0o600 });
      out("WRITE", `${displayPath(file)} · ${Buffer.byteLength(String(args.content ?? ""))} bytes`);
      return { written: true, path: displayPath(file), size: fs.statSync(file).size };
    }
    case "mkdir": {
      const dir = p(args.path, true);
      fs.mkdirSync(dir, { recursive: true });
      out("MKDIR", displayPath(dir));
      return { created: true, path: displayPath(dir) };
    }
    case "delete": {
      const target = p(args.path);
      const st = fs.lstatSync(target);
      if (st.isDirectory()) {
        if (fs.readdirSync(target).length) throw new Error("Folder is not empty. Delete its contents first.");
        fs.rmdirSync(target);
      } else fs.unlinkSync(target);
      out("DELETE", displayPath(target));
      return { deleted: true, path: displayPath(target) };
    }
    case "move": {
      const from = p(args.from);
      const to = p(args.to, true);
      const parent = fs.realpathSync(path.dirname(to));
      if (!isInside(config.root, parent)) throw new Error("Destination escapes the selected root.");
      if (fs.existsSync(to)) throw new Error("Destination already exists.");
      fs.renameSync(from, to);
      out("MOVE", `${displayPath(from)} -> ${displayPath(to)}`);
      return { moved: true, from: args.from, to: args.to };
    }
    case "search": {
      const base = p(args.path || ".");
      if (!fs.statSync(base).isDirectory()) throw new Error("Search path is not a directory.");
      const query = String(args.query || "").toLowerCase();
      const limit = Math.min(Math.max(Number(args.limit) || 100, 1), 500);
      const matches = [];
      walk(base, (full, entry) => { if (entry.name.toLowerCase().includes(query)) matches.push({ path: displayPath(full), type: entry.isDirectory() ? "directory" : "file" }); }, { count: 0, limit: 10000 });
      out("SEARCH", `"${query}" in ${displayPath(base)} · ${matches.length} matches`);
      return { matches: matches.slice(0, limit), truncated: matches.length > limit };
    }
    case "stat": {
      const target = p(args.path);
      const st = fs.statSync(target);
      out("STAT", displayPath(target));
      return { path: displayPath(target), type: st.isDirectory() ? "directory" : st.isFile() ? "file" : "other", size: st.size, modified: st.mtime.toISOString(), created: st.birthtime.toISOString(), permissions: (st.mode & 0o777).toString(8) };
    }
    default: throw new Error("Unsupported operation.");
  }
}
function sendResult(id, ok, result, error) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "result", id, ok, ...(ok ? { result } : { error }) }));
}
function connect() {
  if (stopped) return;
  out("CONNECT", config.server);
  socket = new WebSocket(config.server.replace(/^http/, "ws").replace(/\/$/, "") + "/device");
  socket.on("open", () => {
    socket.send(JSON.stringify({ type: "register", code: config.code, device_name: os.hostname() + " (Termux)", root: config.root }));
  });
  socket.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.type === "registered") {
      if (!msg.ok) { out("ERROR", msg.error || "Registration rejected."); socket.close(); return; }
      paired = true;
      out("ONLINE", "Waiting for ChatGPT to pair. Keep this terminal running.");
      return;
    }
    if (msg.type === "request") {
      out("AI REQUEST", `${msg.operation} · ${JSON.stringify(msg.args || {})}`);
      try {
        const result = handle(msg.operation, msg.args || {});
        sendResult(msg.id, true, result);
        out("DONE", msg.operation);
      } catch (error) {
        sendResult(msg.id, false, null, error.message);
        out("DENIED/ERROR", error.message);
      }
    }
    if (msg.type === "revoke") {
      out("REVOKED", "The AI session was disconnected.");
      process.exit(0);
    }
  });
  socket.on("error", err => out("NETWORK", err.message));
  socket.on("close", () => {
    paired = false;
    if (!stopped) {
      out("RECONNECT", "Connection lost. Retrying in 5 seconds...");
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 5000);
    }
  });
}
function shutdown() {
  stopped = true;
  clearTimeout(reconnectTimer);
  out("STOP", "Disconnecting session.");
  if (socket) socket.close();
  setTimeout(() => process.exit(0), 300);
}
loadConfig();
config.code = randomCode();
console.log("\n========================================");
console.log("          AI MCP · TERMUX SESSION");
console.log("========================================");
console.log(" ACCESS CODE: " + config.code);
console.log(" SERVER:      " + config.server);
console.log(" ROOT:        " + config.root);
console.log("========================================");
console.log("Give the 8-digit code to ChatGPT when it asks.");
console.log("Keep this session running. Press CTRL+C to stop.\n");
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
connect();
