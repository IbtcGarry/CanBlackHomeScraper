import { existsSync } from "node:fs";
import type { Page } from "playwright";
import { config } from "../config";
import { withSession } from "./browser";
import { kvGet, kvSet } from "./kv";
import type { SourceName } from "../connectors/types";

/**
 * Connections for the shared school-SSO session (`.auth/uic-sso.json`).
 * Each source with its SSO flag on has its own signed-in cookie inside that
 * one file, so it can be connected / disconnected on its own. Used by the
 * web Connections screen (app/api/session) and `npm run login`.
 */
export const SSO_SESSION = "uic-sso";
const STATE_PATH = `.auth/${SSO_SESSION}.json`;

/**
 * Sources switched off with "Disconnect". They're skipped when syncing until
 * connected again -- clearing their cookies alone isn't enough, since a live
 * school SSO cookie would quietly sign them straight back in.
 */
export async function disconnectedSources(): Promise<SourceName[]> {
  const v = await kvGet<unknown>("disconnected");
  return Array.isArray(v) ? (v as SourceName[]) : [];
}

export async function setDisconnected(name: SourceName, off: boolean): Promise<void> {
  const list = new Set(await disconnectedSources());
  if (off) list.add(name);
  else list.delete(name);
  await kvSet("disconnected", [...list]);
}

/** How a source gets its data, mirroring each connector's fetchAssignments. */
export type ConnectMethod = "sso" | "token" | "password" | "feed";

export interface SourceSetup {
  name: SourceName;
  label: string;
  host: string | null;
  /** How it's connected right now; null = not set up yet. */
  method: ConnectMethod | null;
}

interface SsoSite {
  name: SourceName;
  /** Page that only loads when signed in. */
  home: string;
  /** Where an interactive sign-in starts. */
  login: string;
  /** Link to click on the login page to get to the school SSO, if any. */
  ssoLink: string;
  signedIn: (u: URL) => boolean;
}

const GRADESCOPE = "https://www.gradescope.com";
const LABELS: Record<SourceName, string> = {
  canvas: "Canvas",
  blackboard: "Blackboard",
  gradescope: "Gradescope",
};

/** All three sources, and how each is connected (null = not yet). */
export function sourceSetups(): SourceSetup[] {
  const out: SourceSetup[] = [];
  const host = (url?: string) => (url ? new URL(url).host : null);

  const c = config.canvas;
  const canvas: ConnectMethod | null =
    c.baseUrl && c.token ? "token"
    : c.baseUrl && c.sso ? "sso"
    : c.baseUrl && c.username && c.password ? "password"
    : c.icsUrl ? "feed"
    : null;
  out.push({ name: "canvas", label: LABELS.canvas, host: host(c.baseUrl ?? c.icsUrl), method: canvas });

  const b = config.blackboard;
  const blackboard: ConnectMethod | null =
    b.baseUrl && b.sso ? "sso"
    : b.baseUrl && b.username && b.password ? "password"
    : b.icsUrl ? "feed"
    : null;
  out.push({ name: "blackboard", label: LABELS.blackboard, host: host(b.baseUrl ?? b.icsUrl), method: blackboard });

  const g = config.gradescope;
  const gradescope: ConnectMethod | null =
    g.email && g.password ? "password" : g.sso ? "sso" : null;
  out.push({ name: "gradescope", label: LABELS.gradescope, host: "www.gradescope.com", method: gradescope });

  return out;
}

const SCHOOL_SSO_LINK =
  "a:has-text('NetID'), a:has-text('Single Sign'), a:has-text('Log in with'), " +
  "a:has-text('Institution'), a[href*='saml'], a[href*='shibboleth']";

function ssoSite(name: SourceName): SsoSite | null {
  const setup = sourceSetups().find((s) => s.name === name);
  if (setup?.method !== "sso") return null;

  if (name === "gradescope") {
    return {
      name,
      home: `${GRADESCOPE}/account`,
      login: `${GRADESCOPE}/login`,
      ssoLink:
        "a:has-text('School Credentials'), a:has-text('university credentials'), " +
        "a:has-text('log in with your school')",
      signedIn: (u) => u.origin === GRADESCOPE && /^\/account/.test(u.pathname),
    };
  }
  const base = name === "canvas" ? config.canvas.baseUrl! : config.blackboard.baseUrl!;
  const origin = new URL(base).origin;
  return {
    name,
    home: new URL("/", base).href,
    login: new URL("/login", base).href,
    ssoLink: SCHOOL_SSO_LINK,
    signedIn: (u) => u.origin === origin && !/\/login/.test(u.pathname),
  };
}

/** The SSO sources, in display order. */
export function ssoSources(): SourceName[] {
  return sourceSetups()
    .filter((s) => s.method === "sso")
    .map((s) => s.name);
}

const here = (page: Page) => new URL(page.url());

/** Visits `site.home` and reports whether it stayed signed in. */
async function isConnected(page: Page, site: SsoSite, waitMs: number): Promise<boolean> {
  await page.goto(site.home, { waitUntil: "domcontentloaded" }).catch(() => {});
  // A still-valid SSO cookie bounces through the school login and back on
  // its own; give that redirect chain a moment to land. Landing back on the
  // site's own login page means signed out -- nothing to wait for.
  const siteOrigin = new URL(site.home).origin;
  if (!site.signedIn(here(page)) && here(page).origin !== siteOrigin) {
    await page.waitForURL(site.signedIn, { timeout: waitMs }).catch(() => {});
  }
  return site.signedIn(here(page));
}

/**
 * Checks, headless, which SSO sources the saved session still gets into.
 * Disconnected sources aren't checked and count as not connected.
 */
export async function probeConnections(): Promise<Partial<Record<SourceName, boolean>>> {
  const off = await disconnectedSources();
  const names = ssoSources().filter((n) => !off.includes(n));
  if (names.length === 0) return {};
  if (!existsSync(STATE_PATH)) return {};

  return withSession(
    "session-check",
    async (page) => {
      const result: Partial<Record<SourceName, boolean>> = {};
      for (const name of names) result[name] = await isConnected(page, ssoSite(name)!, 15_000);
      return result;
    },
    { sessionKey: SSO_SESSION },
  );
}

/**
 * Opens a real Chrome window on one source's sign-in and waits (up to 5
 * minutes) for the person to finish it, 2FA included. Saves the session.
 * Rejects if the window is closed or the time runs out.
 */
export async function connect(name: SourceName): Promise<void> {
  const site = ssoSite(name);
  if (!site) throw new Error(`${LABELS[name]} doesn't use school sign-in.`);

  await withSession(
    SSO_SESSION,
    async (page) => {
      await page.bringToFront().catch(() => {});
      if (await isConnected(page, site, 5_000)) return;

      await page.goto(site.login, { waitUntil: "domcontentloaded" }).catch(() => {});
      const link = page.locator(site.ssoLink).first();
      if (await link.count()) await link.click().catch(() => {});

      try {
        await page.waitForURL(site.signedIn, { timeout: 300_000 });
      } catch {
        throw new Error(
          page.isClosed()
            ? "The sign-in window was closed before signing in finished."
            : `${LABELS[name]} sign-in timed out after 5 minutes.`,
        );
      }
    },
    // Always show the window: the whole point is letting you sign in.
    { sessionKey: SSO_SESSION, visible: true },
  );
  await setDisconnected(name, false);
}

/**
 * Signs one source out by deleting its site's cookies from the shared
 * session. The school SSO cookie is kept, so the other sources stay
 * connected (and reconnecting this one is usually instant).
 */
export async function disconnect(name: SourceName): Promise<void> {
  await setDisconnected(name, true);
  const site = ssoSite(name);
  if (!site || !existsSync(STATE_PATH)) return;
  const host = new URL(site.home).hostname;
  // gradescope.com's cookies are set on ".gradescope.com"; Canvas's and
  // Blackboard's on their own host. Never the shared ".uic.edu" SSO ones.
  const domain =
    name === "gradescope"
      ? /(^|\.)gradescope\.com$/
      : new RegExp(`^\\.?${host.replace(/\./g, "\\.")}$`);

  await withSession(
    SSO_SESSION,
    async (page) => {
      await page.context().clearCookies({ domain });
    },
    { sessionKey: SSO_SESSION },
  );
}
