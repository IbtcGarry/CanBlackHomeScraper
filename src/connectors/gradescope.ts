import { config } from "../config.js";
import { classify } from "../core/classify.js";
import { withSession } from "../core/browser.js";
import { type Assignment, type Connector, makeId } from "./types.js";

/**
 * Gradescope connector. Gradescope has no public API, so this scrapes the
 * logged-in site with Playwright.
 *
 * Flow:
 *   1. Sign in (email+password, or by hand once if you use school SSO).
 *   2. Read the dashboard (gradescope.com/account) for the list of courses.
 *   3. Open each course and read its assignments table.
 *
 * ==== TO MAKE THIS REAL I need (see docs/INFO-NEEDED.md): ====
 *   - Whether you log in with email+password or "School Credentials" / Canvas.
 *   - Saved HTML of (a) your dashboard and (b) one course page, so the
 *     selectors marked TODO below can be pinned to the real markup.
 *
 * The selectors here match Gradescope's markup as of early 2026 and are a
 * starting point, not a guarantee.
 */
export const gradescopeConnector: Connector = {
  name: "gradescope",

  isConfigured() {
    const g = config.gradescope;
    return Boolean((g.email && g.password) || g.sso);
  },

  async fetchAssignments() {
    return withSession("gradescope", async (page) => {
      // --- login ---------------------------------------------------------------
      await page.goto("https://www.gradescope.com/login");

      const needsLogin = await page.locator("input[name='session[email]']").count();
      if (needsLogin && config.gradescope.email && config.gradescope.password) {
        await page.fill("input[name='session[email]']", config.gradescope.email);
        await page.fill("input[name='session[password]']", config.gradescope.password);
        await page.click("input[type='submit'][value='Log In'], button[type='submit']");
        await page.waitForLoadState("networkidle");
      } else if (needsLogin) {
        // SSO: first run opens a visible window (see core/browser.ts) — sign in there.
        await page.waitForURL("**/account", { timeout: 120_000 });
      }

      // --- dashboard: collect courses ---------------------------------------------
      await page.goto("https://www.gradescope.com/account");
      // TODO: confirm against saved dashboard HTML.
      const courseLinks = await page
        .locator("a.courseBox--wrapper, a[href^='/courses/']")
        .evaluateAll((els) =>
          els
            .map((el) => {
              const a = el as HTMLAnchorElement;
              const name =
                a.querySelector(".courseBox--shortname")?.textContent?.trim() ||
                a.textContent?.trim() ||
                "";
              return { href: a.href, name };
            })
            .filter((c) => /\/courses\/\d+/.test(c.href)),
        );

      const seen = new Set<string>();
      const courses = courseLinks.filter((c) => {
        const id = c.href.match(/\/courses\/(\d+)/)?.[1] ?? c.href;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });

      // --- each course: read assignments ----------------------------------------
      const out: Assignment[] = [];
      for (const course of courses) {
        await page.goto(course.href);
        // TODO: confirm against saved course-page HTML.
        const rows = await page
          .locator("#assignments-student-table tbody tr, table tbody tr")
          .evaluateAll((trs) =>
            trs.map((tr) => {
              const q = (sel: string) => tr.querySelector(sel)?.textContent?.trim() ?? "";
              const link = tr.querySelector("a") as HTMLAnchorElement | null;
              return {
                title: q("th, td:first-child a, td:first-child"),
                status: q(".submissionStatus, td:nth-child(2)"),
                // Gradescope puts the real datetime in a <time datetime> or a
                // "progressBar" aria-label; grab both and let the parser sort it.
                due:
                  (tr.querySelector("time") as HTMLTimeElement | null)?.dateTime ||
                  tr.querySelector("[aria-label*='Due']")?.getAttribute("aria-label") ||
                  q(".submissionTimeChart--dueDate, td:last-child"),
                href: link?.href ?? null,
              };
            }),
          );

        for (const [i, r] of rows.entries()) {
          if (!r.title) continue;
          out.push({
            id: makeId("gradescope", `${course.href.match(/\/courses\/(\d+)/)?.[1]}-${i}`),
            source: "gradescope",
            course: course.name || "Gradescope",
            title: r.title,
            kind: classify(r.title),
            dueAt: normaliseDate(r.due),
            allDay: false,
            url: r.href,
            points: null,
            submitted: /submitted|graded|complete/i.test(r.status),
            raw: r,
          });
        }
      }
      return out;
    });
  },
};

/** Gradescope shows dates as ISO (in <time>) or "Nov 14 at 11:00PM". */
function normaliseDate(v: string): string | null {
  if (!v) return null;
  const direct = new Date(v);
  if (!Number.isNaN(direct.getTime())) return direct.toISOString();

  const m = v.match(/([A-Z][a-z]{2})\s+(\d{1,2})(?:\s+at\s+(\d{1,2}):(\d{2})\s*(AM|PM))?/i);
  if (!m) return null;
  const [, mon, day, hh, mm, ap] = m;
  const year = new Date().getFullYear();
  let hour = hh ? Number(hh) % 12 : 23;
  if (ap?.toUpperCase() === "PM") hour += 12;
  const d = new Date(`${mon} ${day}, ${year} ${hour}:${mm ?? "59"}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
