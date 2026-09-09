import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Per-assignment completion state — "the student ticked this off".
 *
 * Single-user, file-backed: `.data/completion.json`, keyed by the assignment's
 * stable id (e.g. "canvas:event-assignment-409662"). When this grows into a
 * multi-user hosted app, swap this module for a real database (see docs/SECURITY.md).
 */
const FILE = ".data/completion.json";

export interface DoneRecord {
  done: true;
  at: string;
}
export type Completion = Record<string, DoneRecord>;

export async function readCompletion(): Promise<Completion> {
  try {
    const raw = await readFile(FILE, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return isCompletion(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function setCompletion(id: string, done: boolean): Promise<Completion> {
  const state = await readCompletion();
  if (done) state[id] = { done: true, at: new Date().toISOString() };
  else delete state[id];

  await mkdir(dirname(FILE), { recursive: true });
  await writeFile(FILE, JSON.stringify(state, null, 2), "utf8");
  return state;
}

function isCompletion(v: unknown): v is Completion {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
