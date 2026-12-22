import type { Bindings } from "./types";
import { defaultStudioTimezone, effectiveStudioSettings } from "./studio-identity";
type Calendar = { timezone: string; weekdays: number[]; holidays: string[] };
export async function studioCalendar(env: Bindings): Promise<Calendar> {
  const row = await env.DB.prepare(
    "SELECT details_json,updated_by FROM company_settings WHERE scope_id='studio'",
  ).first<{ details_json: string; updated_by: string | null }>();
  const d = effectiveStudioSettings(env, row);
  return {
    timezone: typeof d.timezone === "string" && d.timezone ? d.timezone : defaultStudioTimezone(env),
    weekdays: Array.isArray(d.weekdays) ? d.weekdays as number[] : [1, 2, 3, 4, 5],
    holidays: Array.isArray(d.holidays) ? d.holidays as string[] : [],
  };
}
export function calendarDay(at: Date, timezone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}
export function addBusinessDays(
  start: string,
  count: number,
  weekdays: number[],
  holidays: string[],
) {
  const d = new Date(start + "T12:00:00Z");
  let left = count;
  for (let n = 0; left > 0 && n < 4000; n++) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.toISOString().slice(0, 10);
    if (weekdays.includes(d.getUTCDay()) && !holidays.includes(day)) left--;
  }
  if (left) throw new Error("business_calendar_has_no_available_days");
  return d.toISOString().slice(0, 10);
}
export function businessDaysBetween(
  start: string,
  end: string,
  weekdays: number[],
  holidays: string[],
) {
  const d = new Date(start + "T12:00:00Z");
  let days = 0;
  for (let n = 0; calendarDay(d, "UTC") < end && n < 4000; n++) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (
      weekdays.includes(d.getUTCDay()) &&
      !holidays.includes(calendarDay(d, "UTC"))
    )
      days++;
  }
  return days;
}
