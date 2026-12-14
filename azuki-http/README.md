# Azuki HTTP Client

A Node.js Streamable HTTP MCP server for making controlled requests to public HTTPS APIs.

## Features

- MCP tools: `http_request`, `get_service_info`, and `read_documentation`
- Streamable HTTP transport at `POST /mcp`
- Bearer-token protection for the MCP endpoint
- HTTPS-only outbound requests
- Blocks localhost, private, loopback, link-local, reserved, and internal hosts
- DNS lookup validation and pinned public IP for each TLS request
- Redirect revalidation and cross-host credential stripping
- 1 MiB request/response limits, 20-second maximum timeout, and three-redirect limit
- Public human-readable docs and Markdown documentation endpoints

## Deploy

See [Quickstart](docs/QUICKSTART.md) for Render setup.

## Documentation URLs

- `/` — service landing page
- `/docs` — documentation page
- `/docs/quickstart.md` — quickstart in Markdown
- `/docs/security.md` — security model in Markdown
- `/openapi.json` — HTTP endpoint description
- `/health` — health check

## Security

Set `MCP_API_KEY` to a random secret of at least 32 characters. The server refuses to start without it. Never commit real credentials. See [Security](docs/SECURITY.md).

Only use APIs you own or are authorized to access.
