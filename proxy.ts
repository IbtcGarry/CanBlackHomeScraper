import { NextResponse, type NextRequest } from "next/server";
import { VISITOR_COOKIE, VISITOR_HEADER, isVisitorId } from "@/lib/visitor";

/**
 * Gives every browser its own private space: a random visitor id in an
 * httpOnly cookie. Everything a visitor connects or ticks off is stored
 * under that id (see src/core/kv.ts), so visitors never see each other's
 * accounts. No site password — the Connections screen is the front door.
 */
export function proxy(req: NextRequest) {
  const existing = req.cookies.get(VISITOR_COOKIE)?.value;
  const id = isVisitorId(existing) ? existing : crypto.randomUUID();

  const headers = new Headers(req.headers);
  headers.set(VISITOR_HEADER, id);
  const res = NextResponse.next({ request: { headers } });
  if (id !== existing) {
    res.cookies.set(VISITOR_COOKIE, id, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 400, // as long as browsers allow
    });
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
