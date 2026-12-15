# Security model

Azuki HTTP Client is a public outbound HTTPS requester. It is intentionally not an unrestricted network tunnel.

## Authentication and public access

The MCP endpoint does not require authentication. Anyone who knows or discovers the endpoint can call its tools. A basic in-memory per-IP rate limit allows up to 60 MCP requests per minute per IP address. This limit resets when the service restarts and is not a substitute for authentication, billing controls, or a distributed abuse-prevention system.

Because the service is public, monitor Render usage and logs. Public access can consume your service resources and may be abused to send requests to third-party public APIs.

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

The requester validates DNS immediately before connecting and pins the selected IP for the connection. As with any general-purpose outbound API client, keep the service patched and monitor usage.

Response bodies are returned as text. Binary response decoding and file downloads are not implemented.

## Operational recommendations

- Monitor Render logs and usage for unexpected activity.
- Consider restoring authentication or adding stronger abuse controls if usage becomes excessive.
- Use a dedicated API credential with the minimum permissions needed for the target API.
- Avoid sending personal, financial, or other sensitive information unless the target service is trusted and the request is necessary.
