export type SourceName = "canvas" | "gradescope" | "blackboard";

/** exam = study for it; assignment = hand it in; prep = reading / lecture / module. */
export type AssignmentKind = "exam" | "assignment" | "prep";

export interface Assignment {
  /** Stable, source-prefixed id, e.g. "canvas:12345". */
  id: string;
  source: SourceName;
  course: string;
  title: string;
  kind: AssignmentKind;
  /** ISO 8601 string, or null if the item has no due date. */
  dueAt: string | null;
  /** True when the due date has no meaningful time-of-day (show date only). */
  allDay: boolean;
  url: string | null;
  points: number | null;
  /** Best-effort. false when the source doesn't tell us. */
  submitted: boolean;
  /** Original payload, kept for debugging. Not used downstream. */
  raw?: unknown;
}

export interface Connector {
  name: SourceName;
  /** True when the env vars this connector needs are present. */
  isConfigured(): boolean;
  fetchAssignments(): Promise<Assignment[]>;
}

export function makeId(source: SourceName, localId: string | number): string {
  return `${source}:${localId}`;
}
