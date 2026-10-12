import { NextResponse } from "next/server";
import { asVisitor } from "@/lib/visitor";
import { config } from "@/src/config";
import { collectCached } from "@/src/core/cache";
import type { CollectResult } from "@/src/core/collect";
import { readCompletion, type Completion } from "@/lib/store";
import type {
  AssignmentDTO,
  AssignmentsResponse,
  AssignmentsStreamEvent,
} from "@/app/lib/types";

export const dynamic = "force-dynamic";
// A full sync of every source can take a while (one request per course).
export const maxDuration = 60;

function toResponse(
  { assignments, sources, collectedAt }: CollectResult,
  done: Completion,
): AssignmentsResponse {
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
  return { timezone: config.timezone, collectedAt, sources, assignments: dto };
}

async function handleGET(req: Request): Promise<NextResponse<AssignmentsResponse>> {
  const force = new URL(req.url).searchParams.has("fresh");
  const [result, done] = await Promise.all([collectCached(force), readCompletion()]);
  return NextResponse.json(toResponse(result, done));
}

/**
 * Same data as handleGET, streamed as newline-delimited JSON so the loading
 * screen can show progress: a "start" line naming the sources being checked,
 * a "source" line as each one finishes, then a "result" line with the full
 * response (or an "error" line). A cache hit sends just the "result" line.
 */
function handleStream(req: Request): Response {
  const force = new URL(req.url).searchParams.has("fresh");
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (line: AssignmentsStreamEvent) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      try {
        const [result, done] = await Promise.all([
          collectCached(force, (event) => send(event)),
          readCompletion(),
        ]);
        send({ type: "result", data: toResponse(result, done) });
      } catch (err) {
        send({ type: "error", message: (err as Error).message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, {
    headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" },
  });
}

export function GET(req: Request) {
  if (new URL(req.url).searchParams.has("stream")) {
    // Built inside the visitor's context so the stream's work runs as them.
    return asVisitor(req, async () => handleStream(req));
  }
  return asVisitor(req, () => handleGET(req));
}
