import { baseConfig, config } from "../config";
import type { SourceName } from "../connectors/types";
import { currentContext } from "./context";
import { decrypt, encrypt, kvGet, kvSet } from "./kv";

/**
 * Credentials saved through the Connections screen's Connect forms, one
 * set per source, stored encrypted (see src/core/kv.ts). They take priority
 * over the same settings in .env.
 */
export interface StoredCredentials {
  canvas: { token?: string; icsUrl?: string; baseUrl?: string };
  blackboard: { icsUrl?: string };
  gradescope: { email?: string; password?: string };
}

const key = (s: SourceName) => `cred:${s}`;

export async function readCredentials<S extends SourceName>(
  source: S,
): Promise<StoredCredentials[S] | null> {
  const stored = await kvGet<string>(key(source));
  if (!stored) return null;
  const plain = decrypt(stored);
  if (!plain) return null;
  try {
    return JSON.parse(plain) as StoredCredentials[S];
  } catch {
    return null;
  }
}

export async function saveCredentials<S extends SourceName>(
  source: S,
  creds: StoredCredentials[S] | null,
): Promise<void> {
  await kvSet(key(source), creds ? encrypt(JSON.stringify(creds)) : null);
}

/**
 * Rebuilds the live `config` from .env plus the stored credentials. Called
 * before every sync so a Connect or Disconnect on another request (another
 * serverless instance, even) is picked up. Inside a web request it updates
 * only that visitor's copy (src/core/context.ts).
 */
export async function applyStoredCredentials(): Promise<void> {
  const fresh = baseConfig();
  const [canvas, blackboard, gradescope] = await Promise.all([
    readCredentials("canvas"),
    readCredentials("blackboard"),
    readCredentials("gradescope"),
  ]);
  if (canvas) {
    // Connecting Canvas through the form picks ONE method; clear the other
    // so the form's choice is what actually gets used.
    fresh.canvas.token = canvas.token;
    fresh.canvas.icsUrl = canvas.icsUrl;
    if (canvas.baseUrl) fresh.canvas.baseUrl = canvas.baseUrl;
    fresh.canvas.sso = false;
  }
  if (blackboard?.icsUrl) {
    fresh.blackboard.icsUrl = blackboard.icsUrl;
    fresh.blackboard.sso = false;
  }
  if (gradescope?.email && gradescope.password) {
    fresh.gradescope.email = gradescope.email;
    fresh.gradescope.password = gradescope.password;
    fresh.gradescope.sso = false;
  }
  const ctx = currentContext();
  if (ctx) {
    ctx.config = fresh;
    return;
  }
  Object.assign(config.canvas, fresh.canvas);
  Object.assign(config.blackboard, fresh.blackboard);
  Object.assign(config.gradescope, fresh.gradescope);
}
