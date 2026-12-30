#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

function loadWebSocket() {
  const candidates = [];

  try {
    candidates.push(execFileSync("npm", ["root", "-g"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim());
  } catch {}

  if (process.env.PREFIX) {
    candidates.push(path.join(process.env.PREFIX, "lib", "node_modules"));
  }

  candidates.push("/data/data/com.termux/files/usr/lib/node_modules");

  for (const root of candidates) {
    if (!root) continue;
    try {
      return require(path.join(root, "ws"));
    } catch {}
  }

  console.error("[AIMCP] Missing global dependency. Run: npm install -g ws");
  process.exit(1);
}

const WebSocket = loadWebSocket();
const SERVER_URL = "https://aimcpsjg.onrender.com";
const WS_URL = SERVER_URL.replace(/^http/, "ws").replace(/\/+$/, "") + "/device";

const readline = require("readline");
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function log(label, message) {
  console.log("[" + new Date().toLocaleTimeString() + "] [AIMCP] [" + label + "] " + message);
}

function askRoot() {
  return new Promise(resolve => {
    rl.question("AIMCP root [~ = current directory]: ", answer => {
      const value = answer.trim();
      const chosen = !value || value === "~" || value === "."
        ? process.cwd()
        : value.replace(/^~(?=\/)/, os.homedir());

      let root;
      try {
        root = fs.realpathSync(path.resolve(chosen));
        if (!fs.statSync(root).isDirectory()) throw new Error("Not a directory");
      } catch (error) {
        console.error("[AIMCP] Invalid root folder: " + error.message);
        process.exit(1);
      }

      resolve(root);
    });
  });
}

function randomCode() {
  return String(crypto.randomInt(10000000, 100000000));
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === "" ||
    (!relative.startsWith(".." + path.sep) &&
     relative !== ".." &&
     !path.isAbsolute(relative));
}

function safePath(root, input, allowMissing = false) {
  if (typeof input !== "string" || !input.trim() || input.includes("\0")) {
    throw new Error("Invalid path.");
  }

  const candidate = path.resolve(root, input);
  if (!inside(root, candidate)) {
    throw new Error("Access denied: path is outside the selected root.");
  }

  let current = candidate;
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  const realExisting = fs.realpathSync(current);
  if (!inside(root, realExisting)) {
    throw new Error("Access denied: symlink escapes the selected root.");
  }

  if (fs.existsSync(candidate)) {
    const stats = fs.lstatSync(candidate);
    if (stats.isSymbolicLink()) {
      const realTarget = fs.realpathSync(candidate);
      if (!inside(root, realTarget)) {
        throw new Error("Access denied: symlink escapes the selected root.");
      }
      return realTarget;
    }
    const realTarget = fs.realpathSync(candidate);
    if (!inside(root, realTarget)) {
      throw new Error("Access denied: path escapes the selected root.");
    }
    return realTarget;
  }

  if (!allowMissing) throw new Error("Path does not exist.");
  return candidate;
}

function relative(root, target) {
  return path.relative(root, target) || ".";
}

function walk(root, start, state) {
  if (state.visited >= state.maxVisited) return;

  let entries;
  try {
    entries = fs.readdirSync(start, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (state.visited >= state.maxVisited) break;

    const full = path.join(start, entry.name);
    if (entry.isSymbolicLink()) continue;

    state.visited++;

    if (entry.name.toLowerCase().includes(state.query)) {
      state.matches.push({
        path: relative(root, full),
        type: entry.isDirectory() ? "directory" : "file"
      });
    }

    if (entry.isDirectory()) walk(root, full, state);
  }
}

function execute(root, operation, args = {}) {
  log("ROOT ENFORCED", root);

  switch (operation) {
    case "list": {
      const dir = safePath(root, args.path || ".");
      if (!fs.statSync(dir).isDirectory()) throw new Error("Not a directory.");

      const entries = fs.readdirSync(dir, { withFileTypes: true }).map(entry => {
        const full = path.join(dir, entry.name);
        const st = fs.lstatSync(full);
        return {
          name: entry.name,
          type: entry.isSymbolicLink() ? "symlink" :
            entry.isDirectory() ? "directory" :
            entry.isFile() ? "file" : "other",
          size: st.size,
          modified: st.mtime.toISOString()
        };
      });

      return { path: relative(root, dir), entries };
    }

    case "read": {
      const file = safePath(root, args.path);
      if (!fs.statSync(file).isFile()) throw new Error("Not a regular file.");

      const max = Math.min(Math.max(Number(args.max_bytes) || 200000, 1), 1000000);
      const data = fs.readFileSync(file);

      if (data.length > max) {
        throw new Error("File exceeds the read limit of " + max + " bytes.");
      }
      if (data.includes(0)) throw new Error("Binary file detected; text reading is not supported.");

      return {
        path: relative(root, file),
        size: data.length,
        content: data.toString("utf8")
      };
    }

    case "write": {
      const file = safePath(root, args.path, true);
      const parentPath = path.dirname(file);

      fs.mkdirSync(parentPath, { recursive: true });

      const realParent = fs.realpathSync(parentPath);
      if (!inside(root, realParent)) {
        throw new Error("Parent directory escapes the selected root.");
      }

      if (fs.existsSync(file)) {
        const st = fs.lstatSync(file);
        if (st.isSymbolicLink() || !st.isFile()) {
          throw new Error("Target must be a regular non-symlink file.");
        }
      }

      const content = String(args.content ?? "");
      const temporary = path.join(parentPath, ".aimcp-" + crypto.randomBytes(8).toString("hex") + ".tmp");

      try {
        fs.writeFileSync(temporary, content, { encoding: "utf8", mode: 0o600, flag: "wx" });
        fs.renameSync(temporary, file);
      } catch (error) {
        try { fs.rmSync(temporary, { force: true }); } catch {}
        throw error;
      }

      return {
        written: true,
        path: relative(root, file),
        size: Buffer.byteLength(content)
      };
    }

    case "mkdir": {
      const dir = safePath(root, args.path, true);
      fs.mkdirSync(dir, { recursive: true });

      const realDir = fs.realpathSync(dir);
      if (!inside(root, realDir)) throw new Error("Folder escapes the selected root.");

      return { created: true, path: relative(root, realDir) };
    }

    case "delete": {
      const target = safePath(root, args.path);
      if (target === root) throw new Error("Cannot delete the selected root.");

      const st = fs.lstatSync(target);
      if (st.isSymbolicLink()) throw new Error("Deleting symlinks is blocked.");

      if (st.isDirectory()) {
        if (fs.readdirSync(target).length) {
          throw new Error("Folder is not empty. Delete its contents first.");
        }
        fs.rmdirSync(target);
      } else {
        fs.unlinkSync(target);
      }

      return { deleted: true, path: relative(root, target) };
    }

    case "move": {
      const from = safePath(root, args.from);
      const to = safePath(root, args.to, true);
      const parent = path.dirname(to);

      if (!fs.existsSync(parent)) throw new Error("Destination folder does not exist.");
      const realParent = fs.realpathSync(parent);
      if (!inside(root, realParent)) throw new Error("Destination escapes the selected root.");
      if (fs.existsSync(to)) throw new Error("Destination already exists.");

      fs.renameSync(from, to);
      return {
        moved: true,
        from: relative(root, from),
        to: relative(root, to)
      };
    }

    case "search": {
      const base = safePath(root, args.path || ".");
      if (!fs.statSync(base).isDirectory()) throw new Error("Search path is not a directory.");

      const state = {
        query: String(args.query || "").toLowerCase(),
        matches: [],
        visited: 0,
        maxVisited: 10000
      };

      walk(root, base, state);

      const limit = Math.min(Math.max(Number(args.limit) || 100, 1), 500);
      return {
        matches: state.matches.slice(0, limit),
        visited: state.visited,
        truncated: state.matches.length > limit || state.visited >= state.maxVisited
      };
    }

    case "stat": {
      const target = safePath(root, args.path);
      const st = fs.statSync(target);

      return {
        path: relative(root, target),
        type: st.isDirectory() ? "directory" : st.isFile() ? "file" : "other",
        size: st.size,
        modified: st.mtime.toISOString(),
        created: st.birthtime.toISOString(),
        permissions: (st.mode & 0o777).toString(8)
      };
    }

    default:
      throw new Error("Unsupported operation: " + operation);
  }
}

async function main() {
  const root = await askRoot();
  rl.close();

  const code = randomCode();
  const deviceId = crypto.randomBytes(24).toString("hex");
  const completed = new Map();

  let socket = null;
  let reconnectTimer = null;
  let heartbeatTimer = null;
  let stopped = false;
  let registered = false;
  let pairedSessionId = null;
  let reconnectDelay = 1500;

  console.log("\n==========================================");
  console.log("             AIMCP TERMUX CLIENT");
  console.log("==========================================");
  console.log("SERVER: " + SERVER_URL);
  console.log("ROOT:   " + root);
  console.log("CODE:   " + code);
  console.log("==========================================");
  console.log("Enter the code in ChatGPT to pair.");
  console.log("The selected root is enforced on every operation.");
  console.log("Keep this terminal open. CTRL+C stops AIMCP.\n");

  function send(data) {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(data));
      return true;
    }
    return false;
  }

  function remember(id, response) {
    completed.set(id, response);
    while (completed.size > 200) {
      completed.delete(completed.keys().next().value);
    }
  }

  function respond(id, ok, result, error) {
    const response = {
      type: "result",
      id,
      session_id: pairedSessionId,
      ok,
      ...(ok ? { result } : { error })
    };

    remember(id, response);
    send(response);
  }

  function connect() {
    if (stopped) return;

    registered = false;
    log("CONNECT", WS_URL);

    socket = new WebSocket(WS_URL, {
      handshakeTimeout: 15000,
      perMessageDeflate: false,
      maxPayload: 1024 * 1024
    });

    socket.on("open", () => {
      reconnectDelay = 1500;
      send({
        type: "register",
        code,
        device_id: deviceId,
        device_name: os.hostname() + " (Termux)",
        root
      });
    });

    socket.on("message", raw => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        log("PROTOCOL ERROR", "Server sent invalid JSON.");
        return;
      }

      if (msg.type === "registered") {
        if (!msg.ok) {
          log("REGISTRATION FAILED", msg.error || "Registration rejected.");
          stopped = true;
          try { socket.close(); } catch {}
          process.exitCode = 1;
          return;
        }

        registered = true;
        log("ONLINE", msg.resumed ? "Connection restored; existing session resumed." : "Connected. Waiting for ChatGPT pairing.");
        return;
      }

      if (msg.type === "paired") {
        pairedSessionId = msg.session_id;
        log("PAIRED", msg.resumed ? "Existing session restored." : "ChatGPT paired successfully.");
        return;
      }

      if (msg.type === "pong") return;

      if (msg.type === "revoke") {
        if (!msg.session_id || msg.session_id === pairedSessionId) {
          pairedSessionId = null;
          log("REVOKED", "The remote session was disconnected.");
        }
        return;
      }

      if (msg.type === "request") {
        const id = String(msg.id || "");
        if (!id) return;

        if (!pairedSessionId || msg.session_id !== pairedSessionId) {
          respond(id, false, null, "No active matching AIMCP session.");
          return;
        }

        if (completed.has(id)) {
          send(completed.get(id));
          log("REPLAY", "Returned cached result for " + id);
          return;
        }

        log("AI REQUEST", msg.operation + " " + JSON.stringify(msg.args || {}));

        try {
          const result = execute(root, msg.operation, msg.args || {});
          respond(id, true, result);
          log("DONE", msg.operation);
        } catch (error) {
          respond(id, false, null, error.message);
          log("DENIED/ERROR", error.message);
        }
      }
    });

    socket.on("pong", () => {
      // The ws library automatically answers server ping frames.
    });

    socket.on("error", error => {
      log("NETWORK", error.message);
    });

    socket.on("close", (codeValue, reason) => {
      registered = false;

      if (stopped) return;

      log("RECONNECT", "Socket closed (" + codeValue + "). Retrying in " + Math.round(reconnectDelay / 1000) + "s.");

      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(Math.round(reconnectDelay * 1.7), 30000);
    });
  }

  function shutdown() {
    if (stopped) return;
    stopped = true;
    clearTimeout(reconnectTimer);
    clearInterval(heartbeatTimer);
    log("STOP", "Closing connection.");
    if (socket) {
      try { socket.close(1000, "Client stopped"); } catch {}
    }
    setTimeout(() => process.exit(0), 250).unref();
  }

  heartbeatTimer = setInterval(() => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      send({ type: "ping", at: Date.now() });
    }
  }, 20000);

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  connect();
}

main().catch(error => {
  console.error("[AIMCP] Fatal error:", error.message);
  process.exit(1);
});
