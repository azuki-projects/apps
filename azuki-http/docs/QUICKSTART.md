# Azuki HTTP Client — Quickstart

## What it is

Azuki HTTP Client is a Node.js Model Context Protocol (MCP) server. It gives an MCP-compatible assistant a tool named `http_request` for calling public HTTPS API endpoints.

## MCP connection

- Transport: Streamable HTTP (stateless mode)
- Endpoint: `https://YOUR-SERVICE.onrender.com/mcp`
- Authentication: None
- Required headers: None

The MCP endpoint accepts JSON-RPC messages over HTTP POST. It is public, so anyone who discovers the endpoint can call it. A basic per-IP limit of 60 MCP requests per minute applies.

## Tools

### http_request

Inputs:

- `method`: GET, POST, PUT, PATCH, DELETE, or HEAD. Defaults to GET.
- `url`: absolute HTTPS URL.
- `headers`: optional object of string header values.
- `body`: optional text or JSON object/array.
- `timeout_ms`: optional integer from 1000 to 20000.

The response includes the HTTP status, selected response headers, response body, and final URL.

### get_service_info

Returns service capabilities, paths, request limits, and security rules.

### read_documentation

Reads one of `overview`, `quickstart`, or `security`.

## Deploy to Render

1. Push this repository to GitHub.
2. In Render, create **New → Web Service** and connect `azuki-projects/apps`.
3. Set **Root Directory** to `azuki-http`.
4. Set **Build Command** to `npm install`.
5. Set **Start Command** to `npm start`.
6. Set **Health Check Path** to `/health`.
7. No MCP_API_KEY environment variable is needed.
8. Deploy the service.

Render supplies `PORT`. The app binds to `0.0.0.0` and uses that value.

## Local development

Requires Node.js 20 or newer.

```bash
cd azuki-http
npm install
npm start
```

The server listens on `http://0.0.0.0:10000` by default.

## Public documentation

- `/docs` — human-readable documentation page
- `/docs/quickstart.md` — this document
- `/docs/security.md` — security model and limitations
- `/openapi.json` — HTTP endpoint description
- `/health` — health check

The MCP endpoint is public and does not require an API key.
