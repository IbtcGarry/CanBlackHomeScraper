import { NextResponse } from "next/server";
import { asVisitor } from "@/lib/visitor";
import { setCompletion } from "@/lib/store";

export const dynamic = "force-dynamic";

/** POST { id: string, done: boolean } — tick / untick one assignment. */
async function handlePOST(req: Request) {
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

export function POST(req: Request) {
  return asVisitor(req, () => handlePOST(req));
}
