import { parseIcs } from "../core/icalParse.js";
import { type Assignment, type SourceName, makeId } from "./types.js";

/**
 * Generic connector body for any LMS that exposes a personal iCal feed URL.
 * Used by Canvas (fallback) and Blackboard (primary). Every VEVENT with a start
 * date becomes an Assignment; submission state is unknown from a feed, so false.
 */
export async function fetchIcsAssignments(
  source: SourceName,
  url: string,
): Promise<Assignment[]> {
  const res = await fetch(url, { headers: { Accept: "text/calendar" } });
  if (!res.ok) {
    throw new Error(`${source} iCal ${res.status} ${res.statusText}`);
  }
  const text = await res.text();
  const events = parseIcs(text);

  return events
    .filter((e) => e.start)
    .filter((e) => isActionable(source, e.uid, e.summary))
    .map<Assignment>((e, i) => ({
      id: makeId(source, e.uid ?? `feed-${i}`),
      source,
      course: extractCourse(e.summary, e.description) ?? source,
      title: cleanTitle(e.summary),
      dueAt: e.start,
      allDay: e.allDay,
      url: e.url,
      points: null,
      submitted: false,
      raw: e,
    }));
}

/**
 * A calendar feed mixes real graded work with things you can't "turn in":
 * office hours, holidays, lecture-day markers. Drop those.
 *
 * Canvas encodes the distinction in the UID: `event-assignment-*` is a real
 * assignment due date, `event-calendar-event-*` is just a calendar entry.
 * For other sources we fall back to a name-based skip list.
 */
function isActionable(source: SourceName, uid: string | null, summary: string | null): boolean {
  if (source === "canvas" && uid) {
    if (/event-calendar-event-/i.test(uid)) return false;
  }
  const s = (summary ?? "").toLowerCase();
  const noise = [
    /office hour/,
    /\bno class\b/,
    /\bholiday\b/,
    /\bbreak\b.*\b(week|day)\b/,
    /lecture\s*\d+\s*$/,
  ];
  return !noise.some((re) => re.test(s));
}

/** Strip the trailing "[COURSE]" tag we already pulled into `course`. */
function cleanTitle(summary: string | null): string {
  if (!summary) return "(untitled)";
  return summary.replace(/\s*\[[^\]]+\]\s*$/, "").trim() || summary.trim();
}

/**
 * LMS feeds often bake the course into the summary, e.g.
 *   "Essay 2 [BIOL 101 Sec 003]"  or  "CS200: Lab 4".
 * Best-effort only.
 */
function extractCourse(summary: string | null, description: string | null): string | null {
  const s = summary ?? "";
  const bracket = s.match(/\[([^\]]+)\]\s*$/);
  if (bracket) return bracket[1]!.trim();
  const prefix = s.match(/^([A-Z]{2,}[\s-]?\d{2,}[A-Z]?)\s*[:-]/);
  if (prefix) return prefix[1]!.trim();
  const fromDesc = (description ?? "").match(/Course:\s*(.+)/i);
  if (fromDesc) return fromDesc[1]!.trim();
  return null;
}
