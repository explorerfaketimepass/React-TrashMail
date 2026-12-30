import { describe, expect, it } from "vitest";
import { isApiOriginRequest, validateApiBaseUrl, validateSsoRedirectUrl } from "./urlSecurity";

describe("validateApiBaseUrl", () => {
  it("allows empty (same-origin) and relative path prefixes", () => {
    expect(validateApiBaseUrl("")).toBe("");
    expect(validateApiBaseUrl(undefined)).toBe("");
    expect(validateApiBaseUrl("/api-proxy/")).toBe("/api-proxy");
  });

  it("allows https and localhost http, normalizing the trailing slash", () => {
    expect(validateApiBaseUrl("https://api.example.com/")).toBe("https://api.example.com");
    expect(validateApiBaseUrl("http://localhost:4000")).toBe("http://localhost:4000");
    expect(validateApiBaseUrl("http://127.0.0.1:4000/")).toBe("http://127.0.0.1:4000");
  });

  it("fails closed on http, credentials, query/fragment, and garbage", () => {
    expect(() => validateApiBaseUrl("http://api.example.com")).toThrow(/https/);
    expect(() => validateApiBaseUrl("https://user:pass@api.example.com")).toThrow(/credentials/);
    expect(() => validateApiBaseUrl("https://api.example.com/?x=1")).toThrow(/query/);
    expect(() => validateApiBaseUrl("//evil.example.com")).toThrow();
    expect(() => validateApiBaseUrl("not a url")).toThrow(/not a valid URL/);
    expect(() => validateApiBaseUrl("javascript:alert(1)")).toThrow(/https/);
  });
});

describe("isApiOriginRequest", () => {
  const page = "https://mail.example.com";

  it("allows relative and same-origin requests when API is same-origin", () => {
    expect(isApiOriginRequest("/api/emails", "", "", page)).toBe(true);
    expect(isApiOriginRequest("https://mail.example.com/api/emails", "", "", page)).toBe(true);
  });

  it("blocks absolute URLs to other origins (token leak vector)", () => {
    expect(isApiOriginRequest("https://evil.example.com/steal", "", "", page)).toBe(false);
    expect(isApiOriginRequest("//evil.example.com/steal", "", "", page)).toBe(false);
    expect(isApiOriginRequest("https://mail.example.com.evil.com/", "", "", page)).toBe(false);
  });

  it("targets the configured API origin when split-deployed", () => {
    const api = "https://api.example.com";
    expect(isApiOriginRequest("/api/emails", api, api, page)).toBe(true);
    expect(isApiOriginRequest("https://api.example.com/api/emails", api, api, page)).toBe(true);
    expect(isApiOriginRequest("https://mail.example.com/api/emails", api, api, page)).toBe(false);
    expect(isApiOriginRequest("https://evil.example.com/", api, api, page)).toBe(false);
  });
});

describe("validateSsoRedirectUrl", () => {
  it("allows https IdP URLs and localhost http", () => {
    expect(validateSsoRedirectUrl("https://idp.example.com/authorize?state=x")).toBe("https://idp.example.com/authorize?state=x");
    expect(validateSsoRedirectUrl("http://localhost:8080/authorize")).toBe("http://localhost:8080/authorize");
  });

  it("rejects downgrade, script, relative, credentialed, and missing URLs", () => {
    expect(validateSsoRedirectUrl("http://idp.example.com/authorize")).toBeNull();
    expect(validateSsoRedirectUrl("javascript:alert(1)")).toBeNull();
    expect(validateSsoRedirectUrl("data:text/html,hi")).toBeNull();
    expect(validateSsoRedirectUrl("//evil.example.com/authorize")).toBeNull();
    expect(validateSsoRedirectUrl("/authorize")).toBeNull();
    expect(validateSsoRedirectUrl("https://user:pass@idp.example.com/")).toBeNull();
    expect(validateSsoRedirectUrl("")).toBeNull();
    expect(validateSsoRedirectUrl(undefined)).toBeNull();
  });
});
