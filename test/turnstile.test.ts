import { describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "../worker/turnstile";

const settings = {
  APP_MODE: "production",
  TURNSTILE_ENABLED: "true",
  TURNSTILE_SECRET: "unit-test-secret",
  TURNSTILE_HOSTNAMES: "app.zellinkstudio.com",
};
const request = new Request("https://app.zellinkstudio.com/api/auth/login", {
  headers: { "CF-Connecting-IP": "203.0.113.8" },
});
const siteverify = (result: unknown) =>
  vi.fn<typeof fetch>().mockResolvedValue(
    new Response(JSON.stringify(result), { status: 200 }),
  );

describe("Turnstile verification", () => {
  it("skips verification only when the feature is explicitly disabled", async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(
      verifyTurnstile({ ...settings, TURNSTILE_ENABLED: "false" }, request, undefined, "login", fetcher),
    ).resolves.toBe("disabled");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("fails closed if enabled without a secret or hostname allowlist", async () => {
    await expect(
      verifyTurnstile({ ...settings, TURNSTILE_SECRET: "" }, request, "token", "login"),
    ).resolves.toBe("unavailable");
    await expect(
      verifyTurnstile({ ...settings, TURNSTILE_HOSTNAMES: "" }, request, "token", "login"),
    ).resolves.toBe("unavailable");
  });

  it("requires a token and rejects local hostnames in production", async () => {
    await expect(verifyTurnstile(settings, request, "", "login")).resolves.toBe("invalid");
    await expect(
      verifyTurnstile({ ...settings, TURNSTILE_HOSTNAMES: "localhost,app.zellinkstudio.com" }, request, "token", "login"),
    ).resolves.toBe("unavailable");
  });

  it("accepts only a successful response with the expected action and hostname", async () => {
    const fetcher = siteverify({ success: true, action: "login", hostname: "app.zellinkstudio.com" });
    await expect(verifyTurnstile(settings, request, "fresh-token", "login", fetcher)).resolves.toBe("valid");
    expect(fetcher).toHaveBeenCalledOnce();
    const options = fetcher.mock.calls[0]?.[1];
    expect(options?.method).toBe("POST");
    expect(options?.headers).toEqual({ "Content-Type": "application/x-www-form-urlencoded" });
    expect(String(options?.body)).toContain("remoteip=203.0.113.8");
  });

  it.each([
    [{ success: false, action: "login", hostname: "app.zellinkstudio.com" }, "invalid"],
    [{ success: true, action: "request_reset", hostname: "app.zellinkstudio.com" }, "invalid"],
    [{ success: true, action: "login", hostname: "evil.example" }, "invalid"],
  ] as const)("rejects non-matching Siteverify result %#", async (result, expected) => {
    await expect(verifyTurnstile(settings, request, "fresh-token", "login", siteverify(result))).resolves.toBe(expected);
  });

  it("reports an upstream failure as unavailable", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
    await expect(verifyTurnstile(settings, request, "fresh-token", "login", fetcher)).resolves.toBe("unavailable");
  });
});
