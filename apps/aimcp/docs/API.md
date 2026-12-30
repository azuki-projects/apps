# API

## MCP endpoint

`POST /mcp` — Streamable HTTP MCP transport. GET and DELETE are handled for transport lifecycle.

## Device WebSocket

`wss://YOUR-RENDER-HOST/device`

First message from the Termux client:

```json
{"type":"register","code":"12345678","device_name":"Termux","root":"/data/data/com.termux/files/home"}
```

Server acknowledgement:

```json
{"type":"registered","ok":true}
```

Server-to-device operation request:

```json
{"type":"request","id":"request-id","operation":"list","args":{"path":"."}}
```

Device response:

```json
{"type":"result","id":"request-id","ok":true,"result":{"entries":[]}}
```

## Health and docs

- `GET /health`
- `GET /docs`
