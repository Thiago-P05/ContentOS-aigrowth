import { afterEach, describe, expect, it, vi } from "vitest";
import { appOrigin, canonicalUrl, configuredAppOrigin, hasCanonicalHost, hasCanonicalOrigin } from "./app-origin";

afterEach(() => vi.unstubAllEnvs());
describe("public application origin", () => {
  it.each(["ftp://app.test", "https://user:pass@app.test", "https://app.test/path",
    "https://app.test/..", "https://app.test\\", "https://app.test?x=1", "https://app.test/#fragment"])("rejects invalid APP_URL %s", (value) => {
    vi.stubEnv("APP_URL", value);
    expect(configuredAppOrigin()).toBeNull();
  });
  it("uses configuration rather than internal URL, host, or forwarded values", () => {
    vi.stubEnv("APP_URL", "https://app.example.com");
    const request = new Request("http://0.0.0.0:3000/callback", { headers: {
      host: "app.example.com", origin: "https://app.example.com",
      "x-forwarded-host": "evil.test", "x-forwarded-proto": "http",
    } });
    expect(canonicalUrl(request, "/login?next=%2Fdashboard").href).toBe("https://app.example.com/login?next=%2Fdashboard");
    expect(canonicalUrl(request, "//evil.test").href).toBe("https://app.example.com/");
    expect(hasCanonicalHost(request)).toBe(true);
    expect(hasCanonicalOrigin(request)).toBe(true);
    expect(hasCanonicalOrigin(new Request(request.url, { headers: { host: "evil.test", origin: "https://app.example.com" } }))).toBe(false);
    expect(hasCanonicalOrigin(new Request(request.url, { headers: { host: "app.example.com", origin: "https://evil.test" } }))).toBe(false);
  });
  it("fails closed when production APP_URL is missing, and preserves local development fallback", () => {
    const request = new Request("http://localhost:3000/");
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(appOrigin(request)).toBeNull();
    vi.stubEnv("NODE_ENV", "development");
    expect(appOrigin(request)).toBe("http://localhost:3000");
  });
  it("requires an explicit canonical Host in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://app.example.com");
    expect(hasCanonicalHost(new Request("https://app.example.com/"))).toBe(false);
    expect(hasCanonicalHost(new Request("http://0.0.0.0:3000/", { headers: { host: "app.example.com" } }))).toBe(true);
  });
});
