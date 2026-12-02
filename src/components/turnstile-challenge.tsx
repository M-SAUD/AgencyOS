import { useEffect, useRef, useState } from "react";

type TurnstileApi = {
  render: (
    target: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": (code?: string) => void;
      theme: "light";
    },
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

type Config = {
  loading: boolean;
  enabled: boolean;
  siteKey: string;
  failed: boolean;
};

let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    let script = document.getElementById("cloudflare-turnstile-script") as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement("script");
      script.id = "cloudflare-turnstile-script";
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener("error", () => reject(new Error("turnstile_script_failed")), { once: true });
  }).catch((error: unknown) => {
    scriptPromise = null;
    throw error;
  });
  return scriptPromise;
}

export function useTurnstileConfig(): Config {
  const [config, setConfig] = useState<Config>({
    loading: true,
    enabled: true,
    siteKey: "",
    failed: false,
  });

  useEffect(() => {
    let active = true;
    fetch("/api/auth/config", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("turnstile_config_unavailable");
        return (await response.json()) as { turnstileEnabled?: boolean; turnstileSiteKey?: string };
      })
      .then((value) => {
        if (active) {
          setConfig({
            loading: false,
            enabled: value.turnstileEnabled === true,
            siteKey: value.turnstileSiteKey ?? "",
            failed: false,
          });
        }
      })
      .catch(() => {
        if (active) setConfig({ loading: false, enabled: true, siteKey: "", failed: true });
      });
    return () => {
      active = false;
    };
  }, []);

  return config;
}

export function TurnstileChallenge({
  siteKey,
  action,
  resetKey,
  onToken,
}: {
  siteKey: string;
  action: string;
  resetKey: number;
  onToken: (token: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let active = true;
    const render = () => {
      if (!active || !hostRef.current || !window.turnstile) return;
      try {
        widgetIdRef.current = window.turnstile.render(hostRef.current, {
          sitekey: siteKey,
          action,
          theme: "light",
          callback: (token) => {
            onToken(token);
            setState("ready");
          },
          "expired-callback": () => onToken(""),
          "error-callback": () => {
            onToken("");
            setState("error");
          },
        });
        setState("ready");
      } catch {
        setState("error");
      }
    };

    setState("loading");
    onToken("");
    void loadTurnstileScript().then(render).catch(() => {
      if (active) setState("error");
    });

    return () => {
      active = false;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [action, onToken, resetKey, siteKey]);

  return (
    <div className="turnstile-challenge" aria-live="polite">
      <div ref={hostRef} />
      {state === "loading" && <span className="turnstile-hint">Loading security check…</span>}
      {state === "error" && (
        <span className="turnstile-error" role="alert">
          Security check could not load. Check your connection and refresh the page.
        </span>
      )}
    </div>
  );
}
