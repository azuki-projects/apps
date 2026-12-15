"use strict";

const crypto = require("node:crypto");
const express = require("express");
const { z } = require("zod");
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { requestHttps } = require("./src/requester");

const PORT = Number(process.env.PORT) || 10000;
const HOST = "0.0.0.0";
const API_KEY = process.env.MCP_API_KEY;

if (!API_KEY || API_KEY.length < 32) {
  console.error("Startup blocked: set MCP_API_KEY to a random secret of at least 32 characters.");
  process.exit(1);
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb", strict: true }));

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function requireMcpKey(req, res, next) {
  const auth = req.headers.authorization || "";
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match || !safeEqual(match[1], API_KEY)) {
    res.set("WWW-Authenticate", "Bearer");
    return res.status(401).json({ error: "Unauthorized. Provide the configured MCP bearer token." });
  }
  next();
}

const overview = `# Azuki HTTP Client

Azuki HTTP Client is a Streamable HTTP Model Context Protocol (MCP) server.
It exposes a tool named http_request for calling public HTTPS API endpoints.

- MCP endpoint: POST /mcp
- Health endpoint: GET /health
- Documentation: GET /docs and /docs/quickstart.md
- OpenAPI description: GET /openapi.json

Every MCP request requires an Authorization: Bearer <MCP_API_KEY> header.
Outbound requests are restricted to HTTPS and public internet hosts.
`;

function createMcpServer() {
  const server = new McpServer({
    name: "azuki-http",
    version: "1.0.0"
  });

  server.registerTool(
    "http_request",
    {
      title: "Make an HTTPS request",
      description: "Send a controlled HTTPS request to a public API endpoint. Supports GET, POST, PUT, PATCH, DELETE, and HEAD. Returns the HTTP status, selected response headers, response body, and final URL. Only public internet hosts are allowed; localhost, private networks, link-local and reserved addresses are blocked.",
      inputSchema: {
        method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]).default("GET"),
        url: z.string().url().describe("Absolute HTTPS URL of the public API endpoint."),
        headers: z.record(z.string(), z.string()).optional().describe("Optional request headers. Use Authorization for the target API's credentials."),
        body: z.union([z.string(), z.record(z.string(), z.unknown()), z.array(z.unknown())]).optional().describe("Optional text or JSON request body. JSON values are serialized automatically."),
        timeout_ms: z.number().int().min(1000).max(20000).optional().describe("Request timeout from 1000 to 20000 milliseconds.")
      },
      outputSchema: z.object({
        status: z.number(),
        headers: z.record(z.string(), z.string()),
        body: z.string(),
        body_truncated: z.boolean(),
        final_url: z.string()
      })
    },
    async (args) => {
      try {
        const result = await requestHttps(args);
        const headerLines = Object.entries(result.headers)
          .map(([name, value]) => `${name}: ${value}`)
          .join("\n");
        const readableText = [
          `HTTP ${result.status}`,
          `Final URL: ${result.final_url}`,
          headerLines ? `Response headers:\n${headerLines}` : "",
          "Response body:",
          result.body || "(empty response body)"
        ].filter(Boolean).join("\n\n");
        return {
          content: [{ type: "text", text: readableText }],
          structuredContent: result
        };
      } catch (error) {
        return {
          isError: true,
          content: [{
            type: "text",
            text: `HTTPS request failed: ${error.message}`
          }]
        };
      }
    }
  );

  server.registerTool(
    "get_service_info",
    {
      title: "Get Azuki HTTP service information",
      description: "Get the service's capabilities, endpoint paths, limits, and security rules.",
      inputSchema: {}
    },
    async () => ({
      content: [{ type: "text", text: overview }]
    })
  );

  server.registerTool(
    "read_documentation",
    {
      title: "Read Azuki HTTP documentation",
      description: "Read the built-in overview, quickstart, or security documentation.",
      inputSchema: {
        document: z.enum(["overview", "quickstart", "security"])
      }
    },
    async ({ document }) => {
      const docs = {
        overview,
        quickstart: require("node:fs").readFileSync(__dirname + "/docs/QUICKSTART.md", "utf8"),
        security: require("node:fs").readFileSync(__dirname + "/docs/SECURITY.md", "utf8")
      };
      return { content: [{ type: "text", text: docs[document] }] };
    }
  );

  server.registerResource(
    "overview",
    "azuki-http://docs/overview",
    { title: "Azuki HTTP overview", description: "Overview and MCP endpoint details.", mimeType: "text/markdown" },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "text/markdown", text: overview }]
    })
  );

  return server;
}

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "azuki-http", version: "1.0.0" });
});

app.get("/", (_req, res) => {
  res.sendFile(__dirname + "/public/index.html");
});

app.get("/docs", (_req, res) => {
  res.sendFile(__dirname + "/public/docs.html");
});

app.get("/docs/quickstart.md", (_req, res) => {
  res.sendFile(__dirname + "/docs/QUICKSTART.md", {
    headers: { "Content-Type": "text/markdown; charset=utf-8" }
  });
});

app.get("/docs/security.md", (_req, res) => {
  res.sendFile(__dirname + "/docs/SECURITY.md", {
    headers: { "Content-Type": "text/markdown; charset=utf-8" }
  });
});

app.get("/openapi.json", (_req, res) => {
  res.json({
    openapi: "3.1.0",
    info: {
      title: "Azuki HTTP Client",
      version: "1.0.0",
      description: "MCP server for controlled outbound HTTPS requests."
    },
    paths: {
      "/health": { get: { summary: "Health check", responses: { "200": { description: "Service healthy" } } } },
      "/mcp": {
        post: {
          summary: "MCP Streamable HTTP endpoint",
          description: "Send MCP JSON-RPC requests. Requires Authorization: Bearer token.",
          security: [{ bearerAuth: [] }],
          responses: { "200": { description: "MCP response" }, "401": { description: "Unauthorized" } }
        }
      }
    },
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } }
    }
  });
});

app.post("/mcp", requireMcpKey, async (req, res) => {
  const mcpServer = createMcpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined
  });

  res.on("close", () => {
    Promise.resolve(transport.close()).catch(() => {});
    Promise.resolve(mcpServer.close()).catch(() => {});
  });

  try {
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("MCP request error:", error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal MCP server error." },
        id: null
      });
    }
  }
});

app.all("/mcp", (_req, res) => {
  res.set("Allow", "POST");
  res.status(405).json({ error: "Use POST for the stateless Streamable HTTP MCP endpoint." });
});

app.use((error, _req, res, _next) => {
  console.error("HTTP error:", error.message);
  res.status(400).json({ error: "Invalid request." });
});

const httpServer = app.listen(PORT, HOST, () => {
  console.log(`Azuki HTTP Client listening on http://${HOST}:${PORT}`);
});

function shutdown(signal) {
  console.log(`${signal} received; shutting down.`);
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
