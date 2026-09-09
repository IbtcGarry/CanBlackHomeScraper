import type { Assignment } from "../connectors/types.js";

/**
 * What kind of thing an item is, from the point of view of a student deciding
 * where their time goes:
 *
 *   exam        you study for it   -> "MUST STUDY"
 *   assignment  you hand it in     -> "ASSIGNMENTS"
 *   prep        reading / lecture / module completion -> "PREP & READING"
 *
 * Purely name-based. Sources give us almost nothing structured, so this is a
 * best-effort guess — tweak the keyword lists as you see misfiles.
 */
export type AssignmentKind = Assignment["kind"];

const EXAM = /\b(exam|midterm|final|test|quiz|prelim|comprehensive)\b/i;
const ASSIGNMENT =
  /\b(hw|homework|assignment|problem\s?set|pset|project|lab|essay|paper|report|portfolio|worksheet|discussion|response|submission|milestone|deliverable|draft|presentation|proposal)\b|#\d|assignment\d/i;
const PREP =
  /\b(reading|read|lecture|module|watch|video|slides?|notes|prep|pre-?class|chapter|section|textbook|zybook|zylab|participation|attendance)\b|_lp\b|^\s*\d+[).]\s/i;

export function classify(title: string | null | undefined): AssignmentKind {
  const t = (title ?? "").trim();
  if (!t) return "assignment";

  // Order matters: an "Exam review reading" is still study-flavoured; a
  // numbered lecture item ("9) Bayes' Rule") is prep even if it says "rule".
  if (EXAM.test(t)) return "exam";
  if (/^\s*\d+[).]\s/.test(t) || /_lp\b/i.test(t)) return "prep";
  if (ASSIGNMENT.test(t)) return "assignment";
  if (PREP.test(t)) return "prep";
  return "assignment";
}

export const KIND_LABEL: Record<AssignmentKind, string> = {
  exam: "MUST STUDY",
  assignment: "ASSIGNMENTS",
  prep: "PREP & READING",
};
