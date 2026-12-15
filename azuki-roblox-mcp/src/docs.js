"use strict";
const ai = [
"# Azuki Roblox MCP — AI Documentation",
"",
"Remote MCP server for Roblox place/model XML generation and Roblox Open Cloud publishing.",
"",
"## Connection",
"- MCP endpoint: https://YOUR-SERVICE.onrender.com/mcp",
"- Transport: MCP Streamable HTTP, stateless mode",
"- Human docs: /docs",
"- AI docs: /docs/ai",
"- Discovery index: /llms.txt",
"- OpenAPI: /openapi.json",
"- Health: /health",
"",
"## Environment variables",
"- UID: Roblox Universe ID",
"- PID: Roblox Place ID",
"- KEY: Roblox Open Cloud API key",
"- PORT: assigned by Render",
"- MCP_AUTH_TOKEN: optional bearer token protecting the MCP endpoint",
"Never expose KEY in tool arguments, logs, or responses.",
"",
"## MCP tools",
"- get_server_info: safe capabilities and credential configuration status.",
"- get_documentation(section): retrieve AI docs by section.",
"- get_game_info: fetch configured Roblox place metadata.",
"- create_project(name, description): create an in-memory project; returns id.",
"- write_script(projectId, path, source, scriptType): add or replace Luau source.",
"- create_model(name, scripts): generate RBXMX model XML.",
"- build_rbxlx(projectId): generate RBXLX place XML.",
"- build_rbxmx(name, scripts): generate RBXMX model XML.",
"- validate_project(xml, format): basic structural XML checks.",
"- publish_place(fileContent, encoding, fileName, confirmed): publish to configured place. Requires explicit approval and confirmed=true.",
"- check_publish(operationId): publishing verification guidance.",
"",
"## Workflow",
"1. Call create_project and retain its id.",
"2. Add scripts using write_script.",
"3. Build with build_rbxlx or build_rbxmx.",
"4. Validate the returned XML with validate_project.",
"5. Ask the user for explicit approval before publishing.",
"6. Call publish_place with confirmed=true only after approval.",
"7. Verify the resulting version in Roblox Creator Dashboard.",
"",
"## Limitations",
"Project workspaces are in memory and disappear on restart. XML generation is minimal and is not Roblox Studio's serializer. It does not yet support full instance/property fidelity, terrain, meshes, packages, or Studio validation. Test important files in Roblox Studio before publishing.",
"",
"## Security",
"Keep KEY in Render environment variables. Protect public MCP access with MCP_AUTH_TOKEN. Restrict Roblox API key permissions to the intended experience and minimum required scopes. Publishing modifies the configured live place."
].join("\n");

const llms = [
"# Azuki Roblox MCP",
"> Remote MCP server for Roblox XML generation and Open Cloud publishing.",
"",
"- [Human documentation](/docs): setup, tools, deployment, security",
"- [AI documentation](/docs/ai): tool reference and workflows",
"- [OpenAPI](/openapi.json): HTTP endpoint reference",
"- [Health](/health): service health",
"",
"MCP endpoint: /mcp (Streamable HTTP)",
"Environment variables: UID, PID, KEY, PORT, optional MCP_AUTH_TOKEN."
].join("\n");

const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Azuki Roblox MCP developer and AI documentation"><title>Azuki Roblox MCP — Docs</title><style>' +
':root{color-scheme:dark;--bg:#090d16;--panel:#111b2b;--line:#29364b;--text:#edf3fc;--muted:#a3b1c5;--accent:#8ab4ff;--green:#65d6a3}*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 80% -10%,#1b3554,transparent 42%),var(--bg);color:var(--text);font:15px/1.7 system-ui,sans-serif}header,main{max-width:1050px;margin:auto;padding:28px 22px}header{padding-top:45px;padding-bottom:35px}nav{display:flex;gap:18px;flex-wrap:wrap;margin-bottom:40px}a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}.tag{border:1px solid #286b58;color:var(--green);border-radius:99px;padding:4px 11px;font-size:12px}h1{font-size:clamp(36px,7vw,60px);line-height:1.08;margin:22px 0}h2{font-size:23px;margin-top:0}p{color:var(--muted)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px}.card,section{background:linear-gradient(145deg,#142035,#101827);border:1px solid var(--line);border-radius:16px;padding:22px;margin-bottom:15px}.card h3{margin:0}.endpoint{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid var(--line);padding:10px 0}code,pre{background:#080d16;border:1px solid var(--line);border-radius:8px;padding:3px 6px}pre{padding:15px;overflow:auto;color:#d7e5fa}.muted{color:var(--muted)}footer{text-align:center;padding:28px;border-top:1px solid var(--line);color:var(--muted)}</style></head><body>' +
'<header><nav><strong>AZUKI / ROBLOX MCP</strong><a href="#start">Getting started</a><a href="#tools">Tools</a><a href="#endpoints">Endpoints</a><a href="/docs/ai">AI guide ↗</a><a href="/openapi.json">OpenAPI ↗</a></nav><span class="tag">REMOTE MCP · NODE.JS</span><h1>Build Roblox projects<br>with AI.</h1><p>Generate RBXLX places and RBXMX models, write Luau scripts, validate XML, and publish through Roblox Open Cloud.</p></header>' +
'<main><div class="grid"><article class="card"><h3>Developer guide</h3><p>Setup, deployment, environment variables, and troubleshooting.</p><a href="#start">Read setup →</a></article><article class="card"><h3>AI agent guide</h3><p>Machine-readable tool reference, parameters, and workflows.</p><a href="/docs/ai">Open AI guide →</a></article><article class="card"><h3>Open Cloud</h3><p>Credentials remain server-side and publishing targets one configured place.</p><a href="#publishing">Publishing guide →</a></article></div>' +
'<section id="start"><h2>Getting started</h2><ol><li>Deploy this repository folder as a Render Web Service. Set Root Directory to azuki-roblox-mcp.</li><li>Set UID to your Roblox Universe ID.</li><li>Set PID to your Roblox Place ID.</li><li>Set KEY to your Roblox Open Cloud API key.</li><li>Set a long random MCP_AUTH_TOKEN to protect the public endpoint.</li><li>Connect an MCP client to https://YOUR-SERVICE.onrender.com/mcp.</li></ol><pre>npm install\nnpm start</pre><p>Render build command: npm install. Start command: npm start. Health check: /health.</p></section>' +
'<section id="tools"><h2>MCP tools</h2><div class="endpoint"><code>create_project</code><span class="muted">Initialize project workspace</span></div><div class="endpoint"><code>write_script</code><span class="muted">Add or replace Luau scripts</span></div><div class="endpoint"><code>build_rbxlx</code><span class="muted">Generate place XML</span></div><div class="endpoint"><code>build_rbxmx</code><span class="muted">Generate model XML</span></div><div class="endpoint"><code>validate_project</code><span class="muted">Basic XML checks</span></div><div class="endpoint"><code>get_game_info</code><span class="muted">Read configured place metadata</span></div><div class="endpoint"><code>publish_place</code><span class="muted">Publish after explicit approval</span></div><div class="endpoint"><code>check_publish</code><span class="muted">Publishing verification guidance</span></div><p>Discovery tools: get_server_info and get_documentation.</p></section>' +
'<section id="publishing"><h2>Publishing safely</h2><p>Publishing changes the configured Roblox place. The AI must obtain explicit approval before calling publish_place with confirmed=true. Keep KEY private and scope it to the intended experience.</p><p><strong>Important:</strong> the XML builder is minimal and is not a replacement for Roblox Studio serialization. Open and verify generated files in Studio before production publishing.</p></section>' +
'<section id="endpoints"><h2>HTTP endpoints</h2><div class="endpoint"><code>POST /mcp</code><span class="muted">MCP Streamable HTTP</span></div><div class="endpoint"><code>GET /docs</code><span class="muted">Human documentation</span></div><div class="endpoint"><code>GET /docs/ai</code><span class="muted">AI-readable Markdown</span></div><div class="endpoint"><code>GET /llms.txt</code><span class="muted">AI discovery index</span></div><div class="endpoint"><code>GET /openapi.json</code><span class="muted">OpenAPI specification</span></div><div class="endpoint"><code>GET /health</code><span class="muted">Health status</span></div></section>' +
'<section><h2>Environment variables</h2><pre>UID=YOUR_UNIVERSE_ID\nPID=YOUR_PLACE_ID\nKEY=YOUR_OPEN_CLOUD_API_KEY\nPORT=3000\nMCP_AUTH_TOKEN=YOUR_LONG_RANDOM_SECRET</pre><p>Never commit credentials or place them in documentation or MCP arguments.</p></section></main><footer>Azuki Roblox MCP · <a href="/docs/ai">AI Guide</a> · <a href="/openapi.json">OpenAPI</a></footer></body></html>';

const openapi = {
  openapi: "3.1.0",
  info: { title: "Azuki Roblox MCP", version: "1.0.0", description: "Remote MCP server for Roblox XML project generation and Open Cloud publishing." },
  paths: {
    "/health": { get: { summary: "Health check", responses: { "200": { description: "Service is healthy" } } } },
    "/docs/ai": { get: { summary: "AI documentation", responses: { "200": { description: "Markdown documentation" } } } },
    "/llms.txt": { get: { summary: "AI discovery index", responses: { "200": { description: "Text index" } } } },
    "/mcp": { post: { summary: "MCP Streamable HTTP endpoint", description: "Connect using an MCP-compatible client. Optional bearer token when MCP_AUTH_TOKEN is set.", responses: { "200": { description: "MCP response" }, "401": { description: "Unauthorized" } } } }
  }
};
const sections = {
  overview: ai,
  connection: "Connect to https://YOUR-SERVICE.onrender.com/mcp using MCP Streamable HTTP. Optional header: Authorization: Bearer YOUR_MCP_AUTH_TOKEN.",
  tools: "Tools: get_server_info, get_documentation, get_game_info, create_project, write_script, create_model, build_rbxlx, build_rbxmx, validate_project, publish_place, check_publish. See /docs/ai for details.",
  building: "Call create_project, add Luau scripts using write_script, then call build_rbxlx. Use build_rbxmx for model XML. validate_project performs basic checks only.",
  publishing: "Set UID, PID, and KEY in Render. Obtain explicit user approval before calling publish_place with confirmed=true. Verify the new version in Creator Dashboard.",
  security: "Keep KEY server-side in Render secrets. Use MCP_AUTH_TOKEN to protect a public MCP endpoint. Restrict Roblox API key permissions to the intended experience. Never return credentials."
};
function section(name) { return sections[name] || ai; }
module.exports = { ai, llms, html, openapi, section };
