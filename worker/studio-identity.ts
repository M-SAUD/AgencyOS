import type { Bindings } from "./types";

const legacySeed = '{"name":"Zellink Studio","timezone":"Asia/Colombo","weekdays":[1,2,3,4,5],"holidays":[]}';

export function defaultStudioTimezone(env: Bindings) {
  const timezone = env.STUDIO_TIMEZONE?.trim() || "UTC";
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }); }
  catch { throw new Error("invalid_studio_timezone"); }
  return timezone;
}

export function effectiveStudioSettings(env: Bindings, row: { details_json: string; updated_by: string | null } | null) {
  const details = JSON.parse(row?.details_json ?? "{}") as Record<string, unknown>;
  if (row?.updated_by === null && row.details_json === legacySeed) {
    return {
      ...details,
      name: env.STUDIO_NAME?.trim() || "Studio workspace",
      timezone: defaultStudioTimezone(env),
    };
  }
  return details;
}

export function marketingEnabled(env: Bindings) {
  return env.MARKETING_ENABLED === "true";
}

export function marketingSiteOrigin(env: Bindings) {
  const value = env.MARKETING_SITE_ORIGIN?.trim() || env.APP_URL?.trim() || "";
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : "";
  } catch { return ""; }
}

export function publicStudioIdentity(env: Bindings) {
  const configuredName = env.STUDIO_NAME?.trim();
  const name = configuredName || "Studio workspace";
  const shortName = env.STUDIO_SHORT_NAME?.trim() || (configuredName ? name : "Studio");
  if (/[\r\n]/u.test(name) || /[\r\n]/u.test(shortName)) throw new Error("invalid_studio_identity");
  const logoPath = env.STUDIO_LOGO_PATH?.trim() || "";
  if (logoPath && (!logoPath.startsWith("/") || logoPath.startsWith("//") || /[\\?#\r\n]/u.test(logoPath)))
    throw new Error("invalid_studio_logo_path");
  return { name, shortName, logoPath, marketingEnabled: marketingEnabled(env) };
}

// Neutral fallbacks keep studio identity separate from Zellink's explicit deployment values.
export function studioIdentity(env: Bindings) {
  const configuredName = env.STUDIO_NAME?.trim();
  const name = configuredName || "Studio workspace";
  const shortName = env.STUDIO_SHORT_NAME?.trim() || (configuredName ? name : "Studio");
  const invoicePrefix = env.INVOICE_PREFIX?.trim() || "INV";
  if (/[\r\n]/u.test(name) || /[\r\n]/u.test(shortName)) throw new Error("invalid_studio_identity");
  if (!/^[A-Z0-9]{1,10}$/u.test(invoicePrefix)) throw new Error("invalid_invoice_prefix");
  const logoPath = env.INVOICE_LOGO_PATH?.trim() || "";
  if (logoPath && (!logoPath.startsWith("/") || logoPath.startsWith("//") || /[\\?#\r\n]/u.test(logoPath)))
    throw new Error("invalid_invoice_logo_path");
  return { name, shortName, invoicePrefix, logoPath };
}
