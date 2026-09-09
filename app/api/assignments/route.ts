import { NextResponse } from "next/server";
import { config } from "@/src/config";
import { collectCached } from "@/src/core/cache";
import { readCompletion } from "@/lib/store";
import type { AssignmentDTO, AssignmentsResponse } from "@/app/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<NextResponse<AssignmentsResponse>> {
  const force = new URL(req.url).searchParams.has("fresh");

  const [{ assignments, sources, collectedAt }, done] = await Promise.all([
    collectCached(force),
    readCompletion(),
  ]);

  const dto: AssignmentDTO[] = assignments.map((a) => ({
    id: a.id,
    source: a.source,
    course: a.course,
    title: a.title,
    kind: a.kind,
    dueAt: a.dueAt,
    allDay: a.allDay,
    url: a.url,
    submitted: a.submitted,
    done: Boolean(done[a.id]),
  }));

  return NextResponse.json({
    timezone: config.timezone,
    collectedAt,
    sources,
    assignments: dto,
  });
}
