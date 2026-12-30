# Security model

The public MCP endpoint has no static API key, as requested. The temporary pairing code is the capability that authorizes access to one running phone session.

The code is generated on-device with Node.js crypto, displayed only in the Termux terminal, and registered over the device's outbound WebSocket. A code can be paired once. A paired session expires after one hour and is removed when the device disconnects.

The Termux client resolves every path under the configured root and rejects paths that escape it, including symlink escapes. No arbitrary shell command tool is provided. File writes and deletes are visible in the Termux console.

Do not share the pairing code publicly. Anyone who obtains it before pairing could claim the session.
