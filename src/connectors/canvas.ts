import { config } from "../config.js";
import { classify } from "../core/classify.js";
import { fetchIcsAssignments } from "./icsFeed.js";
import { type Assignment, type Connector, makeId } from "./types.js";

/**
 * Canvas connector.
 *
 * Primary path: the official REST API with a personal access token.
 *   Docs: https://canvas.instructure.com/doc/api/
 *   Token: Canvas -> Account -> Settings -> "+ New Access Token"
 *
 * Fallback: a per-user iCal "Calendar Feed" URL (Canvas -> Calendar -> Calendar Feed),
 * used automatically when CANVAS_TOKEN is missing but CANVAS_ICS_URL is set.
 */
export const canvasConnector: Connector = {
  name: "canvas",

  isConfigured() {
    const c = config.canvas;
    return Boolean((c.baseUrl && c.token) || c.icsUrl);
  },

  async fetchAssignments() {
    const c = config.canvas;
    if (c.baseUrl && c.token) return fetchViaApi(c.baseUrl, c.token);
    if (c.icsUrl) return fetchIcsAssignments("canvas", c.icsUrl);
    return [];
  },
};

interface CanvasCourse {
  id: number;
  name: string;
}

interface CanvasAssignment {
  id: number;
  name: string;
  due_at: string | null;
  html_url: string;
  points_possible: number | null;
  submission?: { workflow_state?: string; submitted_at?: string | null };
}

async function fetchViaApi(baseUrl: string, token: string): Promise<Assignment[]> {
  const api = new CanvasApi(baseUrl, token);

  const courses = await api.paginated<CanvasCourse>(
    "/api/v1/courses",
    { enrollment_state: "active", per_page: "100" },
  );

  const perCourse = await Promise.all(
    courses.map(async (course) => {
      const items = await api.paginated<CanvasAssignment>(
        `/api/v1/courses/${course.id}/assignments`,
        { per_page: "100", "include[]": "submission", order_by: "due_at" },
      );
      return items.map<Assignment>((a) => ({
        id: makeId("canvas", a.id),
        source: "canvas",
        course: course.name ?? `Course ${course.id}`,
        title: a.name,
        kind: classify(a.name),
        dueAt: a.due_at,
        allDay: false,
        url: a.html_url ?? null,
        points: a.points_possible ?? null,
        submitted:
          a.submission?.workflow_state != null &&
          a.submission.workflow_state !== "unsubmitted",
        raw: a,
      }));
    }),
  );

  return perCourse.flat();
}

class CanvasApi {
  constructor(private baseUrl: string, private token: string) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  /** Follows RFC 5988 Link headers until there are no more pages. */
  async paginated<T>(path: string, query: Record<string, string>): Promise<T[]> {
    let url: string | null = `${this.baseUrl}${path}?${new URLSearchParams(query)}`;
    const out: T[] = [];

    while (url) {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${this.token}` },
      });
      if (!res.ok) {
        throw new Error(`Canvas ${res.status} ${res.statusText} for ${url}`);
      }
      out.push(...((await res.json()) as T[]));
      url = nextLink(res.headers.get("link"));
    }
    return out;
  }
}

function nextLink(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const m = part.match(/<([^>]+)>\s*;\s*rel="next"/);
    if (m) return m[1] ?? null;
  }
  return null;
}
