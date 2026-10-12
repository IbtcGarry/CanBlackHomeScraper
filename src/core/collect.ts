import { config } from "../config";
import { connectors } from "../connectors/index";
import { aggregate } from "./aggregate";
import { disconnectedSources } from "./session";
import { applyStoredCredentials } from "./credentials";
import type { Assignment } from "../connectors/types";

export interface SourceReport {
  name: string;
  count: number;
  error?: string;
}

/** Progress while collecting: which sources are running, then each as it finishes. */
export type CollectProgress =
  | { type: "start"; sources: string[] }
  | { type: "source"; report: SourceReport };

export interface CollectResult {
  assignments: Assignment[];
  sources: SourceReport[];
  collectedAt: string;
}

/**
 * Run every configured connector, merge the results, and trim to the lookahead
 * window. A failing connector is reported but doesn't sink the others.
 * Shared by the CLI (`src/cli.ts`) and the web API (`app/api/assignments`).
 */
export async function collectAssignments(
  onProgress?: (event: CollectProgress) => void,
): Promise<CollectResult> {
  // Credentials saved through the Connections screen override .env.
  await applyStoredCredentials();
  // Skips sources switched off with "Disconnect" on the Connections screen.
  const off = await disconnectedSources();
  const configured = connectors.filter((c) => c.isConfigured() && !off.includes(c.name));
  const sources: SourceReport[] = [];
  onProgress?.({ type: "start", sources: configured.map((c) => c.name) });
  const report = (r: SourceReport) => {
    sources.push(r);
    onProgress?.({ type: "source", report: r });
  };

  const lists = await Promise.all(
    configured.map(async (c) => {
      try {
        const items = await c.fetchAssignments();
        report({ name: c.name, count: items.length });
        return items;
      } catch (err) {
        report({ name: c.name, count: 0, error: (err as Error).message });
        return [] as Assignment[];
      }
    }),
  );

  const horizon = Date.now() + config.lookaheadDays * 864e5;
  const assignments = aggregate(lists).filter(
    (a) => !a.dueAt || new Date(a.dueAt).getTime() <= horizon,
  );

  return { assignments, sources, collectedAt: new Date().toISOString() };
}
