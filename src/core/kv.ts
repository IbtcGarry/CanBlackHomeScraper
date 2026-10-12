import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { currentContext } from "./context";

/**
 * Small key/value store for the web app's state: checked-off assignments,
 * disconnected sources, and the credentials each source was connected with.
 *
 *   Hosted (Vercel): the `cbhs_kv` table in Supabase, reached through the
 *     cbhs_kv_get / cbhs_kv_set functions, which only answer when called
 *     with CBHS_DB_KEY (see supabase/migrations/20261008200000_cbhs_kv.sql).
 *     Vercel's own disk is wiped between requests, so files won't do there.
 *   Local: JSON files under .data/ (git-ignored), as before.
 */

const DB_URL = process.env.CBHS_SUPABASE_URL;
const DB_ANON = process.env.CBHS_SUPABASE_PUBLISHABLE_KEY;
const DB_KEY = process.env.CBHS_DB_KEY;
const useDb = Boolean(DB_URL && DB_ANON && DB_KEY);

/** Where each key lives locally; existing files keep their old names. */
function localPath(key: string): string {
  if (key === "completion") return ".data/completion.json";
  if (key === "disconnected") return ".data/disconnected.json";
  return `.data/${key.replace(/[^a-z0-9_-]/gi, "_")}.json`;
}

/**
 * Hosted, every key belongs to one visitor: "u:<their id>:<key>". A request
 * with no visitor id can't read or write anything.
 */
function scoped(key: string): string {
  const id = currentContext()?.userId;
  if (!id) throw new Error("no visitor id for this request");
  return `u:${id}:${key}`;
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(`${DB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: DB_ANON!, "Content-Type": "application/json" },
    body: JSON.stringify({ p_secret: DB_KEY, ...args }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`storage ${fn} failed: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export async function kvGet<T>(key: string): Promise<T | null> {
  if (useDb) return (await rpc("cbhs_kv_get", { p_key: scoped(key) })) as T | null;
  try {
    return JSON.parse(await readFile(localPath(key), "utf8")) as T;
  } catch {
    return null;
  }
}

/** Saves `value` under `key`; null deletes it. */
export async function kvSet(key: string, value: unknown): Promise<void> {
  if (useDb) {
    await rpc("cbhs_kv_set", { p_key: scoped(key), p_value: value });
    return;
  }
  const path = localPath(key);
  if (value === null) {
    await rm(path, { force: true });
    return;
  }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2), "utf8");
}

// ---------------------------------------------------------------------------
// Encryption for stored credentials (tokens, feed links, passwords).
// AES-256-GCM with a key derived from CREDENTIALS_KEY, so the database alone
// never holds anything usable. Without CREDENTIALS_KEY (local runs) values
// are stored as-is in .data/, next to .env, which is just as private.
// ---------------------------------------------------------------------------

const SECRET = process.env.CREDENTIALS_KEY;
const aesKey = SECRET ? createHash("sha256").update(SECRET).digest() : null;

export function encrypt(plain: string): string {
  if (!aesKey) {
    if (useDb) throw new Error("CREDENTIALS_KEY must be set to store credentials");
    return `plain:${plain}`;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", aesKey, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")}`;
}

export function decrypt(stored: string): string | null {
  if (stored.startsWith("plain:")) return stored.slice(6);
  if (!stored.startsWith("v1:") || !aesKey) return null;
  try {
    const buf = Buffer.from(stored.slice(3), "base64");
    const decipher = createDecipheriv("aes-256-gcm", aesKey, buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
