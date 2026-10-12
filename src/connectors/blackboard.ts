import { config } from "../config";
import { classify } from "../core/classify";
import { fetchIcsAssignments } from "./icsFeed";
import { waitForManualSignIn, withSession } from "../core/browser";
import { type Assignment, type Connector, makeId } from "./types";

/**
 * Blackboard connector.
 *
 * Preferred, no login at all: BLACKBOARD_ICS_URL (Blackboard -> Calendar ->
 * "Get External Calendar Link"). If your institution hides that link, or you
 * want richer data, log in with a headless browser instead — same idea as
 * Canvas and Gradescope, and if BLACKBOARD_SSO is set it can SHARE the same
 * saved session as them (see src/core/browser.ts, `npm run login`): one sign-in
 * with your school's Microsoft/Shibboleth SSO covers all three.
 */
export const blackboardConnector: Connector = {
  name: "blackboard",

  isConfigured() {
    const b = config.blackboard;
    return Boolean(
      b.icsUrl || (b.baseUrl && (b.sso || (b.username && b.password))),
    );
  },

  async fetchAssignments() {
    const b = config.blackboard;
    if (b.baseUrl && (b.sso || (b.username && b.password))) {
      try {
        return await scrape(b.baseUrl);
      } catch (err) {
        if (!b.icsUrl) throw err;
        console.warn(`[blackboard] ${(err as Error).message} — using the calendar feed instead`);
      }
    }
    if (b.icsUrl) return fetchIcsAssignments("blackboard", b.icsUrl);
    return [];
  },
};

async function scrape(baseUrl: string): Promise<Assignment[]> {
  const sessionKey = config.blackboard.sso ? "uic-sso" : "blackboard";
  return withSession(
    "blackboard",
    async (page) => {
      // --- login -------------------------------------------------------------
      await page.goto(new URL("/", baseUrl).href);

      // UIC's login page keeps a local form (#user_id) in the markup but
      // hidden behind SSO; only type into it when it's actually showing and
      // there's a local password to use, or it waits out a 30s timeout.
      const b = config.blackboard;
      const localForm = page.locator("#user_id");
      if (b.username && b.password && (await localForm.isVisible().catch(() => false))) {
        // Original-style local login form. TODO: confirm selectors from saved HTML.
        await page.fill("#user_id", b.username);
        await page.fill("#password", b.password);
        await page.click("#entry-login, input[type=submit]");
        await page.waitForLoadState("networkidle");
      } else {
        // Redirected to SSO. Click through a splash "Log in with <School>" page
        // if there is one, then hand off to the visible browser window for the
        // user to complete sign-in (and 2FA) by hand on first run.
        const ssoLink = page
          .locator(
            "a:has-text('NetID'), a:has-text('Single Sign'), a:has-text('Log in with'), " +
              "a:has-text('Institution'), a[href*='saml'], a[href*='shibboleth']",
          )
          .first();
        // Only when it's showing: a click on a hidden link waits out a 30s timeout.
        if (await ssoLink.isVisible().catch(() => false)) {
          await ssoLink.click({ timeout: 5_000 }).catch(() => {});
        }

        await waitForManualSignIn(page, "blackboard", (timeout) =>
          page.waitForURL((u) => u.href.includes(baseUrl), { timeout }),
        );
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
    },
    { sessionKey },
  );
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
