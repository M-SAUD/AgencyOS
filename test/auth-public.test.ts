import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../worker/index";

async function get(path: string, origin?: string) {
  return worker.fetch(
    new Request(`https://zellink.test${path}`, {
      headers: origin ? { Origin: origin } : undefined,
    }),
    env,
    createExecutionContext(),
  );
}

describe("public authentication helpers", () => {
  it("exposes only the enabled flag and public site key", async () => {
    const response = await get("/api/auth/config");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      turnstileEnabled: false,
      turnstileSiteKey: "",
    });
  });

  it("returns only authentication state to the configured marketing origin", async () => {
    const response = await get("/api/auth/status", "https://zellinkstudio.com");
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://zellinkstudio.com");
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    await expect(response.json()).resolves.toEqual({ authenticated: false });
  });

  it("rejects another browser origin", async () => {
    const response = await get("/api/auth/status", "https://evil.example");
    expect(response.status).toBe(403);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});
