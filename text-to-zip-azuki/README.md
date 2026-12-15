# Text to ZIP — Azuki

A standalone Node.js MCP server and web interface that packages generated files into downloadable ZIP archives.

## Features

- MCP Streamable HTTP endpoint at `/mcp`.
- MCP tools: `text_to_zip`, `list_active_archives`, and `delete_archive`.
- Browser interface at `/`.
- JSON API at `POST /api/archives`.
- Documentation at `/docs` and OpenAPI description at `/openapi.json`.
- No authentication or API key.
- Download links expire after 3 hours.
- Nested paths and empty directories are supported.
- UTF-8 text and base64 binary file content are supported.

## Deploy to Render

1. Push this folder to GitHub.
2. In Render, create a new **Web Service** connected to this repository.
3. Set the **Root Directory** to `text-to-zip-azuki`.
4. Build command: `npm install`
5. Start command: `npm start`
6. Set `PUBLIC_BASE_URL` to the public HTTPS URL of the service, without a trailing slash.
7. Optionally set `STORAGE_DIR` to a mounted persistent-disk path.

The included `render.yaml` is configured for a free web service. Render Free's filesystem is ephemeral: server restarts and redeploys can delete ZIPs before their three-hour expiry. A persistent disk avoids that limitation but may require a paid Render plan.

## Connect an MCP client

Use the public endpoint:

```
https://YOUR-SERVICE.onrender.com/mcp
```

Transport: Streamable HTTP. No API key or authentication header is needed.

### MCP tool: text_to_zip

Example arguments:

```json
{
  "name": "sample-project",
  "files": [
    { "path": "README.md", "content": "# Sample project" },
    { "path": "src/index.js", "content": "console.log('hello');" }
  ],
  "directories": ["assets"]
}
```

For binary data, set `encoding` to `base64` and pass the base64-encoded content.

The tool returns the archive ID, size, expiry timestamp, and full download URL.

### Other MCP tools

- `list_active_archives`: lists active archives held by this server process.
- `delete_archive`: deletes an archive using its 64-character archive ID.

## HTTP API

`POST /api/archives` accepts JSON with the same `name`, `files`, and `directories` fields. It returns HTTP 201 and archive metadata.

`GET /download/:id/:filename` downloads the ZIP.

## Limits and safety

- 150 files per archive.
- 5 MiB maximum per file.
- 20 MiB maximum total uncompressed content.
- 30 archive creations per IP per hour.
- Absolute paths, drive paths, traversal segments, duplicate paths, and invalid base64 are rejected.
- Archive IDs are cryptographically random, unguessable download tokens.
- No authentication is enabled by design. Anyone who obtains a download URL can download that archive, so do not package secrets or private credentials.

## Local development

```sh
npm install
npm start
```

Open `http://localhost:3000`.

Environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `PUBLIC_BASE_URL` | Request host | Public URL used in generated links |
| `STORAGE_DIR` | `./data/archives` | ZIP storage directory |

## Retention behavior

A background cleanup task runs every five minutes. It removes expired archives; the server also removes old ZIP files left on disk after a previous process run. The three-hour period is the maximum intended retention, not a guarantee that an archive survives a host restart.
