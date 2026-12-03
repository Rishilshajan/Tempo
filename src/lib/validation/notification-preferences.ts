/** TEMPO-008 — Shared reminder business rules for client forms and Convex saves. Code map: code-map.md. */
import type { NotificationPreferences } from "../../../convex/notificationFields";

/** TEMPO-008-F01 — Called before saving preferences; returns the first actionable validation error. */
export function notificationPreferenceIssue(value: NotificationPreferences): string | null {
  try { new Intl.DateTimeFormat("en", { timeZone: value.timezone }); }
  catch { return "Choose a valid timezone."; }
  const validInts = (items: number[], min: number, max: number, length: number) =>
    items.length <= length && new Set(items).size === items.length && items.every(item => Number.isInteger(item) && item >= min && item <= max);
  if (![value.briefingTime, value.quietStart, value.quietEnd].every(time => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) ||
    !validInts(value.briefingDays, 0, 6, 7) || !validInts(value.quietDays, 0, 6, 7) ||
    !validInts(value.upcomingMinutes, 1, 1440, 8) || !validInts(value.deadlineMinutes, 1, 10080, 8)) return "Check the reminder timing and selected days.";
  if (value.upcoming && !value.upcomingMinutes.length) return "Select at least one upcoming task lead time, or turn off upcoming reminders.";
  if (value.deadlines && !value.deadlineMinutes.length) return "Select at least one deadline lead time, or turn off deadline reminders.";
  if (value.briefing && !value.briefingDays.length) return "Select at least one briefing day, or turn off the daily briefing.";
  if (value.quietEnabled && !value.quietDays.length) return "Select at least one quiet day, or turn off quiet hours.";
  if (value.quietEnabled && value.quietStart === value.quietEnd) return "Quiet hours must have different start and end times.";
  return null;
}

/** TEMPO-008-F02 — Compares effective values rather than object identity or selection order. */
export function notificationPreferencesEqual(a: NotificationPreferences, b: NotificationPreferences): boolean {
  return (Object.keys(a) as (keyof NotificationPreferences)[]).every(key => {
    const left = a[key], right = b[key];
    return Array.isArray(left) && Array.isArray(right)
      ? JSON.stringify([...left].sort((x, y) => x - y)) === JSON.stringify([...right].sort((x, y) => x - y))
      : left === right;
  });
}
