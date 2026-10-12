import type { Page } from "playwright";
import { config } from "../config";
import { classify } from "../core/classify";
import { fetchIcsAssignments } from "./icsFeed";
import { waitForManualSignIn, withSession } from "../core/browser";
import { type Assignment, type Connector, makeId } from "./types";

/**
 * Canvas connector. Three ways to get data, tried in order of richness:
 *
 *   1. Personal access token (Canvas -> Account -> Settings -> "+ New Access
 *      Token"). Hits the official REST API directly. Best, but some schools
 *      disable tokens for students.
 *
 *   2. Browser login, no token needed (CANVAS_SSO=true, or CANVAS_USERNAME +
 *      CANVAS_PASSWORD). Playwright signs in once (session reused after
 *      that — see src/core/browser.ts), then calls the SAME REST API Canvas's
 *      own web app uses, authenticated by the logged-in session cookie
 *      instead of a token. Same data richness as #1 (points, submission
 *      state) — just no token required.
 *
 *   3. Calendar feed (CANVAS_ICS_URL, Canvas -> Calendar -> "Calendar Feed").
 *      No login at all, but an .ics feed only has a title + due date — no
 *      points, no submission status. Last resort.
 */
export const canvasConnector: Connector = {
  name: "canvas",

  isConfigured() {
    const c = config.canvas;
    return Boolean(
      (c.baseUrl && c.token) ||
        (c.baseUrl && (c.sso || (c.username && c.password))) ||
        c.icsUrl,
    );
  },

  async fetchAssignments() {
    const c = config.canvas;
    if (c.baseUrl && c.token) return fetchViaApi(c.baseUrl, c.token);
    if (c.baseUrl && (c.sso || (c.username && c.password))) {
      try {
        return await scrapeViaBrowser(c.baseUrl);
      } catch (err) {
        // Still show due dates (without points/submission state) from the
        // calendar feed rather than nothing.
        if (!c.icsUrl) throw err;
        console.warn(`[canvas] ${(err as Error).message} — using the calendar feed instead`);
      }
    }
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

/** Normalised response shape so paginate() doesn't care whether the request
 *  came from plain fetch() (token path) or a Playwright page (session path). */
interface ApiResponse {
  ok: boolean;
  status: number;
  statusText: string;
  linkHeader: string | null;
  json<T>(): Promise<T>;
}

interface ApiClient {
  get(url: string): Promise<ApiResponse>;
}

class TokenApiClient implements ApiClient {
  constructor(private token: string) {}
  async get(url: string): Promise<ApiResponse> {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${this.token}` } });
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      linkHeader: res.headers.get("link"),
      json: <T>() => res.json() as Promise<T>,
    };
  }
}

/** Authenticates with the Playwright browser context's session cookie — no
 *  Authorization header. This is exactly what Canvas's own React frontend
 *  does when it calls /api/v1/... from the logged-in page. */
class SessionApiClient implements ApiClient {
  constructor(private page: Page) {}
  async get(url: string): Promise<ApiResponse> {
    const res = await this.page.request.get(url, {
      headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
    });
    return {
      ok: res.ok(),
      status: res.status(),
      statusText: res.statusText(),
      linkHeader: res.headers()["link"] ?? null,
      json: <T>() => res.json() as Promise<T>,
    };
  }
}

async function paginated<T>(
  client: ApiClient,
  base: string,
  path: string,
  query: Record<string, string>,
): Promise<T[]> {
  let url: string | null = `${base}${path}?${new URLSearchParams(query)}`;
  const out: T[] = [];

  while (url) {
    const res = await client.get(url);
    if (!res.ok) {
      throw new Error(`Canvas ${res.status} ${res.statusText} for ${url}`);
    }
    out.push(...(await res.json<T[]>()));
    url = nextLink(res.linkHeader);
  }
  return out;
}

async function collectAssignments(client: ApiClient, baseUrl: string): Promise<Assignment[]> {
  const base = baseUrl.replace(/\/$/, "");

  const courses = await paginated<CanvasCourse>(client, base, "/api/v1/courses", {
    enrollment_state: "active",
    per_page: "100",
  });

  const perCourse = await Promise.all(
    courses.map(async (course) => {
      const items = await paginated<CanvasAssignment>(
        client,
        base,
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

async function fetchViaApi(baseUrl: string, token: string): Promise<Assignment[]> {
  return collectAssignments(new TokenApiClient(token), baseUrl);
}

async function scrapeViaBrowser(baseUrl: string): Promise<Assignment[]> {
  // Shared with Blackboard/Gradescope when they're also SSO-configured — see
  // src/core/browser.ts and `npm run login`. Username/password login is a
  // Canvas-only account, so it keeps its own isolated session instead.
  const sessionKey = config.canvas.sso ? "uic-sso" : "canvas";
  return withSession(
    "canvas",
    async (page) => {
      await login(page, baseUrl);
      return collectAssignments(new SessionApiClient(page), baseUrl);
    },
    { sessionKey },
  );
}

/** Signs in with whichever method .env configures; no-op if already signed in. */
async function login(page: Page, baseUrl: string): Promise<void> {
  const origin = new URL(baseUrl).origin;
  // "/login" (not "/login/canvas") — the general redirector that sends you to
  // whichever auth provider the school actually has configured. Going straight
  // to "/login/canvas" forces Canvas's local-password page, which doesn't work
  // (and offers no way out) for SSO-only schools.
  await page.goto(new URL("/login", baseUrl).href, { waitUntil: "domcontentloaded" }).catch(() => {});

  if (isSignedIn(page, origin)) return;

  const c = config.canvas;
  const usernameField = page.locator("#pseudonym_session_unique_id");

  if (c.username && c.password && (await usernameField.count())) {
    // Local Canvas login form (school hasn't turned on SSO-only).
    await usernameField.fill(c.username);
    await page.fill("#pseudonym_session_password", c.password);
    await Promise.all([
      page.waitForLoadState("networkidle").catch(() => {}),
      page.click("button[type='submit'], input[type='submit']"),
    ]);
    if (!isSignedIn(page, origin)) {
      const msg = (
        await page.locator("#flash_message_holder .ic-flash-error, .ic-flash-error").first().textContent().catch(() => null)
      )?.trim();
      throw new Error(
        `Canvas login failed${msg ? ` — "${msg}"` : " — check CANVAS_USERNAME / CANVAS_PASSWORD"}`,
      );
    }
    return;
  }

  // Canvas may show a splash page with a "Log in with <School>" button rather
  // than redirecting straight to SSO — click through it if present.
  const ssoLink = page
    .locator(
      "a:has-text('NetID'), a:has-text('Single Sign'), a:has-text('Log in with'), " +
        "a:has-text('Institution'), a[href*='saml'], a[href*='shibboleth']",
    )
    .first();
  if (await ssoLink.count()) await ssoLink.click().catch(() => {});

  // Redirected to a school SSO page (Shibboleth / Okta / Microsoft / Duo, etc).
  // withSession() opens a VISIBLE browser the first time (no saved session yet),
  // so sign in there by hand — including 2FA — then leave it; the session is
  // saved for next time.
  await waitForManualSignIn(page, "canvas", (timeout) =>
    page.waitForURL((u) => u.origin === origin && !/\/login/.test(u.pathname), { timeout }),
  );
  if (!isSignedIn(page, origin)) {
    throw new Error("Canvas sign-in did not complete");
  }
}

function isSignedIn(page: Page, origin: string): boolean {
  const u = new URL(page.url());
  return u.origin === origin && !/\/login/.test(u.pathname);
}

function nextLink(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const m = part.match(/<([^>]+)>\s*;\s*rel="next"/);
    if (m) return m[1] ?? null;
  }
  return null;
}
