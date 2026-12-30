# Connect ChatGPT

After the Render service is deployed, copy its HTTPS URL, for example `https://aimcp-termux-bridge.onrender.com`.

Add a remote MCP connector in a ChatGPT environment that supports custom MCP servers, and use:

```
https://YOUR-RENDER-HOST/mcp
```

Authentication selection: **No authentication**. Do not add a bearer token or API key.

The MCP server exposes `pair_device`. The AI should ask the user for the current 8-digit code printed by the Termux `aimcp` command. Pairing is required before file tools can reach the phone.

The Render service is public, so the pairing code must be treated as a secret. Anyone who gets the code before it is claimed could pair first. The server does not provide a static ChatGPT credential because the user explicitly requested a no-auth MCP endpoint.

Render free web services may sleep after inactivity. A sleeping service can interrupt the phone's WebSocket session; restart/reconnect the Termux `aimcp` process if needed.
