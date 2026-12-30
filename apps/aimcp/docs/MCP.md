# MCP client instructions

Connect to `https://YOUR-RENDER-HOST/mcp` using Streamable HTTP.

The server is intentionally public at the transport layer: do not configure a static bearer token. Pairing is performed through the MCP tool.

AI workflow:
1. Ask the user for the 8-digit code currently shown by their running Termux `aimcp` session.
2. Call `pair_device({code})`.
3. Store the returned `session_id` for this conversation.
4. Pass `session_id` to every filesystem tool.
5. Do not ask for the code again unless the session disconnects or expires.
6. Ask before destructive or overwriting changes unless the user clearly authorized them.
7. Call `disconnect_device` when access is no longer needed.
