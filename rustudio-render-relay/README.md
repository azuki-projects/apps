# RuStudio Custom MCP Relay (Render)

Standalone Node.js relay for the RuStudio Android MCP Studio Bridge.

## Deploy

1. In Render, create a new Web Service from the GitHub repository `azuki-projects/apps`.
2. Set the **Root Directory** to `rustudio-render-relay`.
3. Runtime: Node.
4. Build command: `npm install`.
5. Start command: `npm start`.
6. Health check path: `/health`.
7. Deploy, then open `https://YOUR-SERVICE.onrender.com/health`.

## Connect RuStudio

In RuStudio → MCP Studio Bridge → Relay & Server, set Relay URL to the Render service base URL, for example:

`https://YOUR-SERVICE.onrender.com`

Keep Local Port and Bearer Token as configured in RuStudio. Reconnect or toggle MCP off/on so RuStudio registers its active tunnel.

RuStudio generates a permanent MCP endpoint in this format:

`https://YOUR-SERVICE.onrender.com/api/mcp/YOUR_CONNECT_CODE`

Do not put the /api/mcp path in the Relay URL field.

## Endpoints

- `GET /` — service information
- `GET /health` — Render health check
- `POST /api/register` — register a tunnel mapping
- `DELETE /api/register?key=...` — remove a mapping
- `POST /api/mcp/:key` — MCP request proxy
- `GET /api/mcp/:key` — MCP SSE/stream request proxy
- `DELETE /api/mcp/:key` — close MCP session proxy

## Notes

The relay uses in-memory storage and no external npm packages. A Render restart clears registrations; reconnect MCP in RuStudio if it reports offline. Render Free services may spin down after inactivity and take time to wake. For persistent registrations across restarts, add a database-backed storage layer.

Treat the permanent MCP URL as a secret. Never publish your connect code or RuStudio bearer token.

This is an independent adaptation of the RuStudio mobile relay contract, not an official RuStudio release.