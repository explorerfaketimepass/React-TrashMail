import axios from "axios";
import { env } from "./env";
import { isApiOriginRequest, validateApiBaseUrl } from "./utils/urlSecurity";

// Requests to these paths are part of the auth handshake itself; a 401 here
// means "bad credentials", not "session expired", so it must NOT trigger the
// global logout side effect.
const AUTH_PATH_PREFIX = "/api/auth/";
const DEFAULT_TIMEOUT_MS = Number(env.REACT_APP_API_TIMEOUT_MS) || 15000;

// Fail closed at startup: a misconfigured API URL (plain http to a remote
// host, embedded credentials, garbage) must stop the app rather than send
// the auth token somewhere unintended. Empty = same-origin, which is valid.
const API_BASE_URL = validateApiBaseUrl(env.REACT_APP_API_URL);

if (!API_BASE_URL) {
  console.warn("[api] REACT_APP_API_URL is empty; requests will target the current origin.");
}

// Shared API client: injects the auth token on API-origin requests and
// funnels session-expiry 401s into a single logout handler.
const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: DEFAULT_TIMEOUT_MS,
});

let onUnauthorized = null;

// Registered by AuthProvider so a session-expiry 401 anywhere logs the user out.
export const setUnauthorizedHandler = (handler) => {
  onUnauthorized = handler;
};

// Single point of token access — swap this out when migrating off localStorage.
const getToken = () => localStorage.getItem("token");

const isAuthRequest = (config) => typeof config?.url === "string" && config.url.includes(AUTH_PATH_PREFIX);

api.interceptors.request.use((config) => {
  const token = getToken();
  // Only attach the token when the request actually targets the configured
  // API origin — an absolute URL to any other origin must never receive it.
  const targetsApi = isApiOriginRequest(config.url, config.baseURL, API_BASE_URL, window.location.origin);
  if (token && targetsApi && !config.headers.has("Authorization")) {
    config.headers["x-auth-token"] = token;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    // Only log out for a real session failure: a token exists and this is not
    // the login/signup call. 403 is deliberately excluded — the backend uses
    // it for authorization denials on valid sessions (e.g. non-admin).
    if (error.response?.status === 401 && getToken() && !isAuthRequest(error.config) && onUnauthorized) {
      onUnauthorized();
    }
    return Promise.reject(error);
  }
);

// True when a request was canceled via AbortController — not a real error.
export const isCanceled = (error) => axios.isCancel(error) || error?.code === "ERR_CANCELED" || error?.name === "CanceledError";

export const serviceUrl = (path) => new URL(path, new URL(api.defaults.baseURL || "/", window.location.href)).href;

export default api;
