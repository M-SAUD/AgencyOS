export type GlobalRole = "client" | "pm" | "specialist" | "admin" | "super_admin";

export interface Actor {
  id: string;
  email: string;
  displayName: string;
  globalRole: GlobalRole;
  mustChangePassword: boolean;
  jobTitle?: string;
  avatarUrl?: string | null;
}

export interface Bindings {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  APP_MODE: string;
  SESSION_COOKIE_STEM?: string;
  MAX_UPLOAD_BYTES: string;
  MAX_FILES_PER_RECORD?: string;
  FILE_UPLOADS_ENABLED?: string;
  BOOTSTRAP_SECRET?: string;
  PASSWORD_PEPPER?: string;
  APP_URL?: string;
  STUDIO_NAME?: string;
  STUDIO_TIMEZONE?: string;
  STUDIO_SHORT_NAME?: string;
  STUDIO_LOGO_PATH?: string;
  MARKETING_ENABLED?: string;
  INVOICE_PREFIX?: string;
  INVOICE_LOGO_PATH?: string;
  EMAIL_FROM?: string;
  SLACK_BOT_TOKEN?: string;
  PUSH_VAPID_JWK?: string;
  PUSH_VAPID_SUBJECT?: string;
  MFA_ENCRYPTION_KEY?: string;
  ACCOUNT_MAIL_ENCRYPTION_KEY?: string;
  TURNSTILE_ENABLED?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_HOSTNAMES?: string;
  MARKETING_SITE_ORIGIN?: string;
  BREVO_API_KEY?: string;
  BREVO_MARKETING_LIST_ID?: string;
  BREVO_SENDER_EMAIL?: string;
  BREVO_SENDER_NAME?: string;
  BREVO_WEBHOOK_SECRET?: string;
  EMAIL?: { send(message: { from: string; to: string; subject: string; text: string; attachments?: unknown[] }): Promise<{ messageId: string }> };
}

export interface Variables {
  actor?: Actor;
  sessionHash?: string;
  sessionId?: string;
}

export type AppEnv = {
  Bindings: Bindings;
  Variables: Variables;
};

export function isStaffRole(role: GlobalRole): boolean {
  return role === "pm" || role === "specialist" || role === "admin" || role === "super_admin";
}

export function isAdminRole(role: GlobalRole): boolean {
  return role === "admin" || role === "super_admin";
}
