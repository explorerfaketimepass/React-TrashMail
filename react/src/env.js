const defaultEnv = {
  REACT_APP_API_URL: "",
  REACT_APP_DOMAINS: '["react-mail.com"]',
};

// Allowlist: only these keys may enter the app from build-time or runtime
// env. Spreading import.meta.env / window.env wholesale would leak any
// stray variable (e.g. a VITE_* canary or secret) into the bundle.
const KNOWN_KEYS = ["REACT_APP_API_URL", "REACT_APP_DOMAINS", "REACT_APP_API_TIMEOUT_MS"];

const pickKnown = (source) => {
  const picked = {};
  if (!source || typeof source !== "object") return picked;
  for (const key of KNOWN_KEYS) {
    if (typeof source[key] === "string") picked[key] = source[key];
  }
  return picked;
};

// Build-time env comes from Vite (envPrefix allows REACT_APP_* only).
// Keys are read individually — referencing import.meta.env as an object
// would inline every REACT_APP_* variable into the bundle, known or not.
// Runtime env comes from /env.js (window.env), regenerated in Docker
// at container start. Runtime wins. window.env may be
// absent if that script failed to load; guard so import never throws.
const buildEnv = pickKnown({
  REACT_APP_API_URL: import.meta.env.REACT_APP_API_URL,
  REACT_APP_DOMAINS: import.meta.env.REACT_APP_DOMAINS,
  REACT_APP_API_TIMEOUT_MS: import.meta.env.REACT_APP_API_TIMEOUT_MS,
});

export const env = { ...defaultEnv, ...buildEnv, ...pickKnown(window.env) };
