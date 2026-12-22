export type StudioAnalyticsEvent =
  | "workspace_page_viewed"
  | "client_request_submitted"
  | "client_onboarding_submitted"
  | "client_review_decided"
  | "setup_checklist_actioned";

export type StudioAnalyticsProperties = {
  role?: "client" | "pm" | "specialist" | "admin" | "super_admin";
  section?: "overview" | "requests" | "projects" | "tasks" | "team" | "company" | "profile" | "other";
  action?: "continue_setup" | "create_request" | "view_invoice";
  outcome?: "approved" | "changes_requested";
};

const CONSENT_PREFIX = "studio-analytics-consent:";
const LEGACY_CONSENT_PREFIX = "zellink-analytics-consent:";
let initialized = false;
let pending: Promise<typeof import("posthog-js").default> | null = null;

export const posthogConfigured = Boolean(import.meta.env.VITE_POSTHOG_KEY);

export function analyticsConsent(userId: string): boolean {
  try {
    const consent = localStorage.getItem(CONSENT_PREFIX + userId) ??
      localStorage.getItem(LEGACY_CONSENT_PREFIX + userId);
    return consent === "enabled";
  } catch {
    return false;
  }
}

export async function setAnalyticsConsent(userId: string, enabled: boolean): Promise<void> {
  try {
    localStorage.setItem(CONSENT_PREFIX + userId, enabled ? "enabled" : "disabled");
  } catch {
    if (enabled) throw new Error("browser_storage_unavailable");
  }
  if (!posthogConfigured) return;
  if (!enabled && !initialized) return;
  const client = await loadPostHog();
  if (enabled) client.opt_in_capturing();
  else client.opt_out_capturing();
}

export function trackStudioEvent(
  userId: string,
  event: StudioAnalyticsEvent,
  properties: StudioAnalyticsProperties = {},
): void {
  if (!posthogConfigured || !analyticsConsent(userId)) return;
  void loadPostHog()
    .then((client) => client.capture(event, safeProperties(properties)))
    .catch(() => undefined);
}

async function loadPostHog(): Promise<typeof import("posthog-js").default> {
  if (!pending) {
    pending = import("posthog-js").then(({ default: client }) => {
      if (!initialized) {
        const key = import.meta.env.VITE_POSTHOG_KEY;
        if (!key) return client;
        const region = import.meta.env.VITE_POSTHOG_REGION === "eu" ? "eu" : "us";
        client.init(key, {
          api_host: `https://${region}.i.posthog.com`,
          autocapture: false,
          capture_pageview: false,
          capture_pageleave: false,
          disable_session_recording: true,
          persistence: "memory",
          person_profiles: "never",
          respect_dnt: true,
        });
        initialized = true;
      }
      return client;
    });
  }
  return pending;
}

function safeProperties(properties: StudioAnalyticsProperties): StudioAnalyticsProperties {
  const safe: StudioAnalyticsProperties = {};
  if (properties.role) safe.role = properties.role;
  if (properties.section) safe.section = properties.section;
  if (properties.action) safe.action = properties.action;
  if (properties.outcome) safe.outcome = properties.outcome;
  return safe;
}
