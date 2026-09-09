import { collectAssignments, type CollectResult } from "./collect";

/**
 * Tiny in-process TTL cache so the web UI doesn't re-scrape every feed on every
 * page interaction. One entry, refreshed on demand or after `TTL_MS`.
 */
const TTL_MS = 60_000;

let entry: { at: number; data: CollectResult } | null = null;
let inflight: Promise<CollectResult> | null = null;

export async function collectCached(force = false): Promise<CollectResult> {
  if (!force && entry && Date.now() - entry.at < TTL_MS) return entry.data;
  if (!force && inflight) return inflight;

  inflight = collectAssignments()
    .then((data) => {
      entry = { at: Date.now(), data };
      return data;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

export function cacheAgeMs(): number | null {
  return entry ? Date.now() - entry.at : null;
}
