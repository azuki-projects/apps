# Azuki Roblox MCP

Remote MCP server for generating Roblox RBXLX place XML and RBXMX model XML, writing Luau scripts, and publishing through Roblox Open Cloud.

## Deploy to Render

Create a Web Service from this repository and set the Root Directory to azuki-roblox-mcp.

- Build command: npm install
- Start command: npm start
- Health check path: /health

Add these Render environment variables:

| Variable | Value |
|---|---|
| UID | Roblox Universe ID |
| PID | Roblox Place ID |
| KEY | Roblox Open Cloud API key |
| MCP_AUTH_TOKEN | Long random secret (recommended) |

Render assigns PORT automatically.

## Endpoints

- /mcp — MCP Streamable HTTP
- /docs — human documentation
- /docs/ai — AI-readable guide
- /llms.txt — AI discovery index
- /openapi.json — OpenAPI reference
- /health — health check

## Local development

Run npm install, copy .env.example to .env, fill in the values, then run npm start.

## Important limitations

Project workspaces currently live in memory and are lost on restart. The XML builder is intentionally minimal and is not a replacement for Roblox Studio serialization. Validate generated projects in Studio before publishing. Publishing changes the configured live place and requires explicit user approval through the MCP tool.

Never commit real API keys. Keep KEY in Render private environment variables.
