/** Client-safe date helpers. All bucketing is done in the user's configured tz. */

/** "YYYY-MM-DD" for the given instant, in `tz`. */
export function dayKey(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

/** "YYYY-MM-DD" for a local calendar date (no tz math — it's already a wall date). */
export function ymd(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function todayKey(tz: string): string {
  return dayKey(new Date().toISOString(), tz);
}

export function formatTime(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatDayLabel(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

/** "overdue 3d" | "today" | "tomorrow" | "in 5d" */
export function relativeDue(iso: string | null, tz: string): string {
  if (!iso) return "no date";
  const today = todayKey(tz);
  const due = dayKey(iso, tz);
  const days = Math.round(
    (Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5,
  );
  if (days < 0) return `overdue ${-days}d`;
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days}d`;
}

export function buildMonthGrid(viewYear: number, viewMonth: number): Date[] {
  // viewMonth is 0-indexed. Returns 42 dates: leading days from prev month,
  // the full month, trailing days to fill 6 rows of 7.
  const first = new Date(viewYear, viewMonth, 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay()); // back up to Sunday
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}
