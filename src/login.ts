import { connect, ssoSources } from "./core/session";
import type { SourceName } from "./connectors/types";

/**
 * Interactive sign-in for the SHARED "uic-sso" session — see
 * src/core/browser.ts and src/core/session.ts. Connects each source that has
 * its SSO flag on, one after another, in a real browser window. The web
 * app's Connections screen does the same, one source at a time.
 *
 * Run:  npm run login                 (every SSO source)
 *       npm run login -- gradescope   (just one)
 */
async function main() {
  const all = ssoSources();
  const asked = process.argv.slice(2).filter((a) => !a.startsWith("-")) as SourceName[];
  const names = asked.length ? asked.filter((n) => all.includes(n)) : all;

  if (names.length === 0) {
    console.error(
      asked.length
        ? `None of ${asked.join(", ")} use school sign-in. SSO sources: ${all.join(", ") || "none"}.`
        : "No source uses school sign-in. Set CANVAS_SSO, BLACKBOARD_SSO or GRADESCOPE_SSO=true in .env — see .env.example.",
    );
    process.exit(1);
  }

  for (const name of names) {
    console.log(`\n[${name}] Complete the sign-in (and 2FA) in the browser window. Waiting up to 5 minutes...`);
    await connect(name);
    console.log(`[${name}] Connected.`);
  }
  console.log("\nSession saved to .auth/uic-sso.json — `npm run due` will now use it.");
}

main().catch((err) => {
  console.error((err as Error).message ?? err);
  process.exit(1);
});
