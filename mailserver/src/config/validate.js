// Pure validation helpers for security-sensitive environment configuration.
// Kept side-effect free (no process.exit, no logging) so they can be unit
// tested directly; src/config/index.js turns thrown errors into a fatal
// boot refusal.

const MIN_JWT_SECRET_LENGTH = 32;
const MAX_JWT_EXPIRY_SECONDS = 30 * 24 * 60 * 60; // 30 days
const DEFAULT_JWT_EXPIRY = "5d";

// TRUST_PROXY is the number of reverse-proxy hops in front of the app whose
// X-Forwarded-For entries Express may trust. Anything beyond the real hop
// count lets direct clients spoof their IP and defeat rate limits, so the
// value is strict: an integer 0-5 (or "false"/unset for 0). Values like
// "1.5", "-1", "true" or "2abc" are rejected instead of being coerced.
function parseTrustProxy(value) {
  if (value === undefined || value === null) return 0;
  const raw = String(value).trim();
  if (raw === "" || raw === "false") return 0;
  if (!/^[0-5]$/.test(raw)) {
    throw new Error(
      `TRUST_PROXY must be an integer between 0 and 5 (got "${value}"). ` +
        "Set it to the exact number of trusted reverse proxies in front of the app, or 0 for a direct connection."
    );
  }
  return Number(raw);
}

// Refuse weak session-signing secrets in production. A short secret can be
// brute-forced offline from any issued token.
function validateJwtSecret(secret, nodeEnv) {
  if (nodeEnv === "production" && typeof secret === "string" && secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET is ${secret.length} characters; at least ${MIN_JWT_SECRET_LENGTH} are required in production. ` +
        "Generate one with: openssl rand -hex 32"
    );
  }
  return secret;
}

const EXPIRY_UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400, w: 604800, y: 31557600 };

// JWT_EXPIRY accepts the duration formats jsonwebtoken understands
// ("300s", "15m", "12h", "5d", "2w", "1y", or a bare number of seconds).
// Lifetimes above the cap are clamped so a typo cannot mint near-permanent
// sessions; unparseable values are rejected rather than silently defaulted.
function parseJwtExpiry(value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return { expiry: DEFAULT_JWT_EXPIRY, capped: false };
  }
  const raw = String(value).trim();
  const match = /^(\d+)\s*(s|m|h|d|w|y)?$/.exec(raw);
  if (!match) {
    throw new Error(
      `JWT_EXPIRY "${value}" is not a valid duration. Use e.g. "12h", "5d", "2w", or a number of seconds.`
    );
  }
  const amount = Number(match[1]);
  const unit = match[2] || "s";
  const seconds = amount * EXPIRY_UNIT_SECONDS[unit];
  if (seconds <= 0) {
    throw new Error(`JWT_EXPIRY "${value}" must be a positive duration.`);
  }
  if (seconds > MAX_JWT_EXPIRY_SECONDS) {
    return { expiry: "30d", capped: true };
  }
  return { expiry: `${amount}${unit}`, capped: false };
}

// example.com is the placeholder default for local testing. In production it
// almost certainly means ALLOWED_DOMAINS was never set to a real domain, so
// surface it loudly (but do not refuse to boot: local Compose runs use it).
function placeholderDomainWarning(domains, nodeEnv) {
  if (nodeEnv === "production" && Array.isArray(domains) && domains.includes("example.com")) {
    return (
      "WARNING: ALLOWED_DOMAINS includes example.com while NODE_ENV=production. " +
      "Set ALLOWED_DOMAINS to your real recipient domain(s); example.com is only a local-testing placeholder."
    );
  }
  return null;
}

module.exports = {
  MIN_JWT_SECRET_LENGTH,
  MAX_JWT_EXPIRY_SECONDS,
  DEFAULT_JWT_EXPIRY,
  parseTrustProxy,
  validateJwtSecret,
  parseJwtExpiry,
  placeholderDomainWarning,
};
