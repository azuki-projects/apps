"use strict";

const express = require("express");
const archiver = require("archiver");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { once } = require("node:events");
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { z } = require("zod");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const STORAGE_DIR = path.resolve(process.env.STORAGE_DIR || path.join(__dirname, "data", "archives"));
const TTL_MS = 3 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const MAX_FILES = 150;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const MAX_JSON_BYTES = "25mb";
const archives = new Map();
const requestBuckets = new Map();

fs.mkdirSync(STORAGE_DIR, { recursive: true });
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.json({ limit: MAX_JSON_BYTES }));

function safeArchiveName(value) {
  const name = String(value || "azuki-archive")
    .normalize("NFKC")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 64);
  return name || "azuki-archive";
}

function safeFilePath(value) {
  if (typeof value !== "string" || !value || value.includes("\0")) {
    throw new Error("Each file needs a valid relative path.");
  }
  const normalized = value.replace(/\\/g, "/");
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error("Absolute file paths are not allowed.");
  }
  const parts = normalized.split("/");
  if (parts.some(part => !part || part === "." || part === "..")) {
    throw new Error("File paths cannot contain empty, dot, or parent-directory segments.");
  }
  return parts.join("/");
}

function getBaseUrl(req) {
  const configured = process.env.PUBLIC_BASE_URL;
  if (configured) return configured.replace(/\/+$/, "");
  return `${req.protocol}://${req.get("host")}`;
}

function rateLimit(req, res, next) {
  const now = Date.now();
  const key = req.ip || "unknown";
  const bucket = requestBuckets.get(key) || [];
  const recent = bucket.filter(timestamp => now - timestamp < 60 * 60 * 1000);
  if (recent.length >= 30) {
    return res.status(429).json({ error: "Creation limit reached. Try again later." });
  }
  recent.push(now);
  requestBuckets.set(key, recent);
  next();
}

async function buildArchive({ name, files, directories = [] }, baseUrl) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("Provide at least one file.");
  }
  if (files.length > MAX_FILES) {
    throw new Error(`A ZIP can contain at most ${MAX_FILES} files.`);
  }
  if (!Array.isArray(directories)) {
    throw new Error("directories must be an array of relative directory paths.");
  }

  const seen = new Set();
  let totalBytes = 0;
  const normalizedFiles = files.map((file, index) => {
    if (!file || typeof file !== "object") throw new Error(`File ${index + 1} is invalid.`);
    const filePath = safeFilePath(file.path);
    if (seen.has(filePath)) throw new Error(`Duplicate file path: ${filePath}`);
    seen.add(filePath);

    let buffer;
    if (file.encoding === "base64") {
      if (typeof file.content !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.content)) {
        throw new Error(`File ${filePath} has invalid base64 content.`);
      }
      buffer = Buffer.from(file.content, "base64");
    } else {
      if (typeof file.content !== "string") throw new Error(`File ${filePath} content must be text or base64.`);
      buffer = Buffer.from(file.content, "utf8");
    }

    if (buffer.length > MAX_FILE_BYTES) throw new Error(`File ${filePath} exceeds the 5 MiB per-file limit.`);
    totalBytes += buffer.length;
    return { path: filePath, buffer };
  });

  if (totalBytes > MAX_TOTAL_BYTES) throw new Error("The combined uncompressed file size cannot exceed 20 MiB.");

  const normalizedDirectories = directories.map(safeFilePath);
  for (const directory of normalizedDirectories) {
    if (seen.has(directory)) throw new Error(`A file already uses this path: ${directory}`);
    seen.add(directory);
  }

  const id = crypto.randomBytes(32).toString("hex");
  const archiveName = safeArchiveName(name);
  const filename = `${archiveName}.zip`;
  const diskPath = path.join(STORAGE_DIR, `${id}.zip`);
  const output = fs.createWriteStream(diskPath);
  const zip = archiver("zip", { zlib: { level: 9 } });

  zip.on("warning", error => {
    if (error.code !== "ENOENT") output.destroy(error);
  });
  zip.on("error", error => output.destroy(error));
  zip.pipe(output);

  for (const directory of normalizedDirectories) zip.append("", { name: `${directory}/` });
  for (const file of normalizedFiles) zip.append(file.buffer, { name: file.path });

  const finished = once(output, "close");
  await zip.finalize();
  await finished;

  const createdAt = Date.now();
  const expiresAt = createdAt + TTL_MS;
  const record = { id, filename, diskPath, createdAt, expiresAt, fileCount: normalizedFiles.length };
  archives.set(id, record);

  return {
    id,
    filename,
    file_count: normalizedFiles.length,
    size_bytes: fs.statSync(diskPath).size,
    created_at: new Date(createdAt).toISOString(),
    expires_at: new Date(expiresAt).toISOString(),
    download_path: `/download/${id}/${encodeURIComponent(filename)}`,
    download_url: `${baseUrl}/download/${id}/${encodeURIComponent(filename)}`
  };
}

async function removeArchive(id) {
  const record = archives.get(id);
  if (!record) return false;
  archives.delete(id);
  await fs.promises.rm(record.diskPath, { force: true }).catch(() => {});
  return true;
}

async function cleanupExpired() {
  const now = Date.now();
  for (const [id, record] of archives) {
    if (record.expiresAt <= now) await removeArchive(id);
  }
  // Also remove old files left behind by a previous process start.
  const entries = await fs.promises.readdir(STORAGE_DIR, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".zip")) continue;
    const fullPath = path.join(STORAGE_DIR, entry.name);
    const stat = await fs.promises.stat(fullPath).catch(() => null);
    if (stat && now - stat.mtimeMs >= TTL_MS) {
      await fs.promises.rm(fullPath, { force: true }).catch(() => {});
    }
  }
}

function registerMcpTools(server, req) {
  server.registerTool(
    "text_to_zip",
    {
      description: "Create a downloadable ZIP archive from generated files and optional empty directories. Text is UTF-8 by default; set encoding to base64 for binary file contents. No authentication is required. Download links expire after 3 hours.",
      inputSchema: {
        name: z.string().optional().describe("Archive filename without the .zip extension."),
        files: z.array(z.object({
          path: z.string().describe("Relative path inside the ZIP, such as src/index.js."),
          content: z.string().describe("Complete file contents."),
          encoding: z.enum(["utf8", "base64"]).optional().describe("Use base64 for binary content; otherwise UTF-8.")
        })).min(1).max(MAX_FILES),
        directories: z.array(z.string()).optional().describe("Optional empty relative directories to include.")
      }
    },
    async ({ name, files, directories }) => {
      try {
        const normalized = files.map(file => ({ ...file, encoding: file.encoding === "base64" ? "base64" : "utf8" }));
        const result = await buildArchive({ name, files: normalized, directories: directories || [] }, getBaseUrl(req));
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: error.message }] };
      }
    }
  );

  server.registerTool(
    "list_active_archives",
    { description: "List ZIP archives created by this running server that have not expired." },
    async () => {
      const now = Date.now();
      const active = [...archives.values()].filter(item => item.expiresAt > now).map(item => ({
        id: item.id,
        filename: item.filename,
        file_count: item.fileCount,
        created_at: new Date(item.createdAt).toISOString(),
        expires_at: new Date(item.expiresAt).toISOString()
      }));
      return { content: [{ type: "text", text: JSON.stringify(active, null, 2) }] };
    }
  );

  server.registerTool(
    "delete_archive",
    {
      description: "Delete one active ZIP archive by its archive ID.",
      inputSchema: { id: z.string().regex(/^[a-f0-9]{64}$/) }
    },
    async ({ id }) => {
      const deleted = await removeArchive(id);
      return { content: [{ type: "text", text: JSON.stringify({ deleted, id }) }] };
    }
  );
}

app.get("/health", (req, res) => res.json({ ok: true, service: "Text to ZIP — Azuki" }));
app.get("/api/info", (req, res) => res.json({
  name: "Text to ZIP — Azuki",
  mcp_endpoint: "/mcp",
  retention_hours: 3,
  authentication: "none",
  limits: { files_per_archive: MAX_FILES, max_file_bytes: MAX_FILE_BYTES, max_total_bytes: MAX_TOTAL_BYTES }
}));

app.get("/docs", (req, res) => res.type("html").send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Text to ZIP — Docs</title><style>body{font:16px system-ui;max-width:850px;margin:40px auto;padding:0 18px;background:#0b0d12;color:#e8edf5;line-height:1.6}a{color:#8ab4ff}code,pre{background:#171c26;padding:3px 6px;border-radius:6px;overflow:auto}h1,h2{color:#fff}</style><h1>Text to ZIP — Azuki</h1><p>Turn generated files into a ZIP download. No API key or login is required.</p><h2>MCP connection</h2><p>Configure your MCP client to connect to <code>${getBaseUrl(req)}/mcp</code> using Streamable HTTP.</p><h2>Tool: text_to_zip</h2><p>Arguments: <code>name</code>, <code>files</code> (array of <code>{path, content, encoding?}</code>), and optional <code>directories</code>. Content is UTF-8 unless <code>encoding</code> is <code>base64</code>.</p><h2>Other tools</h2><ul><li><code>list_active_archives</code> — list active archives.</li><li><code>delete_archive</code> — delete an archive by ID.</li></ul><h2>HTTP API</h2><p><code>POST /api/archives</code> accepts JSON with <code>name</code>, <code>files</code>, and optional <code>directories</code>. Download with <code>GET /download/:id/:filename</code>.</p><h2>Limits and retention</h2><ul><li>150 files per archive.</li><li>5 MiB per file; 20 MiB total uncompressed.</li><li>30 archive creations per IP per hour.</li><li>Archives expire after 3 hours and are removed by a background cleanup task.</li></ul><p>On Render Free, the local filesystem is ephemeral. A restart or redeploy can remove archives earlier than their 3-hour expiry unless a persistent disk is attached.</p><p><a href="/">Open the web app</a> · <a href="/openapi.json">OpenAPI JSON</a></p></html>`));

app.get("/openapi.json", (req, res) => {
  res.json({
    openapi: "3.1.0",
    info: { title: "Text to ZIP — Azuki", version: "1.0.0" },
    servers: [{ url: getBaseUrl(req) }],
    paths: {
      "/api/archives": {
        post: {
          summary: "Create a ZIP archive",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["files"],
                  properties: {
                    name: { type: "string" },
                    files: {
                      type: "array",
                      items: {
                        type: "object",
                        required: ["path", "content"],
                        properties: {
                          path: { type: "string" },
                          content: { type: "string" },
                          encoding: { type: "string", enum: ["utf8", "base64"] }
                        }
                      }
                    },
                    directories: { type: "array", items: { type: "string" } }
                  }
                }
              }
            }
          },
          responses: {
            "201": { description: "Archive created" },
            "400": { description: "Invalid input" },
            "429": { description: "Creation limit reached" }
          }
        }
      },
      "/download/{id}/{filename}": {
        get: {
          summary: "Download a ZIP archive",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { name: "filename", in: "path", required: true, schema: { type: "string" } }
          ],
          responses: {
            "200": { description: "ZIP file" },
            "404": { description: "Not found or expired" }
          }
        }
      }
    }
  });
});

app.post("/api/archives", rateLimit, async (req, res) => {
  try {
    const result = await buildArchive(req.body || {}, getBaseUrl(req));
    res.status(201).json(result);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get("/download/:id/:filename", async (req, res) => {
  const record = archives.get(req.params.id);
  if (!record || record.expiresAt <= Date.now() || !fs.existsSync(record.diskPath)) {
    if (record) await removeArchive(record.id);
    return res.status(404).json({ error: "Archive not found or expired." });
  }
  res.download(record.diskPath, record.filename);
});

app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.post("/mcp", rateLimit, async (req, res) => {
  const server = new McpServer({ name: "text-to-zip-azuki", version: "1.0.0" });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  registerMcpTools(server, req);
  res.on("close", () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    if (!res.headersSent) res.status(500).json({ error: error.message });
  }
});

app.get("/mcp", (req, res) => res.status(405).set("Allow", "POST").send("Use POST for Streamable HTTP MCP requests."));
app.delete("/mcp", (req, res) => res.status(405).set("Allow", "POST").send("Stateless MCP endpoint."));

setInterval(() => cleanupExpired().catch(error => console.error("Cleanup failed:", error.message)), CLEANUP_INTERVAL_MS).unref();
cleanupExpired().catch(error => console.error("Initial cleanup failed:", error.message));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Text to ZIP — Azuki listening on 0.0.0.0:${PORT}`);
});
