import { chromium, type BrowserContext, type Page } from "playwright";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Runs `fn` with a logged-in Playwright page, reusing a saved browser session
 * per source so you only sign in (and clear 2FA) once.
 *
 *   .auth/<source>.json   <- storage state, git-ignored
 *
 * The browser window is VISIBLE when you might need to interact:
 *   - first run for this source (no saved session), or
 *   - `--relogin` on the command line, or
 *   - HEADFUL=true in the environment.
 * Otherwise it runs headless and silent. A `--relogin` also wipes the saved
 * session first, so an expired SSO login can be redone.
 */
export async function withSession<T>(
  source: string,
  fn: (page: Page) => Promise<T>,
): Promise<T> {
  const statePath = `.auth/${source}.json`;

  const relogin = process.argv.includes("--relogin");
  if (relogin) rmSync(statePath, { force: true });

  const haveSession = existsSync(statePath);
  const headful = relogin || !haveSession || process.env.HEADFUL === "true";
  mkdirSync(dirname(statePath), { recursive: true });

  const browser = await chromium.launch({ headless: !headful });
  const context: BrowserContext = await browser.newContext(
    haveSession ? { storageState: statePath } : {},
  );
  const page = await context.newPage();

  try {
    if (headful) {
      console.log(
        `\n[${source}] A browser window is open. Sign in there if prompted ` +
          `(including 2FA), then leave it — the session is saved for next time.\n`,
      );
    }
    const result = await fn(page);
    await context.storageState({ path: statePath });
    return result;
  } finally {
    await browser.close();
  }
}
