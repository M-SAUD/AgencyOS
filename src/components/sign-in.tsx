import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import AnodizedInk from "./ui/anodized-ink";
import { TurnstileChallenge, useTurnstileConfig } from "./turnstile-challenge";
import { FormField } from "./app-shared";
import { ApiError, humanError, initials } from "./app-utils";
import { useStudioBrand } from "../lib/studio-brand";

const DEMO_USERS = [
  { id: "demo-client-owner", label: "Client owner", name: "Jordan Lee" },
  { id: "demo-client-member", label: "Client member", name: "Taylor West" },
  { id: "demo-pm", label: "Project manager", name: "Avery Chen" },
  { id: "demo-specialist", label: "Specialist", name: "Samir Patel" },
  { id: "demo-admin", label: "Admin", name: "Morgan Lane" },
  { id: "demo-super-admin", label: "Super admin", name: "Alex Morgan" },
];

export function SignIn({
  onSubmit,
  onDemo,
  demoAvailable,
  setDemoAvailable,
  saving,
  error,
}: {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onDemo: (id: string) => Promise<void>;
  demoAvailable: boolean;
  setDemoAvailable: (value: boolean) => void;
  saving: boolean;
  error: string;
}) {
  const brand = useStudioBrand();
  const [showDemos, setShowDemos] = useState(false);
  const [needsFactor, setNeedsFactor] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const turnstile = useTurnstileConfig();
  const submitSignIn = (event: FormEvent<HTMLFormElement>) => {
    if (turnstile.loading || (turnstile.enabled && (!turnstile.siteKey || !turnstileToken))) {
      event.preventDefault();
      return;
    }
    onSubmit(event);
    if (turnstile.enabled) {
      setTurnstileToken("");
      setTurnstileResetKey((value) => value + 1);
    }
  };
  useEffect(() => {
    if (error === "mfa_required" || error === "invalid_mfa_code") setNeedsFactor(true);
  }, [error]);
  const tryDemo = async (id: string) => {
    try {
      await onDemo(id);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        setDemoAvailable(false);
        setShowDemos(false);
      }
    }
  };
  return (
    <main className="signin-shell">
      <div className="signin-background" aria-hidden="true">
        <AnodizedInk height="100%" preset="orchid" speed={0.55} grain={0.35} maxDpr={1} />
      </div>
      <div className="signin-layout">
        <section className="signin-card" aria-labelledby="signin-title">
          <div className="signin-brand">
            <span className="signin-brand-mark">{brand.logoPath ? <img src={brand.logoPath} alt="" width="22" height="22" /> : initials(brand.shortName)}</span>
            <strong>{brand.name}</strong>
          </div>
          <div className="signin-card-heading">
            <h1 id="signin-title">Sign in to your studio</h1>
          </div>
          <form onSubmit={submitSignIn} className="signin-form">
            <FormField label="Email address">
              <Input
                type="email"
                name="email"
                autoComplete="username"
                onChange={() => setNeedsFactor(false)}
                required
                placeholder="you@company.com"
              />
            </FormField>
            <FormField label="Password">
              <Input
                type="password"
                name="password"
                autoComplete="current-password"
                required
                placeholder="Your password"
              />
            </FormField>
            {needsFactor && (
              <FormField label="Authenticator or recovery code">
                <Input autoFocus type="text" name="factorCode" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={32} required />
              </FormField>
            )}
            {turnstile.enabled && turnstile.siteKey && (
              <>
                <input type="hidden" name="turnstileToken" value={turnstileToken} />
                <TurnstileChallenge
                  key={turnstileResetKey}
                  siteKey={turnstile.siteKey}
                  action="login"
                  resetKey={turnstileResetKey}
                  onToken={setTurnstileToken}
                />
              </>
            )}
            {turnstile.enabled && !turnstile.loading && !turnstile.siteKey && (
              <div className="form-error" role="alert">
                {turnstile.failed ? "Sign-in protection could not be loaded." : "Sign-in protection is not configured."}
              </div>
            )}
            {error && (
              <div className="form-error" role="alert">
                {humanError(error)}
              </div>
            )}
            <Button
              type="submit"
              disabled={saving || turnstile.loading || (turnstile.enabled && (!turnstile.siteKey || !turnstileToken))}
              className="signin-submit"
            >
              {saving ? "Signing in…" : "Sign in"}
              <ArrowRight size={16} />
            </Button>
          </form>
          <Link className="text-button recovery-link" to="/forgot-password">
            Forgot password?
          </Link>
          {demoAvailable && (
            <div className="demo-login">
              <div className="demo-login-heading">
                <span>LOCAL PREVIEW</span>
                <button
                  className="text-button"
                  type="button"
                  aria-expanded={showDemos}
                  aria-controls="login-demo-roles"
                  onClick={() => setShowDemos((current) => !current)}
                >
                  {showDemos ? "Hide demo roles" : "Try a demo role"}
                </button>
              </div>
              <div id="login-demo-roles" hidden={!showDemos}>
                <div className="demo-roles">
                  {DEMO_USERS.map((user) => (
                    <button key={user.id} onClick={() => void tryDemo(user.id)} disabled={saving} type="button">
                      <span className="avatar mini-avatar">{initials(user.name)}</span>
                      <span>
                        <strong>{user.label}</strong>
                        <small>{user.name}</small>
                      </span>
                      <ArrowUpRight size={14} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

