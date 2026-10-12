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

/** One line of /api/assignments?stream=1 (newline-delimited JSON). */
export type AssignmentsStreamEvent =
  | { type: "start"; sources: string[] }
  | { type: "source"; report: AssignmentsResponse["sources"][number] }
  | { type: "result"; data: AssignmentsResponse }
  | { type: "error"; message: string };

export const KIND_META: Record<
  AssignmentKind,
  { label: string; short: string; color: string }
> = {
  exam: { label: "Must study", short: "STUDY", color: "var(--kind-exam)" },
  assignment: { label: "Assignments", short: "DO", color: "var(--kind-assignment)" },
  prep: { label: "Prep & reading", short: "PREP", color: "var(--kind-prep)" },
};

/** One source's row on the Connections screen, from /api/session. */
export interface ConnectionDTO {
  name: SourceName;
  label: string;
  host: string | null;
  /** How it's connected now; null = not set up yet. */
  method: "sso" | "token" | "password" | "feed" | null;
  /** "browser" = school sign-in in a Chrome window (local only); "form" =
   *  paste a token / feed link, or a Gradescope email + password. */
  connectWith: "browser" | "form";
  status: "connected" | "disconnected" | "connecting";
  /** Disconnected on purpose (vs. never signed in, or the sign-in expired). */
  turnedOff: boolean;
  /** Why the last connect or check failed, if it did. */
  error: string | null;
}

export interface SessionResponse {
  connections: ConnectionDTO[];
  /** A Chrome sign-in window is open for this source. */
  connecting: SourceName | null;
  /** Running on Vercel (no Chrome sign-in available). */
  hosted: boolean;
}
