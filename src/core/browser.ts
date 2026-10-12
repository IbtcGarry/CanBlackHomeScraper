import type { BrowserContext, Page } from "playwright";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Runs `fn` with a logged-in Playwright page, reusing a saved browser session
 * so you only sign in (and clear 2FA) once.
 *
 *   .auth/<sessionKey ?? source>.json   <- storage state, git-ignored
 *
 * `sessionKey` lets multiple connectors SHARE one saved session — e.g. Canvas,
 * Blackboard, and Gradescope all pass sessionKey "uic-sso" when they're all
 * configured for the same school SSO. Signing into one of them (see
 * `npm run login`) leaves a valid Microsoft/Shibboleth session cookie in that
 * shared storage state, so the other two's SSO redirects complete silently —
 * no extra visible sign-ins. Omit it and each connector gets its own isolated
 * session under its own name, which is what you want for direct
 * username/password logins (they're unrelated accounts, nothing to share).
 *
 * The browser window is VISIBLE when you might need to interact:
 *   - first run for this session (no saved session yet), or
 *   - `--relogin` on the command line, or
 *   - HEADFUL=true in the environment.
 *   - `visible: true` (used by `npm run login`).
 * Otherwise it runs headless and silent. A `--relogin` also wipes the saved
 * session first, so an expired SSO login can be redone.
 *
 * Inside the web app (the Next.js server) a window only ever opens for
 * `visible: true` -- i.e. when you press "Sign in" on the login screen. A
 * missing or expired session makes the scrape fail fast instead, and the
 * login screen takes over.
 *
 * Runs that share a session file take turns (see `withLock`): otherwise
 * Canvas, Blackboard and Gradescope would all load the file at once and each
 * write it back when done, the last one clobbering fresher cookies with stale
 * ones -- which is what made sign-in work only some of the time.
 */
export async function withSession<T>(
  source: string,
  fn: (page: Page) => Promise<T>,
  opts: { sessionKey?: string; visible?: boolean } = {},
): Promise<T> {
  const statePath = `.auth/${opts.sessionKey ?? source}.json`;
  return withLock(statePath, () => runSession(source, statePath, fn, opts.visible ?? false));
}

/** True inside the Next.js server (web app), false for the CLI scripts. */
const inWebApp = Boolean(process.env.NEXT_RUNTIME);

async function runSession<T>(
  source: string,
  statePath: string,
  fn: (page: Page) => Promise<T>,
  visible: boolean,
): Promise<T> {
  const relogin = process.argv.includes("--relogin");
  if (relogin) rmSync(statePath, { force: true });

  const haveSession = existsSync(statePath);
  const headful = inWebApp
    ? visible
    : visible || relogin || !haveSession || process.env.HEADFUL === "true";
  mkdirSync(dirname(statePath), { recursive: true });

  // Loaded only when a browser is actually needed: the hosted (Vercel) build
  // never gets here, and Playwright can't load there at all.
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: !headful, channel: "chrome" });
  const context: BrowserContext = await browser.newContext(
    haveSession ? { storageState: statePath } : {},
  );
  const page = await context.newPage();
  interactivePages.set(page, headful);

  try {
    if (headful) {
      console.log(
        `\n[${source}] A browser window is open. Sign in there if prompted ` +
          `(including 2FA), then leave it — the session is saved for next time.\n`,
      );
    }
    const result = await fn(page);
    // Write-then-rename so a reader never sees a half-written file.
    const state = await context.storageState();
    const tmp = `${statePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(state));
    renameSync(tmp, statePath);
    return result;
  } finally {
    await browser.close();
  }
}

// One promise chain per session file. Kept on globalThis because Next.js can
// load this module more than once (once per route); the lock must be shared.
const locks: Map<string, Promise<unknown>> = ((
  globalThis as { __sessionLocks?: Map<string, Promise<unknown>> }
).__sessionLocks ??= new Map());

/** Runs `fn` after every earlier `withLock(key, ...)` call has finished. */
export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  locks.set(key, tail);
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key);
  });
  return run;
}

// Whether each page's browser window is visible, i.e. whether a person can
// actually complete a sign-in in it.
const interactivePages = new WeakMap<Page, boolean>();

/**
 * Waits for the user to finish a school sign-in (and 2FA) by hand.
 *
 * Only possible when the browser window is visible. When it's headless (a
 * saved session existed but has since expired), fail straight away with a
 * clear fix instead of waiting minutes for a sign-in nobody can see.
 */
export async function waitForManualSignIn(
  page: Page,
  source: string,
  waitUntilSignedIn: (timeoutMs: number) => Promise<unknown>,
): Promise<void> {
  if (!interactivePages.get(page)) {
    throw new Error(
      inWebApp
        ? `${source}: not signed in — connect it on the Connections screen`
        : `${source}: the saved school sign-in has expired — run \`npm run login\` ` +
            "to sign in again (a browser window will open)",
    );
  }
  console.log(
    `\n[${source}] Complete your school sign-in (and 2FA) in the browser window. ` +
      "Waiting up to 5 minutes...\n",
  );
  await waitUntilSignedIn(300_000);
}
