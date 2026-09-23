import { config } from "./config";
import { withSession } from "./core/browser";

/**
 * One-time (or after `--relogin`) interactive sign-in for the SHARED "uic-sso"
 * session — see src/core/browser.ts. Canvas, Blackboard, and Gradescope all
 * read the same saved session when their SSO flag is on, so signing in once
 * here (via whichever of those sites you point it at) is enough for `npm run
 * due` to pull from all three without prompting again.
 *
 * Run:  npm run login          (opens a real browser window to sign in)
 *       npm run login -- --relogin   (forces a fresh sign-in / clears 2FA)
 */
async function main() {
  const entry =
    (config.canvas.sso && config.canvas.baseUrl) ||
    (config.blackboard.sso && config.blackboard.baseUrl) ||
    null;

  if (!entry) {
    console.error(
      "No SSO-configured source with a base URL found. Set CANVAS_SSO=true " +
        "(with CANVAS_BASE_URL) or BLACKBOARD_SSO=true (with BLACKBOARD_BASE_URL) " +
        "in .env first — see .env.example.",
    );
    process.exit(1);
  }

  console.log(`Signing in via ${entry} ...`);
  console.log("This one sign-in is shared by every source with its SSO flag set.\n");

  const origin = new URL(entry).origin;

  await withSession(
    "uic-sso",
    async (page) => {
      await page.goto(new URL("/login", entry!).href, { waitUntil: "domcontentloaded" }).catch(() => {});

      if (isSignedIn(page, origin)) {
        console.log("Already signed in.");
        return;
      }

      const ssoLink = page
        .locator(
          "a:has-text('NetID'), a:has-text('Single Sign'), a:has-text('Log in with'), " +
            "a:has-text('Institution'), a[href*='saml'], a[href*='shibboleth']",
        )
        .first();
      if (await ssoLink.count()) await ssoLink.click().catch(() => {});

      console.log(
        "Complete your school sign-in (and 2FA) in the browser window. Waiting up to 5 minutes...",
      );
      await page.waitForURL((u) => u.origin === origin && !/\/login/.test(u.pathname), {
        timeout: 300_000,
      });
    },
    { sessionKey: "uic-sso" },
  );

  console.log("\nSigned in — session saved to .auth/uic-sso.json");
  console.log("Run `npm run due`: any source with its SSO flag set should now work without prompting.");
}

function isSignedIn(page: import("playwright").Page, origin: string): boolean {
  const u = new URL(page.url());
  return u.origin === origin && !/\/login/.test(u.pathname);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
