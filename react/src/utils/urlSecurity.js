// URL guardrails for values that steer authenticated requests or top-level
// navigation. Everything here fails closed: an unparseable or downgraded URL
// is rejected rather than "fixed up".

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export const isLocalHostname = (hostname) =>
  LOCAL_HOSTNAMES.has(String(hostname || "").toLowerCase()) ||
  String(hostname || "")
    .toLowerCase()
    .endsWith(".localhost");

// https everywhere; plain http only for local development hosts.
const isSecureProtocol = (url) => url.protocol === "https:" || (url.protocol === "http:" && isLocalHostname(url.hostname));

const hasCredentials = (url) => Boolean(url.username || url.password);

/**
 * Validate REACT_APP_API_URL at startup. Empty means same-origin (valid).
 * A relative path prefix ("/api-proxy") is same-origin and allowed.
 * Anything else must be an absolute https URL (http only on localhost),
 * without embedded credentials, query, or fragment.
 * Returns the normalized base (no trailing slash) or throws.
 */
export function validateApiBaseUrl(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  if (raw.startsWith("/") && !raw.startsWith("//")) {
    if (/[?#\s\\]/.test(raw)) throw new Error(`[api] REACT_APP_API_URL is not a valid path prefix: ${raw}`);
    return raw.replace(/\/+$/, "");
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`[api] REACT_APP_API_URL is not a valid URL: ${raw}`);
  }
  if (!isSecureProtocol(url)) {
    throw new Error("[api] REACT_APP_API_URL must use https (http is only allowed for localhost).");
  }
  if (hasCredentials(url)) throw new Error("[api] REACT_APP_API_URL must not contain credentials.");
  if (url.search || url.hash) throw new Error("[api] REACT_APP_API_URL must not contain a query string or fragment.");
  return url.href.replace(/\/+$/, "");
}

/** Origin that authenticated API requests are allowed to target. */
export function apiOrigin(apiBaseUrl, pageOrigin) {
  if (!apiBaseUrl || apiBaseUrl.startsWith("/")) return pageOrigin;
  return new URL(apiBaseUrl).origin;
}

/**
 * True only when the request resolves to the configured API origin.
 * Absolute URLs to any other origin (the token-leak vector) return false,
 * as do unparseable URLs.
 */
export function isApiOriginRequest(requestUrl, baseUrl, apiBaseUrl, pageOrigin) {
  try {
    const fallbackBase = baseUrl || apiBaseUrl || pageOrigin;
    const resolved = new URL(requestUrl || "", new URL(fallbackBase || "/", pageOrigin));
    return resolved.origin === apiOrigin(apiBaseUrl, pageOrigin);
  } catch {
    return false;
  }
}

/**
 * Validate an SSO redirect target before window.location.assign.
 * The IdP origin is configured server-side and not known to the frontend,
 * so the enforceable contract is: absolute URL, https (http only on
 * localhost), no embedded credentials. This blocks javascript:/data:/
 * protocol-relative and downgrade redirects from a compromised or
 * misconfigured API response. Returns the URL string or null.
 */
export function validateSsoRedirectUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!isSecureProtocol(url) || hasCredentials(url)) return null;
  return url.href;
}
