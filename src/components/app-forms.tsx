import { useState, type FormEvent } from "react";
import { ArrowRight, Check, FileText, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { RequestWizard } from "./request-wizard";
import { FormField } from "./app-shared";
import { api, json, humanError, errorMessage } from "./app-utils";
import type { Actor, GlobalRole, Project } from "../app-types";

export function RequestForm({
  projects,
  onSubmit,
  organizationId,
}: {
  organizationId?: string;
  projects: Project[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  return (
    <RequestWizard
      organizationId={organizationId}
      projects={projects}
      onSubmit={onSubmit}
    />
  );
}

export function ProjectForm({
  onSubmit,
}: {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <form className="form-grid" onSubmit={onSubmit}>
      <FormField label="Project name">
        <Input
          name="name"
          required
          minLength={2}
          placeholder="e.g. Spring launch"
        />
      </FormField>
      <FormField label="Summary">
        <Textarea
          name="summary"
          placeholder="A short description of the shared goal."
        />
      </FormField>
      <Button type="submit">
        Create project <ArrowRight size={15} />
      </Button>
    </form>
  );
}
export function MemberForm({
  onSubmit,
}: {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <form className="form-grid" onSubmit={onSubmit}>
      <FormField label="Name">
        <Input name="displayName" required placeholder="Colleague’s name" />
      </FormField>
      <FormField label="Email">
        <Input
          name="email"
          type="email"
          required
          placeholder="name@company.com"
        />
      </FormField>
      <label className="check-field">
        <input type="checkbox" name="canSubmit" defaultChecked /> Can submit and
        collaborate on requests
      </label>
      <label className="check-field">
        <input type="checkbox" name="canApprove" /> Can approve briefs and
        deliverables
      </label>
      <Button type="submit">
        Add member <ArrowRight size={15} />
      </Button>
    </form>
  );
}
export function StaffForm({
  role,
  onSubmit,
}: {
  role: GlobalRole;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <form className="form-grid" onSubmit={onSubmit}>
      <FormField label="Name">
        <Input name="displayName" required placeholder="Team member’s name" />
      </FormField>
      <FormField label="Email">
        <Input
          name="email"
          type="email"
          required
          placeholder="name@studio.example"
        />
      </FormField>
      <FormField label="Role">
        <select name="role" defaultValue="pm">
          <option value="pm">Project manager</option>
          <option value="specialist">Creative specialist</option>
          {role === "super_admin" && (
            <>
              <option value="admin">Admin</option>
              <option value="super_admin">Super admin</option>
            </>
          )}
        </select>
      </FormField>
      <p className="form-footnote">
        <ShieldCheck size={14} />
        Admins and super admins can only be created by a super admin.
      </p>
      <Button type="submit">
        Create account <ArrowRight size={15} />
      </Button>
    </form>
  );
}
export function AccountAccessForm({
  disabled,
  onSubmit,
}: {
  disabled: boolean;
  onSubmit: (reason: string) => void;
}) {
  return (
    <form
      className="form-grid"
      onSubmit={(event) => {
        event.preventDefault();
        const reason = String(
          new FormData(event.currentTarget).get("reason") ?? "",
        ).trim();
        if (reason.length >= 3) onSubmit(reason);
      }}
    >
      <p>
        {disabled
          ? "This ends the user’s active sessions and blocks future sign-ins."
          : "This restores the user’s ability to sign in using their existing credentials."}
      </p>
      <FormField label="Reason for this access change">
        <Textarea
          name="reason"
          required
          minLength={3}
          maxLength={500}
          placeholder="Record why access is changing"
        />
      </FormField>
      <Button type="submit" variant={disabled ? "destructive" : "default"}>
        {disabled ? "Suspend account" : "Restore account"}{" "}
        <ArrowRight size={15} />
      </Button>
    </form>
  );
}

export function ResetPasswordForm({
  onSubmit,
}: {
  onSubmit: (reason: string) => void;
}) {
  return (
    <form
      className="form-grid"
      onSubmit={(event) => {
        event.preventDefault();
        const reason = String(
          new FormData(event.currentTarget).get("reason") ?? "",
        ).trim();
        if (reason.length >= 3) onSubmit(reason);
      }}
    >
      <p>
        This revokes the user’s active sessions and issues a one-time password.
        The user must choose a new password at next sign-in.
      </p>
      <FormField label="Reason for this reset">
        <Textarea
          name="reason"
          required
          minLength={3}
          maxLength={500}
          placeholder="Record why the password is being reset"
        />
      </FormField>
      <Button type="submit">
        Issue temporary password <ArrowRight size={15} />
      </Button>
    </form>
  );
}

export function PasswordChange({
  actor,
  onDone,
}: {
  actor: Actor;
  onDone: () => void;
}) {
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  return (
    <div className="password-change-wrap">
      <div className="password-change-card">
        <div className="signin-logo-mark">
          <ShieldCheck size={22} />
        </div>
        <span className="eyebrow">FIRST SIGN IN</span>
        <h1>Choose your password.</h1>
        <p>
          {actor.displayName}, create a personal password before opening the
          workspace.
        </p>
        <form
          className="form-grid"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const password = String(form.get("password"));
            const confirm = String(form.get("confirmPassword"));
            if (password !== confirm) {
              setFailed(true);
              setMessage("Passwords do not match.");
              return;
            }
            void api(
              "/api/auth/change-password",
              json("POST", { newPassword: password }),
            )
              .then(onDone)
              .catch((cause) => {
                setFailed(true);
                setMessage(humanError(errorMessage(cause)));
              });
          }}
        >
          <FormField label="New password">
            <Input
              type="password"
              name="password"
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              required
            />
          </FormField>
          <FormField label="Confirm password">
            <Input
              type="password"
              name="confirmPassword"
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              required
            />
          </FormField>
          {message && (
            <p className={failed ? "form-error" : "form-success"} role="status">
              {message}
            </p>
          )}
          <p className="form-footnote">
            Use at least 12 characters. Password recovery is not configured in
            this release.
          </p>
          <Button type="submit">
            Set password <ArrowRight size={15} />
          </Button>
        </form>
      </div>
    </div>
  );
}

export function OneTimeSecret({
  password,
  label,
  onDone,
}: {
  password: string;
  label: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="secret-panel">
      <div className="notice-banner">
        <span className="notice-icon">
          <ShieldCheck size={17} />
        </span>
        <div>
          <strong>Shown once</strong>
          <p>
            Share this password through a channel you have agreed to use. The
            user must change it at first sign-in.
          </p>
        </div>
      </div>
      <label className="secret-label">
        {label}
        <div className="secret-value">
          <code>{password}</code>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void navigator.clipboard.writeText(password);
              setCopied(true);
            }}
          >
            {copied ? <Check size={14} /> : <FileText size={14} />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </label>
      <Button onClick={onDone}>
        Done <Check size={14} />
      </Button>
    </div>
  );
}

