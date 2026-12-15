"use strict";
const express = require("express");
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { z } = require("zod");
const rb = require("./src/roblox");
const docs = require("./src/docs");
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));
const PORT = Number(process.env.PORT || 3000);
function auth(req, res, next) {
  const token = process.env.MCP_AUTH_TOKEN;
  if (token && req.headers.authorization !== "Bearer " + token) return res.status(401).json({ error: "Unauthorized" });
  next();
}
function makeServer() {
  const server = new McpServer({ name: "azuki-roblox-mcp", version: "1.0.0" });
  const output = value => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
  server.tool("get_server_info", "Get capabilities and credential configuration status. Never returns secrets.", {}, async () => output({
    name: "Azuki Roblox MCP", version: "1.0.0",
    configured: { UID: Boolean(process.env.UID), PID: Boolean(process.env.PID), KEY: Boolean(process.env.KEY) },
    formats: ["rbxlx", "rbxmx"], docs: "/docs"
  }));
  server.tool("get_documentation", "Read AI documentation for this MCP server.", {
    section: z.enum(["overview", "connection", "tools", "building", "publishing", "security"]).default("overview")
  }, async ({ section }) => ({ content: [{ type: "text", text: docs.section(section) }] }));
  server.tool("get_game_info", "Read metadata for the configured Roblox universe and place.", {}, async () => output(await rb.getGameInfo()));
  server.tool("create_project", "Create a temporary project workspace.", {
    name: z.string().min(1).max(64), description: z.string().max(500).default("")
  }, async args => output(rb.createProject(args)));
  server.tool("write_script", "Add or replace a Luau script in a project. Example path: ServerScriptService/Main.server.lua.", {
    projectId: z.string().min(1), path: z.string().min(1).max(180),
    source: z.string().max(200000),
    scriptType: z.enum(["Script", "LocalScript", "ModuleScript"]).default("Script")
  }, async args => output(rb.writeScript(args)));
  server.tool("create_model", "Generate an RBXMX model XML document.", {
    name: z.string().min(1).max(100),
    scripts: z.array(z.object({ name: z.string(), className: z.enum(["Script", "LocalScript", "ModuleScript"]), source: z.string() })).default([])
  }, async args => output(rb.buildModel(args)));
  server.tool("build_rbxlx", "Build a Roblox place XML document from a project workspace.", {
    projectId: z.string().min(1)
  }, async ({ projectId }) => output(rb.buildPlace(projectId)));
  server.tool("build_rbxmx", "Build a Roblox model XML document.", {
    name: z.string().min(1).max(100),
    scripts: z.array(z.object({ name: z.string(), className: z.enum(["Script", "LocalScript", "ModuleScript"]), source: z.string() })).default([])
  }, async args => output(rb.buildModel(args)));
  server.tool("validate_project", "Perform basic structural validation on an RBXLX or RBXMX XML document.", {
    xml: z.string().min(1).max(5000000), format: z.enum(["rbxlx", "rbxmx"])
  }, async args => output(rb.validateXml(args.xml, args.format)));
  server.tool("publish_place", "Publish a place file to the configured Roblox place. Requires explicit user approval.", {
    fileContent: z.string().min(1).max(12000000),
    encoding: z.enum(["utf8", "base64"]).default("utf8"),
    fileName: z.string().default("place.rbxlx"),
    confirmed: z.boolean()
  }, async args => {
    if (!args.confirmed) throw new Error("Publishing requires explicit user approval and confirmed=true.");
    return output(await rb.publishPlace(args));
  });
  server.tool("check_publish", "Get guidance and metadata for verifying a published place version.", {
    operationId: z.string().min(1)
  }, async ({ operationId }) => output(rb.checkPublish(operationId)));
  return server;
}
app.get("/health", (req, res) => res.json({ ok: true, service: "azuki-roblox-mcp", version: "1.0.0" }));
app.get("/", (req, res) => res.redirect("/docs"));
app.get("/docs", (req, res) => res.type("html").send(docs.html));
app.get("/docs/ai", (req, res) => res.type("text/markdown").send(docs.ai));
app.get("/llms.txt", (req, res) => res.type("text/plain").send(docs.llms));
app.get("/openapi.json", (req, res) => res.json(docs.openapi));
app.get("/api/info", (req, res) => res.json({ name: "Azuki Roblox MCP", version: "1.0.0", endpoints: ["/mcp", "/docs", "/docs/ai", "/llms.txt", "/openapi.json", "/health"] }));
app.all("/mcp", auth, async (req, res) => {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  const server = makeServer();
  res.on("close", () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    if (!res.headersSent) res.status(500).json({ error: "MCP request failed", message: error.message });
  }
});
app.use((err, req, res, next) => res.status(400).json({ error: "Bad request", message: err.message }));
app.listen(PORT, "0.0.0.0", () => console.log("Azuki Roblox MCP listening on " + PORT));
