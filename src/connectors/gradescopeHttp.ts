import { parse, type HTMLElement } from "node-html-parser";
import { config } from "../config";
import { classify } from "../core/classify";
import { decrypt, encrypt, kvGet, kvSet } from "../core/kv";
import { type Assignment, makeId } from "./types";

/**
 * Gradescope email + password sign-in and scraping over plain HTTP — no
 * browser, so it works on Vercel too. Signs in with the same form
 * gradescope.com/login posts, keeps the session cookies (encrypted, see
 * src/core/kv.ts) so it doesn't log in on every sync, then reads the same
 * pages the browser scraper did: the account dashboard for courses, then
 * each course's assignment table.
 *
 * School-SSO accounts can still use this: on gradescope.com, "Forgot your
 * password?" with your school email sets a Gradescope password.
 */

const BASE = "https://www.gradescope.com";
const SESSION_KEY = "gradescope-session";

/** A minimal cookie jar: name -> value. */
type Jar = Map<string, string>;

function absorb(jar: Jar, res: Response): void {
  for (const line of res.headers.getSetCookie()) {
    const pair = line.split(";")[0] ?? "";
    const eq = pair.indexOf("=");
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
}

const cookieHeader = (jar: Jar) => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");

async function get(jar: Jar, path: string): Promise<{ res: Response; body: string; url: URL }> {
  let url = new URL(path, BASE);
  // Follow redirects by hand so every hop's cookies land in the jar.
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(url, {
      headers: { Cookie: cookieHeader(jar), Accept: "text/html" },
      redirect: "manual",
      cache: "no-store",
    });
    absorb(jar, res);
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      url = new URL(next, url);
      continue;
    }
    return { res, body: await res.text(), url };
  }
  throw new Error("Gradescope redirected too many times");
}

const onLoginPage = (url: URL, body: string) =>
  /\/(login|auth)/.test(url.pathname) || body.includes('name="session[email]"');

async function login(email: string, password: string): Promise<Jar> {
  const jar: Jar = new Map();
  const page = await get(jar, "/login");
  const token = parse(page.body)
    .querySelector("input[name='authenticity_token']")
    ?.getAttribute("value");
  if (!token) throw new Error("Gradescope's sign-in page changed (no form token found)");

  const form = new URLSearchParams({
    utf8: "✓",
    authenticity_token: token,
    "session[email]": email,
    "session[password]": password,
    "session[remember_me]": "1",
    commit: "Log In",
    "session[remember_me_sso]": "0",
  });
  const res = await fetch(`${BASE}/login`, {
    method: "POST",
    headers: {
      Cookie: cookieHeader(jar),
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "text/html",
    },
    body: form,
    redirect: "manual",
    cache: "no-store",
  });
  absorb(jar, res);
  const to = res.headers.get("location");
  if (!(res.status >= 300 && res.status < 400 && to && !/\/login/.test(to))) {
    throw new Error("Gradescope rejected that email or password");
  }
  return jar;
}

async function savedJar(): Promise<Jar | null> {
  const stored = await kvGet<string>(SESSION_KEY);
  const plain = stored ? decrypt(stored) : null;
  if (!plain) return null;
  try {
    return new Map(JSON.parse(plain) as [string, string][]);
  } catch {
    return null;
  }
}

/** Signed-in cookie jar: the saved one if it still works, else a fresh login. */
async function session(email: string, password: string): Promise<{ jar: Jar; account: string }> {
  const saved = await savedJar();
  if (saved) {
    const page = await get(saved, "/account");
    if (!onLoginPage(page.url, page.body)) return { jar: saved, account: page.body };
  }
  const jar = await login(email, password);
  const page = await get(jar, "/account");
  if (onLoginPage(page.url, page.body)) throw new Error("Gradescope sign-in didn't stick");
  await kvSet(SESSION_KEY, encrypt(JSON.stringify([...jar])));
  return { jar, account: page.body };
}

/** Forgets the saved Gradescope session (on disconnect). */
export async function clearGradescopeSession(): Promise<void> {
  await kvSet(SESSION_KEY, null);
}

export async function fetchGradescopeHttp(
  email = config.gradescope.email!,
  password = config.gradescope.password!,
): Promise<Assignment[]> {
  const { jar, account } = await session(email, password);
  // Course pages are independent, so fetch them all at once.
  const perCourse = await Promise.all(
    parseCourses(account).map(async (course) => {
      const page = await get(jar, course.href);
      return parseCourse(page.body, course.id, course.name);
    }),
  );
  return perCourse.flat();
}

/** A course link on the Gradescope dashboard. */
export type GradescopeCourse = { id: string; name: string; href: string };

/**
 * The academic term a date falls in, written the way Gradescope's dashboard
 * headings are ("Fall 2026"): Jan–May Spring, Jun–Jul Summer, Aug–Dec Fall.
 */
export function currentTerm(now: Date = new Date()): string {
  const month = now.getMonth();
  const season = month <= 4 ? "Spring" : month <= 6 ? "Summer" : "Fall";
  return `${season} ${now.getFullYear()}`;
}

function courseLinks(root: HTMLElement): GradescopeCourse[] {
  const seen = new Set<string>();
  const out: GradescopeCourse[] = [];
  for (const a of root.querySelectorAll("a.courseBox--wrapper, a[href^='/courses/']")) {
    const href = a.getAttribute("href") ?? "";
    const id = href.match(/\/courses\/(\d+)/)?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = a.querySelector(".courseBox--shortname")?.text.trim() || a.text.trim();
    out.push({ id, name: name || "Gradescope", href: new URL(href, BASE).href });
  }
  return out;
}

/**
 * This term's courses from the account dashboard. The dashboard lists every
 * course ever taken, grouped under term headings (newest first), each
 * followed by that term's course boxes. Keeps the heading matching today's
 * term; if none matches (e.g. between terms), the newest one. Without any
 * term headings (markup changed), returns every course rather than none.
 */
export function parseCourses(html: string, now: Date = new Date()): GradescopeCourse[] {
  const doc = parse(html);
  const terms = doc
    .querySelectorAll(".courseList--term")
    .map((heading) => ({
      name: heading.text.trim().replace(/\s+/g, " "),
      courses: heading.nextElementSibling,
    }))
    .filter((t): t is { name: string; courses: HTMLElement } =>
      Boolean(t.courses?.classList.contains("courseList--coursesForTerm")),
    );
  if (terms.length === 0) return courseLinks(doc);

  const wanted = currentTerm(now).toLowerCase();
  const term = terms.find((t) => t.name.toLowerCase() === wanted) ?? terms[0]!;
  return courseLinks(term.courses);
}

export function parseCourse(html: string, courseId: string, courseName: string): Assignment[] {
  const doc = parse(html);
  let rows = doc.querySelectorAll("#assignments-student-table tbody tr");
  if (rows.length === 0) rows = doc.querySelectorAll("table tbody tr");

  const out: Assignment[] = [];
  rows.forEach((tr, i) => {
    const cells = tr.childNodes.filter(
      (n): n is HTMLElement => (n as HTMLElement).tagName === "TD",
    );
    const title = (
      tr.querySelector("th") ?? cells[0]?.querySelector("a") ?? cells[0]
    )?.text.trim();
    if (!title) return;
    const status = (tr.querySelector(".submissionStatus") ?? cells[1])?.text.trim() ?? "";
    const due =
      tr.querySelector("time")?.getAttribute("datetime") ||
      tr.querySelector("[aria-label*='Due']")?.getAttribute("aria-label") ||
      (tr.querySelector(".submissionTimeChart--dueDate") ?? cells.at(-1))?.text.trim() ||
      "";
    // Submitted work has a link; not-yet-submitted work has a "Submit" button
    // carrying the assignment id instead. No id at all -> the course page.
    const link = tr.querySelector("a")?.getAttribute("href") ?? null;
    const buttonId =
      tr.querySelector("[data-assignment-id]")?.getAttribute("data-assignment-id") ??
      tr.querySelector("[data-post-url]")?.getAttribute("data-post-url")?.match(/\/assignments\/(\d+)/)?.[1];
    const assignmentId = link?.match(/\/assignments\/(\d+)/)?.[1] ?? buttonId ?? undefined;
    const href =
      link ??
      (assignmentId ? `/courses/${courseId}/assignments/${assignmentId}` : `/courses/${courseId}`);
    out.push({
      id: makeId("gradescope", assignmentId ?? `${courseId}-${i}`),
      source: "gradescope",
      course: courseName,
      title,
      kind: classify(title),
      dueAt: normaliseDate(due),
      allDay: false,
      url: href ? new URL(href, BASE).href : null,
      points: null,
      submitted: /submitted|graded|complete/i.test(status),
    });
  });
  return out;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Gradescope dates: a <time datetime> ("2026-11-14 23:00:00 -0600" or ISO)
 * or text ("Nov 14 at 11:00PM", read in TIMEZONE; no time = 11:59 PM).
 */
export function normaliseDate(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  const spaced = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)\s*([+-]\d{2}):?(\d{2})$/);
  if (spaced) return new Date(`${spaced[1]}T${spaced[2]}${spaced[3]}:${spaced[4]}`).toISOString();
  if (/^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s))) return new Date(s).toISOString();

  const m = s.match(
    /([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2})(?:,?\s*(\d{4}))?(?:\s+at\s+(\d{1,2}):(\d{2})\s*(AM|PM))?/i,
  );
  if (!m) return null;
  const month = MONTHS.indexOf(m[1]!.toLowerCase());
  if (month < 0) return null;
  const year = Number(m[3]) || new Date().getFullYear();
  let hour = 23;
  let minute = 59;
  if (m[4]) {
    hour = (Number(m[4]) % 12) + (m[6]!.toUpperCase() === "PM" ? 12 : 0);
    minute = Number(m[5]);
  }
  return wallTimeToIso(year, month, Number(m[2]), hour, minute, config.timezone);
}

/** The UTC instant for a wall-clock time in `tz`. */
function wallTimeToIso(y: number, mo: number, d: number, h: number, mi: number, tz: string): string {
  const guess = Date.UTC(y, mo, d, h, mi);
  // How far `tz` is from UTC at that moment, from what the guess looks like there.
  const parts: Record<string, number> = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    })
      .formatToParts(new Date(guess))
      .map((p) => [p.type, Number(p.value)]),
  );
  const seen = Date.UTC(parts.year!, parts.month! - 1, parts.day, parts.hour, parts.minute);
  return new Date(guess - (seen - guess)).toISOString();
}
