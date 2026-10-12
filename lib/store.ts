import { kvGet, kvSet } from "@/src/core/kv";

/**
 * Per-assignment completion state — "the student ticked this off".
 *
 * Single-user, keyed by the assignment's stable id (e.g.
 * "canvas:event-assignment-409662"). Stored under "completion" in
 * src/core/kv.ts: `.data/completion.json` locally, Supabase when hosted.
 */

export interface DoneRecord {
  done: true;
  at: string;
}
export type Completion = Record<string, DoneRecord>;

export async function readCompletion(): Promise<Completion> {
  try {
    const parsed = await kvGet<unknown>("completion");
    return isCompletion(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function setCompletion(id: string, done: boolean): Promise<Completion> {
  const state = await readCompletion();
  if (done) state[id] = { done: true, at: new Date().toISOString() };
  else delete state[id];

  await kvSet("completion", state);
  return state;
}

function isCompletion(v: unknown): v is Completion {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
