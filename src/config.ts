import "dotenv/config";

function str(key: string): string | undefined {
  const v = process.env[key];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export const config = {
  timezone: str("TIMEZONE") ?? "UTC",
  lookaheadDays: Number(str("LOOKAHEAD_DAYS") ?? "21"),
  showPrep: str("SHOW_PREP") === "true",

  canvas: {
    baseUrl: str("CANVAS_BASE_URL"),
    token: str("CANVAS_TOKEN"),
    icsUrl: str("CANVAS_ICS_URL"),
  },
  blackboard: {
    icsUrl: str("BLACKBOARD_ICS_URL"),
    baseUrl: str("BLACKBOARD_BASE_URL"),
    username: str("BLACKBOARD_USERNAME"),
    password: str("BLACKBOARD_PASSWORD"),
  },
  gradescope: {
    email: str("GRADESCOPE_EMAIL"),
    password: str("GRADESCOPE_PASSWORD"),
    sso: str("GRADESCOPE_SSO") === "true",
  },
} as const;

export type Config = typeof config;
