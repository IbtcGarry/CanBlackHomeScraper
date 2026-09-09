import { NextResponse } from "next/server";
import { setCompletion } from "@/lib/store";

export const dynamic = "force-dynamic";

/** POST { id: string, done: boolean } — tick / untick one assignment. */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }

  const { id, done } = (body ?? {}) as { id?: unknown; done?: unknown };
  if (typeof id !== "string" || !id) {
    return NextResponse.json({ error: "id (string) required" }, { status: 400 });
  }

  const state = await setCompletion(id, Boolean(done));
  return NextResponse.json({ ok: true, done: Boolean(state[id]) });
}
