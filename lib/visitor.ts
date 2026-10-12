import { baseConfig } from "@/src/config";
import { runWithContext } from "@/src/core/context";

/**
 * Who's asking. proxy.ts gives every browser a private, random visitor id
 * (the httpOnly cbhs_uid cookie) and passes it on in this header, so even a
 * first visit — before the cookie comes back — already has one.
 */
export const VISITOR_COOKIE = "cbhs_uid";
export const VISITOR_HEADER = "x-cbhs-uid";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isVisitorId = (v: string | undefined | null): v is string =>
  Boolean(v && UUID.test(v));

function visitorId(req: Request): string | null {
  const header = req.headers.get(VISITOR_HEADER);
  if (isVisitorId(header)) return header;
  const cookie = req.headers
    .get("cookie")
    ?.split(/;\s*/)
    .find((c) => c.startsWith(`${VISITOR_COOKIE}=`))
    ?.slice(VISITOR_COOKIE.length + 1);
  return isVisitorId(cookie) ? cookie : null;
}

/** Runs a route handler as this visitor: their own storage and config. */
export function asVisitor<T>(req: Request, fn: () => Promise<T>): Promise<T> {
  return runWithContext({ userId: visitorId(req), config: baseConfig() }, fn);
}
