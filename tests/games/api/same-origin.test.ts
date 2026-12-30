import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The guard needs neither a session nor a database.
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));

import { assertSameOrigin } from "@/lib/games/api/handlers";

const HOST = "wikids.example";
const PUBLIC_URL = `https://${HOST}`;

function status(headers: Record<string, string>): number | null {
  const req = new Request("http://localhost:3000/api/games/sessions", {
    method: "POST",
    headers: { host: HOST, ...headers },
  });
  return assertSameOrigin(req)?.status ?? null;
}

describe("assertSameOrigin", () => {
  beforeEach(() => vi.stubEnv("AUTH_URL", PUBLIC_URL));
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["missing", {}],
    ["http", { "x-forwarded-proto": "http" }],
    ["a list", { "x-forwarded-proto": "https,http" }],
    ["https", { "x-forwarded-proto": "https" }],
  ])("accepts the AUTH_URL origin when x-forwarded-proto is %s", (_name, headers) => {
    expect(status({ origin: PUBLIC_URL, ...headers })).toBeNull();
  });

  it("accepts AUTH_URL with a path", () => {
    vi.stubEnv("AUTH_URL", `${PUBLIC_URL}/api/auth`);
    expect(status({ origin: PUBLIC_URL })).toBeNull();
  });

  it.each([
    "https://evil.example",
    `https://${HOST}.evil.example`,
    `https://sub.${HOST}`,
    `${PUBLIC_URL}:8443`,
    "null",
  ])("refuses origin %s", (origin) => {
    expect(status({ origin })).toBe(403);
  });

  it("refuses an explicit cross-site request even with the AUTH_URL origin", () => {
    expect(status({ origin: PUBLIC_URL, "sec-fetch-site": "cross-site" })).toBe(403);
  });

  it.each(["", "not a url"])("falls back to the headers when AUTH_URL is %j", (value) => {
    vi.stubEnv("AUTH_URL", value);
    expect(status({ origin: PUBLIC_URL })).toBe(403);
    expect(status({ origin: PUBLIC_URL, "x-forwarded-proto": "https" })).toBeNull();
  });
});
