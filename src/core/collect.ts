import { config } from "../config";
import { connectors } from "../connectors/index";
import { aggregate } from "./aggregate";
import type { Assignment } from "../connectors/types";

export interface SourceReport {
  name: string;
  count: number;
  error?: string;
}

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
export async function collectAssignments(): Promise<CollectResult> {
  const configured = connectors.filter((c) => c.isConfigured());
  const sources: SourceReport[] = [];

  const lists = await Promise.all(
    configured.map(async (c) => {
      try {
        const items = await c.fetchAssignments();
        sources.push({ name: c.name, count: items.length });
        return items;
      } catch (err) {
        sources.push({ name: c.name, count: 0, error: (err as Error).message });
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
