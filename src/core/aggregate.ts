import type { Assignment } from "../connectors/types.js";

/** Merge assignments from every connector: de-duplicate, then sort by due date. */
export function aggregate(lists: Assignment[][]): Assignment[] {
  const all = lists.flat();
  const byKey = new Map<string, Assignment>();

  for (const a of all) {
    const key = dedupeKey(a);
    const existing = byKey.get(key);
    if (!existing || better(a, existing)) byKey.set(key, a);
  }

  return [...byKey.values()].sort(byDueThenTitle);
}

/**
 * Same work showing up from two sources (e.g. a Gradescope assignment also
 * pushed into Canvas) collapses on course + normalised title + due day.
 */
function dedupeKey(a: Assignment): string {
  const title = a.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const day = a.dueAt ? a.dueAt.slice(0, 10) : "no-date";
  const course = a.course.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `${course}|${title}|${day}`;
}

/** Prefer the record that knows more: a real API beats a feed; submitted known beats unknown. */
function better(a: Assignment, b: Assignment): boolean {
  const rank = (s: Assignment["source"]) => (s === "canvas" ? 2 : 1);
  if (rank(a.source) !== rank(b.source)) return rank(a.source) > rank(b.source);
  if (a.points != null && b.points == null) return true;
  return false;
}

function byDueThenTitle(a: Assignment, b: Assignment): number {
  if (a.dueAt && b.dueAt) return a.dueAt.localeCompare(b.dueAt);
  if (a.dueAt) return -1;
  if (b.dueAt) return 1;
  return a.title.localeCompare(b.title);
}

export type Bucket = "Overdue" | "Today" | "This week" | "Later" | "No due date";

export function bucketOf(a: Assignment, now = new Date()): Bucket {
  if (!a.dueAt) return "No due date";
  const due = new Date(a.dueAt);
  const days = (due.getTime() - now.getTime()) / 864e5;
  if (days < 0) return "Overdue";
  if (due.toDateString() === now.toDateString()) return "Today";
  if (days <= 7) return "This week";
  return "Later";
}

export function groupByBucket(items: Assignment[], now = new Date()): Map<Bucket, Assignment[]> {
  const order: Bucket[] = ["Overdue", "Today", "This week", "Later", "No due date"];
  const map = new Map<Bucket, Assignment[]>(order.map((b) => [b, []]));
  for (const a of items) map.get(bucketOf(a, now))!.push(a);
  for (const b of order) if (map.get(b)!.length === 0) map.delete(b);
  return map;
}
