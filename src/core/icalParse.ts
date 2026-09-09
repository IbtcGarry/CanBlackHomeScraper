/**
 * Minimal iCalendar (RFC 5545) reader — enough to pull VEVENTs out of an LMS
 * calendar feed. Not a general-purpose parser: it handles line unfolding, the
 * fields we care about, and common DTSTART/DTEND forms.
 */
export interface VEvent {
  uid: string | null;
  summary: string | null;
  description: string | null;
  url: string | null;
  /** ISO 8601, or null if unparseable / absent. */
  start: string | null;
  end: string | null;
  /** True when DTSTART was a date with no time (an "all day" due date). */
  allDay: boolean;
}

export function parseIcs(text: string): VEvent[] {
  const lines = unfold(text);
  const events: VEvent[] = [];
  let cur: Record<string, string> | null = null;

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      cur = {};
      continue;
    }
    if (line === "END:VEVENT") {
      if (cur) events.push(toEvent(cur));
      cur = null;
      continue;
    }
    if (!cur) continue;

    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const rawKey = line.slice(0, idx);
    const value = line.slice(idx + 1);
    const key = rawKey.split(";")[0]?.toUpperCase() ?? rawKey;
    // keep params for DTSTART/DTEND so we can spot VALUE=DATE
    cur[key] = value;
    if (key === "DTSTART" || key === "DTEND") cur[`${key}__params`] = rawKey;
  }
  return events;
}

function unfold(text: string): string[] {
  const raw = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of raw) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && out.length) {
      out[out.length - 1] += line.slice(1);
    } else {
      out.push(line);
    }
  }
  return out;
}

function toEvent(f: Record<string, string>): VEvent {
  return {
    uid: f.UID ?? null,
    summary: f.SUMMARY ? unescape(f.SUMMARY) : null,
    description: f.DESCRIPTION ? unescape(f.DESCRIPTION) : null,
    url: f.URL ?? null,
    start: parseDate(f.DTSTART, f.DTSTART__params),
    end: parseDate(f.DTEND, f.DTEND__params),
    allDay: isDateOnly(f.DTSTART, f.DTSTART__params),
  };
}

function isDateOnly(value?: string, params?: string): boolean {
  if (!value) return false;
  if (/^\d{8}$/.test(value.trim())) return true;
  return /VALUE=DATE(?!-TIME)/i.test(params ?? "");
}

function unescape(v: string): string {
  return v.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
}

/**
 * Handles the DTSTART/DTEND forms LMS feeds actually emit:
 *   20260115T133000Z                       UTC
 *   DTSTART;TZID=America/Chicago:...T133000 wall-clock time in a named zone
 *   20260115T133000                        floating (no zone) — treated as UTC
 *   20260115  /  ;VALUE=DATE                date-only (all-day)
 * Always returns a UTC ISO string.
 */
function parseDate(value: string | undefined, params?: string): string | null {
  if (!value) return null;
  const v = value.trim();

  const dateOnly = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly || /VALUE=DATE(?!-TIME)/i.test(params ?? "")) {
    const m = dateOnly ?? v.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    // All-day due date -> pin to end of that day so it sorts/buckets after
    // timed items on the same date and never lands on the day before.
    return `${m[1]}-${m[2]}-${m[3]}T23:59:59.000Z`;
  }

  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (!m) return null;
  const y = m[1]!, mo = m[2]!, d = m[3]!, h = m[4]!, mi = m[5]!, s = m[6]!;
  const z = m[7];
  const n = (x: string) => Number(x);

  if (z) {
    return new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`).toISOString();
  }
  const tzid = (params ?? "").match(/TZID=([^;:]+)/i)?.[1];
  if (tzid) {
    const utc = wallClockToUtc(n(y), n(mo), n(d), n(h), n(mi), n(s), tzid.trim());
    if (utc) return utc.toISOString();
  }
  // Floating time, no usable zone: treat the wall clock as UTC for determinism.
  return new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`).toISOString();
}

/**
 * Convert a wall-clock time in an IANA zone to a UTC Date, DST included.
 * Formats a guess-instant in the target zone, measures the gap, corrects.
 */
function wallClockToUtc(
  y: number, mo: number, d: number, h: number, mi: number, s: number, timeZone: string,
): Date | null {
  try {
    const naive = Date.UTC(y, mo - 1, d, h, mi, s);
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    const p = Object.fromEntries(
      fmt.formatToParts(new Date(naive)).map((x) => [x.type, x.value]),
    ) as Record<string, string>;
    const seen = Date.UTC(
      Number(p.year), Number(p.month) - 1, Number(p.day),
      Number(p.hour), Number(p.minute), Number(p.second),
    );
    return new Date(naive - (seen - naive));
  } catch {
    return null; // unknown TZID
  }
}
