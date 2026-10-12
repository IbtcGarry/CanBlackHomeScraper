import { parseIcs } from "../core/icalParse";
import { classify } from "../core/classify";
import { type Assignment, type SourceName, makeId } from "./types";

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
    .map<Assignment>((e, i) => {
      const title = cleanTitle(e.summary);
      return {
        id: makeId(source, e.uid ?? `feed-${i}`),
        source,
        course:
          extractCourse(e.summary, e.description) ??
          source.charAt(0).toUpperCase() + source.slice(1),
        title,
        kind: classify(title),
        dueAt: e.start,
        allDay: e.allDay,
        url: directLink(e.url),
        points: null,
        submitted: false,
        raw: e,
      };
    });
}

/**
 * A calendar feed mixes real graded work with things you can't "turn in":
 * office hours, holidays, lectures, labs. Drop those.
 *
 * Both LMSes encode the distinction in the UID:
 *   Canvas      event-assignment-*         real due date  (keep)
 *               event-calendar-event-*     plain calendar entry  (drop)
 *   Blackboard  *gradebook*GradableItem*   graded column  (keep)
 *               *calendar.CalendarEntry*   plain calendar entry  (drop)
 * When the UID doesn't match either, fall back to a name-based skip list.
 */
function isActionable(source: SourceName, uid: string | null, summary: string | null): boolean {
  if (uid) {
    if (source === "canvas") {
      if (/event-assignment-/i.test(uid)) return true;
      if (/event-calendar-event-/i.test(uid)) return false;
    }
    if (source === "blackboard") {
      if (/GradableItem/i.test(uid)) return true;
      if (/CalendarEntry/i.test(uid)) return false;
    }
  }
  const s = (summary ?? "").toLowerCase();
  const noise = [
    /office hour/,
    /\boh\b.*-/, // "OH - Prof Koehler"
    /\bno class\b/,
    /\bholiday\b/,
    /\bbreak\b.*\b(week|day)\b/,
    /^lecture\b/,
    /^lab(s)?\b/,
    /lecture\s*\d*\s*$/,
  ];
  return !noise.some((re) => re.test(s));
}

/**
 * Tidy the raw SUMMARY: drop the trailing "[COURSE]" tag (already pulled into
 * `course`) and a redundant "- due 9/9" suffix (the date is shown separately).
 */
function cleanTitle(summary: string | null): string {
  if (!summary) return "(untitled)";
  const cleaned = summary
    .replace(/\s*\[[^\]]+\]\s*$/, "")
    .replace(/\s*[-–—]\s*due\s+\d{1,2}\/\d{1,2}(\/\d{2,4})?\s*(\([^)]*\))?\s*$/i, "")
    .trim();
  return cleaned || summary.trim();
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
  // Blackboard style: "Final Exam - CS 261", "Reading Quiz (L1, 2) - MATH 180"
  const suffix = s.match(/[-–—]\s*([A-Z]{2,4}\s?\d{2,3}[A-Z]?)\s*$/);
  if (suffix) return suffix[1]!.trim().replace(/\s+/, " ");
  const fromDesc = (description ?? "").match(/Course:\s*(.+)/i);
  if (fromDesc) return fromDesc[1]!.trim();
  return null;
}

/**
 * Canvas feed items link to the calendar page, with the assignment tucked
 * into the URL ("…/calendar?include_contexts=course_123…#assignment_456").
 * Turn that into the assignment's own page, …/courses/123/assignments/456,
 * so clicking it opens the actual assignment. Other links pass through.
 */
export function directLink(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const assignment = u.hash.match(/^#assignment_(\d+)$/)?.[1];
    const course = u.searchParams.get("include_contexts")?.match(/course_(\d+)/)?.[1];
    if (assignment && course) return `${u.origin}/courses/${course}/assignments/${assignment}`;
    return url;
  } catch {
    return url;
  }
}
