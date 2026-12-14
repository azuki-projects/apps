# Security model

Azuki HTTP Client is an outbound HTTPS requester. It is intentionally not an unrestricted network tunnel.

## Authentication

The MCP endpoint requires a bearer token in the `Authorization` header. Configure `MCP_API_KEY` as a secret environment variable in Render. Never commit the real key to GitHub, documentation, chat logs, or a public issue.

Use a long random token (at least 32 characters). Rotate it if it is exposed.

## Outbound request restrictions

- HTTPS only; plain HTTP is rejected.
- URL-embedded usernames and passwords are rejected.
- Localhost, private, loopback, link-local, reserved, and internal hostnames/IP addresses are blocked.
- DNS results are checked and the selected public IP is pinned for the TLS request.
- Redirects are followed manually and each destination is revalidated.
- Authorization and cookie headers are removed when a redirect changes hostname.
- Redirect count is limited to three.
- Request bodies and response bodies are limited to 1 MiB.
- Request timeout is limited to 20 seconds.
- Hop-by-hop and transport-managed headers cannot be overridden.

## Important limitations

Only use APIs you own or are authorized to access. The service does not bypass authentication, rate limits, access controls, or API terms.

The requester validates DNS immediately before connecting and pins the selected IP for the connection. As with any general-purpose outbound API client, keep the service patched and monitor usage. Do not expose the MCP endpoint without its bearer token.

Response bodies are returned as text. Binary response decoding and file downloads are not implemented.

## Operational recommendations

- Keep `MCP_API_KEY` in Render's Environment settings, not in source control.
- Rotate the key periodically and immediately after suspected exposure.
- Review Render logs and usage for unexpected activity.
- Use a dedicated API credential with the minimum permissions needed for the target API.
- Avoid sending personal, financial, or other sensitive information unless the target service is trusted and the request is necessary.
