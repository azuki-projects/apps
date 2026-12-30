# AI MCP · Termux Remote Filesystem

A Render-hosted MCP bridge that lets ChatGPT access a user's currently selected Termux directory through a temporary pairing code.

## Architecture

- Render hosts the public Streamable HTTP MCP endpoint at `/mcp`.
- Termux runs the `aimcp` client and opens an outbound WebSocket to Render.
- Termux prints a random 8-digit code and registers it over that WebSocket.
- ChatGPT calls `pair_device` with the code supplied by the user.
- The returned `session_id` is used by the file tools.
- The Termux console logs each requested operation and its result.

## Deploy to Render

1. Create a new Web Service from this repository.
2. Set Root Directory to `apps/aimcp`.
3. Runtime: Node.
4. Build command: `npm install`.
5. Start command: `npm start`.
6. Deploy and copy the HTTPS service URL.

The repository includes `render.yaml`. Render supplies `PORT`.

## Install the Termux client

The full client and installer are in `termux/`. Set the deployed URL when running the installer. Then run `aimcp`.

## ChatGPT MCP connection

Configure an MCP connector with the deployed service URL plus `/mcp`. The MCP HTTP endpoint does not require a static API key. The phone's temporary pairing code is required by the `pair_device` tool before any filesystem operation.

The AI should ask the user for the currently displayed 8-digit code, call `pair_device`, retain the returned `session_id` for subsequent tools, and call `disconnect_device` when finished.

## Tools

- `pair_device`
- `list_files`
- `read_file`
- `write_file`
- `create_folder`
- `delete_file`
- `move_file`
- `search_files`
- `file_info`
- `disconnect_device`

## Security and limitations

- No static ChatGPT-to-server credential is required.
- Pairing codes are temporary and one-time per running Termux process.
- Sessions expire after one hour and are revoked when the phone disconnects.
- Paths are constrained to the root directory selected in Termux.
- Symlink escapes are rejected by the client.
- Arbitrary shell execution is deliberately not exposed.
- Server session state is in memory; a Render restart disconnects all sessions.
- Use HTTPS/WSS in production.
