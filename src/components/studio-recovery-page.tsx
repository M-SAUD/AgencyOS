import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Card } from "./ui/card";
import { studioApi } from "@/lib/studio-api";
import { TurnstileChallenge, useTurnstileConfig } from "./turnstile-challenge";
import { Field, Notice, useAction } from "./studio-pages-shared";
import { useStudioBrand } from "../lib/studio-brand";

export function AccountRecovery() {
  const brand = useStudioBrand();
  const token = new URLSearchParams(location.search).get("token"),
    a = useAction();
  const turnstile = useTurnstileConfig();
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  return (
    <div className="recovery-page">
      <Card className="settings-panel">
        {brand.logoPath ? <img
          className="login-logo"
          src={brand.logoPath}
          alt={brand.name}
        /> : <strong>{brand.name}</strong>}
        <h1>{token ? "Choose your password" : "Reset your password"}</h1>
        <form
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            if (!token && (turnstile.loading || (turnstile.enabled && (!turnstile.siteKey || !turnstileToken)))) return;
            const f = new FormData(e.currentTarget);
            void a.run(
              () =>
                studioApi(
                  token ? "/api/auth/accept-token" : "/api/auth/request-reset",
                  "POST",
                  token
                    ? { token, password: f.get("password") }
                    : { email: f.get("email"), turnstileToken: f.get("turnstileToken") || undefined },
                ),
              token
                ? "Password saved. You can now sign in."
                : "If an account exists, a reset link will be sent.",
            ).finally(() => {
              if (!token && turnstile.enabled) {
                setTurnstileToken("");
                setTurnstileResetKey((value) => value + 1);
              }
            });
          }}
        >
          {token ? (
            <Field label="New password">
              <Input
                name="password"
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
              />
            </Field>
          ) : (
            <Field label="Account email">
              <Input name="email" type="email" required autoComplete="email" />
            </Field>
          )}
          {!token && turnstile.enabled && turnstile.siteKey && (
            <>
              <input type="hidden" name="turnstileToken" value={turnstileToken} />
              <TurnstileChallenge
                key={turnstileResetKey}
                siteKey={turnstile.siteKey}
                action="request_reset"
                resetKey={turnstileResetKey}
                onToken={setTurnstileToken}
              />
            </>
          )}
          {!token && turnstile.enabled && !turnstile.loading && !turnstile.siteKey && (
            <p className="turnstile-error" role="alert">
              {turnstile.failed ? "Password reset protection could not be loaded." : "Password reset protection is not configured."}
            </p>
          )}
          <Button disabled={a.busy || (!token && (turnstile.loading || (turnstile.enabled && (!turnstile.siteKey || !turnstileToken))))}>
            {token ? "Save password" : "Send reset link"}
          </Button>
          <Link to="/login">Return to sign in</Link>
          {a.message && <Notice>{a.message}</Notice>}
        </form>
      </Card>
    </div>
  );
}
