import type { Page } from "playwright";
import { config } from "../config";
import { classify } from "../core/classify";
import { withSession } from "../core/browser";
import { type Assignment, type Connector, makeId } from "./types";

/**
 * Gradescope connector. Gradescope has no public API, so this scrapes the
 * logged-in site with Playwright.
 *
 * Two supported sign-in methods (set one in .env):
 *
 *   A) Email + password    GRADESCOPE_EMAIL + GRADESCOPE_PASSWORD
 *        Scripted login on gradescope.com/login. Runs headless.
 *
 *   B) School SSO           GRADESCOPE_SSO=true
 *        Gradescope -> "School Credentials" -> your university's login (+ 2FA).
 *        First run opens a real browser window so you complete it by hand; the
 *        session is saved to .auth/gradescope.json and reused on later runs.
 *        If the saved session ever expires, run:  npm run due -- --relogin
 *        (or set HEADFUL=true) to get the window back.
 *
 * Then: read the dashboard for courses, open each course, read its table.
 * Selectors match Gradescope's markup as of early 2026 — adjust if it drifts.
 */
export const gradescopeConnector: Connector = {
  name: "gradescope",

  isConfigured() {
    const g = config.gradescope;
    return Boolean((g.email && g.password) || g.sso);
  },

  async fetchAssignments() {
    // Shared with Canvas/Blackboard when they're also SSO-configured — see
    // src/core/browser.ts and `npm run login`. Email/password login is a
    // Gradescope-only account, so it keeps its own isolated session instead.
    const sessionKey = config.gradescope.sso ? "uic-sso" : "gradescope";
    return withSession("gradescope", async (page) => {
      await login(page);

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
    }, { sessionKey });
  },
};

const ACCOUNT_URL = "https://www.gradescope.com/account";
const LOGIN_URL = "https://www.gradescope.com/login";
const EMAIL_SELECTOR = "input[name='session[email]']";

/** Sign in with whichever method .env configures; no-op if already signed in. */
async function login(page: Page): Promise<void> {
  await page.goto(ACCOUNT_URL, { waitUntil: "domcontentloaded" });
  if (await isSignedIn(page)) return;

  const g = config.gradescope;

  if (g.email && g.password) {
    await page.goto(LOGIN_URL, { waitUntil: "domcontentloaded" });
    await page.fill(EMAIL_SELECTOR, g.email);
    await page.fill("input[name='session[password]']", g.password);
    await Promise.all([
      page.waitForLoadState("networkidle"),
      page.click("button[type='submit'], input[type='submit'][value='Log In']"),
    ]);
    if (!(await isSignedIn(page))) {
      const msg = (await page.locator(".alert-error, .flash--error").first().textContent().catch(() => null))?.trim();
      throw new Error(`email/password login failed${msg ? ` — "${msg}"` : " — check GRADESCOPE_EMAIL / GRADESCOPE_PASSWORD"}`);
    }
    return;
  }

  if (g.sso) {
    // Hand the browser to the user: click "School Credentials", then they pick
    // their university and complete SSO + 2FA. We just wait for the dashboard.
    await page.goto(LOGIN_URL, { waitUntil: "domcontentloaded" });
    const ssoLink = page.locator(
      "a:has-text('School Credentials'), a:has-text('university credentials'), a:has-text('log in with your school')",
    ).first();
    if (await ssoLink.count()) await ssoLink.click().catch(() => {});
    console.log(
      "\n[gradescope] Complete your school sign-in (and 2FA) in the browser window. " +
        "Waiting up to 5 minutes...\n",
    );
    await page.waitForURL("**/account**", { timeout: 300_000 });
    if (!(await isSignedIn(page))) {
      throw new Error("SSO sign-in did not complete");
    }
    return;
  }

  throw new Error(
    "Gradescope not configured — set GRADESCOPE_EMAIL + GRADESCOPE_PASSWORD, or GRADESCOPE_SSO=true",
  );
}

async function isSignedIn(page: Page): Promise<boolean> {
  if (/\/(login|auth)/.test(page.url())) return false;
  return (await page.locator(EMAIL_SELECTOR).count()) === 0;
}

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
