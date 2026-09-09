import { chromium, type BrowserContext, type Page } from "playwright";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Runs `fn` with a logged-in Playwright page, reusing a saved browser session
 * per source so you only sign in (and clear 2FA) once.
 *
 *   .auth/<source>.json   <- storage state, git-ignored
 *
 * First run for a source: a real browser window opens so you can sign in by
 * hand. Close nothing — once you reach the site's home page the state is saved.
 * Later runs are headless and silent until the session expires.
 */
export async function withSession<T>(
  source: string,
  fn: (page: Page) => Promise<T>,
): Promise<T> {
  const statePath = `.auth/${source}.json`;
  const firstRun = !existsSync(statePath);
  mkdirSync(dirname(statePath), { recursive: true });

  const browser = await chromium.launch({ headless: !firstRun });
  const context: BrowserContext = await browser.newContext(
    firstRun ? {} : { storageState: statePath },
  );
  const page = await context.newPage();

  try {
    if (firstRun) {
      console.log(
        `\n[${source}] First run — a browser window is open. Sign in there ` +
          `(including 2FA). Leave it once you're on the home page.\n`,
      );
    }
    const result = await fn(page);
    await context.storageState({ path: statePath });
    return result;
  } finally {
    await browser.close();
  }
}
