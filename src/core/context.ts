import { AsyncLocalStorage } from "node:async_hooks";
import type { Config } from "../config";

/**
 * Per-request state, so visitors of the hosted site never share anything.
 *
 *   userId  Which visitor this request is for (the private cbhs_uid cookie
 *           set by proxy.ts). Every stored key is namespaced by it — see
 *           src/core/kv.ts. Null when running locally (single user).
 *   config  This visitor's own copy of the configuration (.env + the
 *           credentials *they* connected). `config` in src/config.ts reads
 *           through to it, so two people syncing on the same serverless
 *           instance at once can't see each other's credentials.
 */
export interface RequestContext {
  userId: string | null;
  config: Config;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function currentContext(): RequestContext | undefined {
  return storage.getStore();
}

export function runWithContext<T>(ctx: RequestContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(ctx, fn);
}
