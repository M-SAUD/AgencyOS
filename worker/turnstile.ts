import type { Bindings } from "./types";

type TurnstileSettings = Pick<
  Bindings,
  | "APP_MODE"
  | "TURNSTILE_ENABLED"
  | "TURNSTILE_SECRET"
  | "TURNSTILE_HOSTNAMES"
>;

type SiteverifyResponse = {
  success?: boolean;
  action?: string;
  hostname?: string;
};

export type TurnstileVerification = "disabled" | "valid" | "invalid" | "unavailable";

export async function verifyTurnstile(
  settings: TurnstileSettings,
  request: Request,
  token: unknown,
  expectedAction: string,
  fetcher: typeof fetch = fetch,
  expectedHostname?: string,
): Promise<TurnstileVerification> {
  if (settings.APP_MODE === "test" || settings.TURNSTILE_ENABLED !== "true") return "disabled";
  if (!settings.TURNSTILE_SECRET) return "unavailable";
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return "invalid";

  const hostnames = new Set(
    (settings.TURNSTILE_HOSTNAMES ?? "")
      .split(",")
      .map((hostname) => hostname.trim().toLowerCase())
      .filter(Boolean),
  );
  if (
    hostnames.size === 0 ||
    (settings.APP_MODE !== "development" &&
      [...hostnames].some((hostname) => ["localhost", "127.0.0.1"].includes(hostname)))
  ) {
    return "unavailable";
  }

  const requestHostname = (expectedHostname ?? new URL(request.url).hostname).toLowerCase();
  if (!hostnames.has(requestHostname)) return "invalid";

  const body = new URLSearchParams({ secret: settings.TURNSTILE_SECRET, response: token });
  const clientIp = request.headers.get("CF-Connecting-IP");
  if (clientIp) body.set("remoteip", clientIp);

  let result: SiteverifyResponse;
  try {
    const response = await fetcher(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) return "unavailable";
    result = (await response.json()) as SiteverifyResponse;
  } catch {
    return "unavailable";
  }

  return result.success === true &&
    result.action === expectedAction &&
    typeof result.hostname === "string" &&
    hostnames.has(result.hostname.toLowerCase()) &&
    result.hostname.toLowerCase() === requestHostname
    ? "valid"
    : "invalid";
}
