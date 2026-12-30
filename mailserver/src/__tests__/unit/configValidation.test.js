const { execFileSync } = require("node:child_process");
const path = require("node:path");
const {
  parseTrustProxy,
  validateJwtSecret,
  parseJwtExpiry,
  placeholderDomainWarning,
} = require("../../config/validate");

describe("parseTrustProxy", () => {
  test.each([
    [undefined, 0],
    [null, 0],
    ["", 0],
    ["false", 0],
    ["0", 0],
    ["1", 1],
    ["2", 2],
    ["5", 5],
    [" 1 ", 1],
  ])("accepts %p as %p", (input, expected) => {
    expect(parseTrustProxy(input)).toBe(expected);
  });

  test.each(["6", "-1", "1.5", "true", "2abc", "1,2", "loopback"])("rejects %p", (input) => {
    expect(() => parseTrustProxy(input)).toThrow(/TRUST_PROXY must be an integer between 0 and 5/);
  });
});

describe("validateJwtSecret", () => {
  test("refuses secrets shorter than 32 chars in production", () => {
    expect(() => validateJwtSecret("x".repeat(31), "production")).toThrow(/at least 32/);
    expect(() => validateJwtSecret("short", "production")).toThrow(/openssl rand -hex 32/);
  });

  test("accepts 32+ char secrets in production", () => {
    const secret = "x".repeat(32);
    expect(validateJwtSecret(secret, "production")).toBe(secret);
    expect(validateJwtSecret("x".repeat(64), "production")).toHaveLength(64);
  });

  test("does not enforce length outside production", () => {
    expect(validateJwtSecret("short", "development")).toBe("short");
    expect(validateJwtSecret("short", "test")).toBe("short");
    expect(validateJwtSecret("short", undefined)).toBe("short");
  });
});

describe("parseJwtExpiry", () => {
  test.each([
    [undefined, "5d"],
    ["", "5d"],
    ["300s", "300s"],
    ["15m", "15m"],
    ["12h", "12h"],
    ["5d", "5d"],
    ["2w", "2w"],
    ["3600", "3600s"],
    ["30d", "30d"],
  ])("accepts %p as %p without capping", (input, expected) => {
    expect(parseJwtExpiry(input)).toEqual({ expiry: expected, capped: false });
  });

  test.each(["31d", "52w", "1y", "99999999"])("caps %p at 30d", (input) => {
    expect(parseJwtExpiry(input)).toEqual({ expiry: "30d", capped: true });
  });

  test.each(["abc", "5x", "-5d", "0d", "1.5d", "5 days"])("rejects %p", (input) => {
    expect(() => parseJwtExpiry(input)).toThrow(/JWT_EXPIRY/);
  });
});

describe("placeholderDomainWarning", () => {
  test("warns on example.com in production only", () => {
    expect(placeholderDomainWarning(["example.com"], "production")).toMatch(/ALLOWED_DOMAINS includes example\.com/);
    expect(placeholderDomainWarning(["example.com", "mail.test"], "production")).toMatch(/WARNING/);
    expect(placeholderDomainWarning(["mail.test"], "production")).toBeNull();
    expect(placeholderDomainWarning(["example.com"], "development")).toBeNull();
    expect(placeholderDomainWarning(undefined, "production")).toBeNull();
  });
});

// Boot behavior: config refuses to load with unsafe production settings.
describe("config boot guards", () => {
  const configPath = path.resolve(__dirname, "../../config");
  const loadConfig = (env) =>
    execFileSync(process.execPath, ["-e", `const c = require(${JSON.stringify(configPath)}); console.log(c.trustProxy, c.jwtExpiry);`], {
      env: { PATH: process.env.PATH, ...env },
      encoding: "utf8",
    });

  test("refuses to boot in production with a short JWT_SECRET", () => {
    expect(() =>
      loadConfig({ NODE_ENV: "production", JWT_SECRET: "too-short" })
    ).toThrow(/at least 32/);
  });

  test("refuses to boot with an out-of-range TRUST_PROXY", () => {
    expect(() =>
      loadConfig({ NODE_ENV: "production", JWT_SECRET: "x".repeat(64), TRUST_PROXY: "99" })
    ).toThrow(/TRUST_PROXY must be an integer/);
  });

  test("boots with safe defaults (TRUST_PROXY 0, JWT_EXPIRY 5d)", () => {
    const out = loadConfig({ NODE_ENV: "production", JWT_SECRET: "x".repeat(64), ALLOWED_DOMAINS: "mail.test" });
    expect(out.trim()).toBe("0 5d");
  });
});
