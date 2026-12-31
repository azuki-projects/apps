const http = require("node:http");
const dns = require("node:dns").promises;
const net = require("node:net");

const PORT = Number(process.env.PORT || 3000);
const TTL = 24 * 60 * 60 * 1000;
const MAX_BODY = 2 * 1024 * 1024;
const KEY_RE = /^[A-Za-z0-9_-]{32,128}$/;
const tunnels = new Map();

function cors() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept, Mcp-Session-Id, Last-Event-ID, MCP-Protocol-Version",
    "Access-Control-Expose-Headers": "Mcp-Session-Id, Content-Type, MCP-Protocol-Version, WWW-Authenticate"
  };
}
function send(res, status, value, headers = {}) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": body.length, "Cache-Control": "no-store", ...cors(), ...headers });
  res.end(body);
}
async function body(req, limit = MAX_BODY) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("Request body too large."), { statusCode: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function validKey(key) { return typeof key === "string" && KEY_RE.test(key); }
function publicV4(ip) {
  const p = ip.split(".").map(Number); if (p.length !== 4 || p.some(n => n < 0 || n > 255)) return false;
  const [a,b,c] = p;
  if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 168)) || (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0 && c === 113)) return false;
  return true;
}
function publicV6(ip) {
  const s = ip.toLowerCase().split("%")[0];
  if (s.startsWith("::ffff:")) return false;
  const first = parseInt(s.split(":")[0] || "0", 16);
  return Number.isFinite(first) && first >= 0x2000 && first < 0x4000 && !s.startsWith("2001:db8:") && !s.startsWith("2001:10:");
}
async function validateTunnel(raw) {
  if (typeof raw !== "string" || raw.length > 2048) throw new Error("Invalid tunnelUrl.");
  let u; try { u = new URL(raw); } catch { throw new Error("Invalid tunnelUrl."); }
  if (u.protocol !== "https:" || u.username || u.password || u.hash) throw new Error("tunnelUrl must be HTTPS without embedded credentials.");
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa") || !host.includes(".")) throw new Error("Private or local tunnel hosts are not allowed.");
  const ip = net.isIP(host.replace(/^\[|\]$/g, ""));
  const addresses = ip ? [{ address: host.replace(/^\[|\]$/g, ""), family: ip }] : await dns.lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(x => x.family === 4 ? !publicV4(x.address) : !publicV6(x.address))) throw new Error("Tunnel host must resolve only to public IP addresses.");
  return u.toString();
}
function getRecord(key) {
  const item = tunnels.get(key);
  if (!item) return null;
  if (Date.now() - item.updatedAt > TTL) { tunnels.delete(key); return null; }
  return item;
}
async function register(req, res, url) {
  if (req.method === "OPTIONS") return res.writeHead(204, cors()).end();
  if (req.method === "POST") {
    let data;
    try { data = JSON.parse((await body(req, 16384)).toString("utf8") || "{}"); }
    catch (e) { return send(res, e.statusCode || 400, { ok: false, error: e.message || "Invalid JSON." }); }
    if (!validKey(data.key)) return send(res, 400, { ok: false, error: "key must be 32-128 URL-safe characters." });
    if (data.token != null && (typeof data.token !== "string" || data.token.length > 512)) return send(res, 400, { ok: false, error: "Invalid token." });
    let tunnelUrl;
    try { tunnelUrl = await validateTunnel(data.tunnelUrl); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    tunnels.set(data.key, { tunnelUrl, token: typeof data.token === "string" ? data.token.trim() : "", updatedAt: Date.now() });
    const proto = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    return send(res, 200, { ok: true, permanentMcpUrl: proto + "://" + host + "/api/mcp/" + data.key, storage: "memory", ttlSeconds: TTL / 1000 });
  }
  if (req.method === "DELETE") {
    let key = url.searchParams.get("key");
    try { const b = await body(req, 16384); if (b.length) key = JSON.parse(b.toString("utf8")).key || key; } catch {}
    if (!validKey(key)) return send(res, 400, { ok: false, error: "Invalid key." });
    return send(res, 200, { ok: true, deleted: tunnels.delete(key) });
  }
  res.setHeader("Allow", "POST, DELETE, OPTIONS");
  return send(res, 405, { ok: false, error: "Use POST or DELETE." });
}
async function proxy(req, res, key, incoming) {
  if (req.method === "OPTIONS") return res.writeHead(204, cors()).end();
  if (!["POST", "GET", "DELETE"].includes(req.method)) return send(res, 405, { error: "Method not allowed." }, { Allow: "POST, GET, DELETE, OPTIONS" });
  if (!validKey(key)) return send(res, 400, { error: "Invalid MCP key." });
  const record = getRecord(key);
  if (!record) return send(res, 503, { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Rustudio is offline or has not registered. Toggle MCP off/on in RuStudio." } });
  let raw; try { raw = await body(req); } catch (e) { return send(res, e.statusCode || 400, { error: e.message }); }
  const target = new URL(record.tunnelUrl);
  for (const [k,v] of incoming.searchParams) target.searchParams.append(k,v);
  const headers = new Headers({ "bypass-tunnel-reminder": "true" });
  for (const h of ["content-type","accept","mcp-session-id","last-event-id","mcp-protocol-version"]) if (req.headers[h]) headers.set(h, req.headers[h]);
  if (req.headers.authorization) headers.set("authorization", req.headers.authorization);
  else if (record.token) headers.set("authorization", "Bearer " + record.token);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55000);
  try {
    const upstream = await fetch(target, { method: req.method, headers, body: req.method === "GET" || req.method === "DELETE" ? undefined : raw, redirect: "manual", signal: controller.signal });
    if (upstream.status >= 300 && upstream.status < 400) { if (upstream.body) await upstream.body.cancel().catch(()=>{}); return send(res, 502, { error: "Upstream redirect blocked." }); }
    for (const h of ["content-type","mcp-session-id","mcp-protocol-version","allow","www-authenticate","cache-control"]) { const v = upstream.headers.get(h); if (v) res.setHeader(h,v); }
    res.setHeader("Access-Control-Allow-Origin", "*");
    if ((upstream.headers.get("content-type") || "").includes("text/event-stream")) { res.setHeader("Cache-Control","no-cache, no-transform"); res.setHeader("X-Accel-Buffering","no"); }
    res.writeHead(upstream.status);
    if (!upstream.body) return res.end();
    const reader = upstream.body.getReader();
    while (true) { const part = await reader.read(); if (part.done) break; if (part.value && !res.write(Buffer.from(part.value))) await new Promise(resolve => res.once("drain",resolve)); }
    res.end();
  } catch (e) {
    if (!res.headersSent) send(res,503,{ jsonrpc:"2.0",id:null,error:{code:-32002,message:e.name === "AbortError" ? "Upstream timed out." : "Could not reach the RuStudio tunnel."} });
    else res.end();
  } finally { clearTimeout(timer); }
}
const server = http.createServer(async (req,res) => {
  const url = new URL(req.url || "/", "http://localhost");
  if (url.pathname === "/health" || url.pathname === "/healthz") return send(res,200,{ok:true,service:"rustudio-render-relay",activeTunnels:tunnels.size});
  if (url.pathname === "/") return send(res,200,{ok:true,name:"RuStudio Render MCP Relay",endpoints:["/api/register","/api/mcp/{connect_code}","/health"]});
  if (url.pathname === "/api/register") return register(req,res,url);
  const match = url.pathname.match(/^\/api\/mcp\/([^/]+)\/?$/) || url.pathname.match(/^\/mcp\/([^/]+)\/?$/);
  if (match) return proxy(req,res,match[1],url);
  return send(res,404,{ok:false,error:"Not found."});
});
server.requestTimeout = 65000;
server.headersTimeout = 70000;
server.listen(PORT,"0.0.0.0",()=>console.log("RuStudio MCP relay listening on " + PORT));
process.on("SIGTERM",()=>server.close(()=>process.exit(0)));
