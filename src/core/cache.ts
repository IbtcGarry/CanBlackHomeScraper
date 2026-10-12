import {
  collectAssignments,
  type CollectProgress,
  type CollectResult,
} from "./collect";
import { currentContext } from "./context";

/**
 * Tiny in-process TTL cache so the web UI doesn't re-scrape every feed on every
 * page interaction. One entry per visitor (src/core/context.ts), refreshed on
 * demand or after `TTL_MS` — never shared between visitors.
 *
 * `onProgress` hears each source finish. A caller that joins a sync already
 * running first gets the events so far replayed, then the rest live; a cache
 * hit has no progress to report.
 */
const TTL_MS = 60_000;

type Inflight = {
  promise: Promise<CollectResult>;
  events: CollectProgress[];
  listeners: Set<(event: CollectProgress) => void>;
};

const entries = new Map<string, { at: number; data: CollectResult }>();
const inflight = new Map<string, Inflight>();

export async function collectCached(
  force = false,
  onProgress?: (event: CollectProgress) => void,
): Promise<CollectResult> {
  const who = currentContext()?.userId ?? "local";
  const entry = entries.get(who);
  if (!force && entry && Date.now() - entry.at < TTL_MS) return entry.data;

  const running = inflight.get(who);
  if (!force && running) return follow(running, onProgress);

  const run: Inflight = { promise: Promise.resolve(null!), events: [], listeners: new Set() };
  run.promise = collectAssignments((event) => {
    run.events.push(event);
    for (const listener of run.listeners) listener(event);
  })
    .then((data) => {
      entries.set(who, { at: Date.now(), data });
      return data;
    })
    .finally(() => {
      if (inflight.get(who) === run) inflight.delete(who);
    });
  inflight.set(who, run);
  return follow(run, onProgress);
}

function follow(
  run: Inflight,
  onProgress?: (event: CollectProgress) => void,
): Promise<CollectResult> {
  if (!onProgress) return run.promise;
  for (const event of run.events) onProgress(event);
  run.listeners.add(onProgress);
  return run.promise.finally(() => run.listeners.delete(onProgress));
}
