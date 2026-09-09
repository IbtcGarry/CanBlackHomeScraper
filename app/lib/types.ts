import type { AssignmentKind, SourceName } from "@/src/connectors/types";

/** What the /api/assignments endpoint returns per item (lean, no `raw`). */
export interface AssignmentDTO {
  id: string;
  source: SourceName;
  course: string;
  title: string;
  kind: AssignmentKind;
  dueAt: string | null;
  allDay: boolean;
  url: string | null;
  submitted: boolean;
  done: boolean;
}

export interface AssignmentsResponse {
  timezone: string;
  collectedAt: string;
  sources: { name: string; count: number; error?: string }[];
  assignments: AssignmentDTO[];
}

export const KIND_META: Record<
  AssignmentKind,
  { label: string; short: string; color: string }
> = {
  exam: { label: "Must study", short: "STUDY", color: "var(--kind-exam)" },
  assignment: { label: "Assignments", short: "DO", color: "var(--kind-assignment)" },
  prep: { label: "Prep & reading", short: "PREP", color: "var(--kind-prep)" },
};
