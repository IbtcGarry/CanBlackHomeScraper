import { config } from "../config.js";
import { classify } from "../core/classify.js";
import { fetchIcsAssignments } from "./icsFeed.js";
import { withSession } from "../core/browser.js";
import { type Assignment, type Connector, makeId } from "./types.js";

/**
 * Blackboard connector.
 *
 * Primary path: BLACKBOARD_ICS_URL — Blackboard -> Calendar -> "Get External
 * Calendar Link". No login, no scraping, works for Learn Ultra and Original.
 *
 * Fallback path (scrape): only needed if your institution hides the calendar
 * link. Blackboard's official REST API exists but requires the school to
 * register an application, so students usually can't use it.
 *
 * ==== TO FINISH THE SCRAPE PATH I need (see docs/INFO-NEEDED.md): ====
 *   1. Whether login is on the Blackboard page or via school SSO + 2FA.
 *   2. "Learn Ultra" or "Original".
 *   3. Saved HTML of your "Due Dates" / course list page so the selectors below
 *      can be made real.
 */
export const blackboardConnector: Connector = {
  name: "blackboard",

  isConfigured() {
    const b = config.blackboard;
    return Boolean(b.icsUrl || (b.baseUrl && b.username && b.password));
  },

  async fetchAssignments() {
    const b = config.blackboard;
    if (b.icsUrl) return fetchIcsAssignments("blackboard", b.icsUrl);
    if (b.baseUrl && b.username && b.password) return scrape(b.baseUrl);
    return [];
  },
};

async function scrape(baseUrl: string): Promise<Assignment[]> {
  return withSession("blackboard", async (page) => {
    // --- login -------------------------------------------------------------
    await page.goto(new URL("/", baseUrl).href);

    if (await page.locator("#user_id").count()) {
      // Original-style local login form. TODO: confirm selectors from saved HTML.
      await page.fill("#user_id", config.blackboard.username!);
      await page.fill("#password", config.blackboard.password!);
      await page.click("#entry-login, input[type=submit]");
      await page.waitForLoadState("networkidle");
    } else {
      // Redirected to SSO. A scripted password login usually can't clear 2FA.
      // withSession() will have opened a visible browser on first run so you can
      // sign in by hand once; the session is then reused.
      await page.waitForURL((u) => u.href.includes(baseUrl), { timeout: 120_000 });
    }

    // --- read due dates --------------------------------------------------------
    // Learn Ultra exposes a JSON calendar endpoint; this is the least brittle route.
    // Range: now .. now + LOOKAHEAD_DAYS.
    const start = new Date();
    const end = new Date(Date.now() + config.lookaheadDays * 864e5);
    const api = new URL("/learn/api/public/v1/calendars/items", baseUrl);
    api.searchParams.set("since", start.toISOString());
    api.searchParams.set("until", end.toISOString());

    const resp = await page.request.get(api.href).catch(() => null);
    if (resp?.ok()) {
      const body = (await resp.json()) as { results?: BbCalItem[] };
      return (body.results ?? [])
        .filter((it) => it.type === "GradebookColumn" || it.type === "OfficeHours" || it.end)
        .map<Assignment>((it) => ({
          id: makeId("blackboard", it.id ?? it.calendarId ?? Math.random().toString(36)),
          source: "blackboard",
          course: it.calendarName ?? "Blackboard",
          title: it.title ?? "(untitled)",
          kind: classify(it.title),
          dueAt: it.end ?? it.start ?? null,
          allDay: false,
          url: null,
          points: null,
          submitted: false,
          raw: it,
        }));
    }

    // TODO: DOM fallback. Fill in from your saved "Due Dates" page HTML.
    //   const rows = await page.locator("SELECTOR_FOR_EACH_DUE_ROW").all();
    //   for (const row of rows) { ...extract title / course / date... }
    console.warn(
      "[blackboard] calendar API not reachable and no DOM scraper yet — " +
        "add BLACKBOARD_ICS_URL, or send a saved copy of the Due Dates page.",
    );
    return [];
  });
}

interface BbCalItem {
  id?: string;
  calendarId?: string;
  calendarName?: string;
  title?: string;
  type?: string;
  start?: string;
  end?: string;
}
