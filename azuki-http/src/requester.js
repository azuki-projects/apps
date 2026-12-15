"use strict";

const https = require("node:https");
const dns = require("node:dns").promises;
const net = require("node:net");
const ipaddr = require("ipaddr.js");

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_TIMEOUT_MS = 20000;

function isPublicAddress(address) {
  try {
    const parsed = ipaddr.parse(address);
    return parsed.range() === "unicast";
  } catch {
    return false;
  }
}

async function resolvePublicHost(hostname) {
  const normalized = hostname.replace(/^\[|\]$/g, "").toLowerCase();

  if (normalized === "localhost" || normalized.endsWith(".localhost") ||
      normalized.endsWith(".local") || normalized.endsWith(".internal")) {
    throw new Error("Local and internal hostnames are not allowed.");
  }

  if (net.isIP(normalized)) {
    if (!isPublicAddress(normalized)) {
      throw new Error("Private, loopback, link-local, or reserved IP addresses are not allowed.");
    }
    return [{ address: normalized, family: net.isIP(normalized) }];
  }

  const records = await dns.lookup(normalized, { all: true, verbatim: true });
  if (!records.length || records.some((record) => !isPublicAddress(record.address))) {
    throw new Error("The hostname resolves to a private or non-public address and was blocked.");
  }
  return records;
}

function validateUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("A valid absolute HTTPS URL is required.");
  }

  if (url.protocol !== "https:") {
    throw new Error("Only HTTPS URLs are supported.");
  }
  if (url.username || url.password) {
    throw new Error("Credentials in URLs are not allowed. Use an Authorization header instead.");
  }
  if (!url.hostname) {
    throw new Error("The URL must include a hostname.");
  }
  return url;
}

function sanitizeHeaders(input) {
  const output = {};
  const blocked = new Set([
    "host", "connection", "content-length", "transfer-encoding",
    "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailer", "upgrade"
  ]);

  if (input === undefined || input === null) return output;
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new Error("headers must be a JSON object containing string values.");
  }

  for (const [name, value] of Object.entries(input)) {
    if (typeof value !== "string") {
      throw new Error("Every header value must be a string.");
    }
    if (blocked.has(name.toLowerCase())) {
      throw new Error(`The '${name}' header is managed by the requester and cannot be set.`);
    }
    if (/[\r\n]/.test(name) || /[\r\n]/.test(value)) {
      throw new Error("Header names and values cannot contain line breaks.");
    }
    output[name] = value;
  }
  return output;
}

function sendPinnedRequest(url, method, headers, body, timeoutMs, address) {
  return new Promise((resolve, reject) => {
    const requestHeaders = { ...headers };
    const options = {
      protocol: "https:",
      hostname: url.hostname,
      port: url.port || 443,
      method,
      path: url.pathname + url.search,
      headers: requestHeaders,
      servername: net.isIP(url.hostname) ? undefined : url.hostname,
      lookup: (...args) => {
        const callback = args[args.length - 1];
        const lookupOptions = args.length >= 3 && args[1] && typeof args[1] === "object"
          ? args[1]
          : {};
        if (typeof callback !== "function") {
          throw new Error("The HTTPS client supplied an invalid DNS lookup callback.");
        }
        if (!address || typeof address.address !== "string" || !Number.isInteger(address.family)) {
          callback(new Error("A validated public IP address was not available."));
          return;
        }
        // Node.js expects an array when dns.lookup is called with { all: true }.
        if (lookupOptions.all) {
          callback(null, [{ address: address.address, family: address.family }]);
        } else {
          callback(null, address.address, address.family);
        }
      }
    };

    const req = https.request(options, (res) => {
      const chunks = [];
      let total = 0;
      let exceeded = false;

      res.on("data", (chunk) => {
        total += chunk.length;
        if (total > MAX_RESPONSE_BYTES) {
          exceeded = true;
          req.destroy(new Error("Response exceeded the 1 MiB safety limit."));
          return;
        }
        chunks.push(chunk);
      });

      res.on("end", () => {
        if (exceeded) return;
        resolve({
          status: res.statusCode || 0,
          headers: res.headers,
          body: Buffer.concat(chunks).toString("utf8")
        });
      });
    });

    req.setTimeout(timeoutMs, () => req.destroy(new Error("Request timed out.")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function performRequest(options, redirectCount = 0) {
  const { url, method, headers, body, timeoutMs } = options;
  const addresses = await resolvePublicHost(url.hostname);
  const result = await sendPinnedRequest(url, method, headers, body, timeoutMs, addresses[0]);

  const location = result.headers.location;
  if ([301, 302, 303, 307, 308].includes(result.status) && location) {
    if (redirectCount >= MAX_REDIRECTS) {
      throw new Error("The request exceeded the maximum of 3 redirects.");
    }

    const nextUrl = validateUrl(new URL(location, url).toString());
    const nextHeaders = { ...headers };

    if (nextUrl.hostname !== url.hostname) {
      for (const key of Object.keys(nextHeaders)) {
        if (["authorization", "cookie", "proxy-authorization"].includes(key.toLowerCase())) {
          delete nextHeaders[key];
        }
      }
    }

    const nextMethod = result.status === 303 ||
      ((result.status === 301 || result.status === 302) && method === "POST")
      ? "GET" : method;
    return performRequest({
      url: nextUrl,
      method: nextMethod,
      headers: nextHeaders,
      body: nextMethod === "GET" || nextMethod === "HEAD" ? null : body,
      timeoutMs
    }, redirectCount + 1);
  }

  const safeHeaders = {};
  for (const key of ["content-type", "content-length", "cache-control", "etag", "last-modified", "date"]) {
    if (result.headers[key] !== undefined) safeHeaders[key] = result.headers[key];
  }

  return {
    status: result.status,
    headers: safeHeaders,
    body: result.body,
    body_truncated: false,
    final_url: url.toString()
  };
}

async function requestHttps(input) {
  const method = String(input.method || "GET").toUpperCase();
  const allowedMethods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);
  if (!allowedMethods.has(method)) {
    throw new Error("Supported methods: GET, POST, PUT, PATCH, DELETE, HEAD.");
  }

  const url = validateUrl(input.url);
  const headers = sanitizeHeaders(input.headers);
  let body = null;

  if (input.body !== undefined && input.body !== null) {
    body = typeof input.body === "string" ? input.body : JSON.stringify(input.body);
    if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
      throw new Error("Request body exceeded the 1 MiB safety limit.");
    }
    if (!Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) {
      headers["Content-Type"] = "application/json";
    }
  }

  const timeoutMs = Math.min(
    MAX_TIMEOUT_MS,
    Math.max(1000, Number(input.timeout_ms) || DEFAULT_TIMEOUT_MS)
  );

  return performRequest({ url, method, headers, body, timeoutMs });
}

module.exports = { requestHttps };
