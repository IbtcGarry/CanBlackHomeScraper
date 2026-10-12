import "dotenv/config";
import { currentContext } from "./core/context";

function str(key: string): string | undefined {
  const v = process.env[key];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

/**
 * True when deployed (Vercel) rather than running on your own computer.
 * Hosted, there's no screen for a sign-in window and no Chrome to drive, so
 * every browser-based method (school SSO, scripted Canvas/Blackboard
 * logins) is switched off; sources connect with a token, a calendar feed
 * link, or (Gradescope) an email + password instead. CBHS_HOSTED=true
 * forces this mode locally, for testing.
 */
export const hosted = Boolean(process.env.VERCEL) || str("CBHS_HOSTED") === "true";

function envConfig() {
  // Hosted, each visitor connects their own accounts (src/core/context.ts),
  // so no account details ever come from the deployment's environment.
  const own = (key: string) => (hosted ? undefined : str(key));
  return {
    timezone: str("TIMEZONE") ?? "UTC",
    lookaheadDays: Number(str("LOOKAHEAD_DAYS") ?? "21"),
    showPrep: str("SHOW_PREP") === "true",

    canvas: {
      baseUrl: str("CANVAS_BASE_URL"),
      token: own("CANVAS_TOKEN"),
      icsUrl: own("CANVAS_ICS_URL"),
      // Browser-login fallback (no token needed) — see src/connectors/canvas.ts.
      username: hosted ? undefined : str("CANVAS_USERNAME"),
      password: hosted ? undefined : str("CANVAS_PASSWORD"),
      sso: !hosted && str("CANVAS_SSO") === "true",
    },
    blackboard: {
      icsUrl: own("BLACKBOARD_ICS_URL"),
      baseUrl: str("BLACKBOARD_BASE_URL"),
      username: hosted ? undefined : str("BLACKBOARD_USERNAME"),
      password: hosted ? undefined : str("BLACKBOARD_PASSWORD"),
      sso: !hosted && str("BLACKBOARD_SSO") === "true",
    },
    gradescope: {
      email: own("GRADESCOPE_EMAIL"),
      password: own("GRADESCOPE_PASSWORD"),
      sso: !hosted && str("GRADESCOPE_SSO") === "true",
    },
  };
}

export type Config = ReturnType<typeof envConfig>;

const localConfig: Config = envConfig();

/**
 * The live configuration: .env values, overlaid with whatever was saved
 * through the Connections screen (see applyStoredCredentials in
 * src/core/credentials.ts, which refreshes it before each sync).
 *
 * Inside a web request this reads the visitor's own copy (see
 * src/core/context.ts); elsewhere (the CLI) it's the one local config.
 */
export const config: Config = new Proxy(localConfig, {
  get(_target, prop) {
    const live = currentContext()?.config ?? localConfig;
    return live[prop as keyof Config];
  },
});

/** A fresh copy of just the .env values, to rebuild `config` from. */
export function baseConfig(): Config {
  return envConfig();
}
