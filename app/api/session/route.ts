import { NextResponse } from "next/server";
import { asVisitor } from "@/lib/visitor";
import { hosted } from "@/src/config";
import { connectors } from "@/src/connectors";
import { clearGradescopeSession } from "@/src/connectors/gradescopeHttp";
import type { SourceName } from "@/src/connectors/types";
import {
  applyStoredCredentials,
  readCredentials,
  saveCredentials,
  type StoredCredentials,
} from "@/src/core/credentials";
import {
  connect,
  disconnect,
  disconnectedSources,
  probeConnections,
  setDisconnected,
  sourceSetups,
} from "@/src/core/session";
import type { ConnectionDTO, SessionResponse } from "@/app/lib/types";

export const dynamic = "force-dynamic";
// Connecting runs one test sync of that source, which can take a while.
export const maxDuration = 60;

// How long a school sign-in check is trusted before checking again.
const PROBE_TTL_MS = 2 * 60_000;

type Probe = Partial<Record<SourceName, boolean>>;

// On globalThis because Next.js can load route modules more than once; a
// connect in progress has to be visible to every request. (Hosted, each
// request may be a different instance -- the browser flow that needs this
// doesn't exist there.)
type State = {
  connecting: SourceName | null;
  errors: Partial<Record<SourceName, string>>;
  probe: { at: number; result: Probe } | null;
  probing: Promise<Probe> | null;
};
const state: State = ((globalThis as { __connState?: State }).__connState ??= {
  connecting: null,
  errors: {},
  probe: null,
  probing: null,
});

async function checkSso(fresh: boolean): Promise<Probe> {
  if (!fresh && state.probe && Date.now() - state.probe.at < PROBE_TTL_MS) return state.probe.result;
  state.probing ??= probeConnections()
    .then((result) => {
      state.probe = { at: Date.now(), result };
      return result;
    })
    .finally(() => {
      state.probing = null;
    });
  return state.probing;
}

async function respond(fresh = false): Promise<NextResponse<SessionResponse>> {
  await applyStoredCredentials();
  const setups = sourceSetups();

  // While a sign-in window is open the session is locked; don't wait on it.
  let probe: Probe = state.probe?.result ?? {};
  if (!state.connecting && setups.some((s) => s.method === "sso")) {
    try {
      probe = await checkSso(fresh);
    } catch (err) {
      for (const s of setups)
        if (s.method === "sso") state.errors[s.name] ??= `Couldn't check: ${(err as Error).message}`;
    }
  }
  const off = await disconnectedSources();

  const connections: ConnectionDTO[] = setups.map((s) => ({
    ...s,
    connectWith: s.method === "sso" ? "browser" : "form",
    status:
      state.connecting === s.name ? "connecting"
      : off.includes(s.name) || s.method === null ? "disconnected"
      : s.method !== "sso" || probe[s.name] ? "connected"
      : "disconnected",
    turnedOff: off.includes(s.name),
    error: state.errors[s.name] ?? null,
  }));
  return NextResponse.json({ connections, connecting: state.connecting, hosted });
}

/** GET [?fresh=1] -> each source and whether it's connected. */
async function handleGET(req: Request) {
  return respond(new URL(req.url).searchParams.has("fresh"));
}

const trimmed = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** The form's fields as credentials for `source`, or why they won't do. */
function credentialsFrom(
  source: SourceName,
  f: Record<string, unknown>,
): { creds: StoredCredentials[SourceName] } | { error: string } {
  if (source === "canvas") {
    const token = trimmed(f.token);
    const icsUrl = trimmed(f.icsUrl);
    const baseUrl = trimmed(f.baseUrl) ?? "https://canvas.uic.edu";
    if (!token && !icsUrl) return { error: "Paste an access token or a calendar feed link." };
    return { creds: token ? { token, baseUrl } : { icsUrl } };
  }
  if (source === "blackboard") {
    const icsUrl = trimmed(f.icsUrl);
    if (!icsUrl) return { error: "Paste your Blackboard calendar link." };
    return { creds: { icsUrl } };
  }
  const email = trimmed(f.email);
  const password = typeof f.password === "string" && f.password ? f.password : undefined;
  if (!email || !password) return { error: "Enter your Gradescope email and password." };
  return { creds: { email, password } };
}

/**
 * POST { action: "connect", source }          -> school sign-in: opens a
 *                                                Chrome window (local only).
 * POST { action: "connect", source, fields }  -> saves a token / feed link /
 *                                                password after a test sync.
 * POST { action: "disconnect", source }       -> signs out and stops syncing.
 */
async function handlePOST(req: Request) {
  let body: { action?: unknown; source?: unknown; fields?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  await applyStoredCredentials();
  const setup = sourceSetups().find((s) => s.name === body.source);
  if (!setup) return NextResponse.json({ error: "unknown source" }, { status: 400 });
  const name = setup.name;

  if (body.action === "connect" && body.fields && typeof body.fields === "object") {
    const parsed = credentialsFrom(name, body.fields as Record<string, unknown>);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

    // Try it before keeping it: save, sync this one source, roll back on failure.
    const previous = await readCredentials(name);
    await saveCredentials(name, parsed.creds);
    if (name === "gradescope") await clearGradescopeSession();
    await applyStoredCredentials();
    try {
      await connectors.find((c) => c.name === name)!.fetchAssignments();
    } catch (err) {
      await saveCredentials(name, previous);
      await applyStoredCredentials();
      return NextResponse.json(
        { error: `That didn't work: ${(err as Error).message}` },
        { status: 400 },
      );
    }
    await setDisconnected(name, false);
    delete state.errors[name];
    return respond();
  }

  if (body.action === "connect") {
    if (setup.method !== "sso" || hosted) {
      return NextResponse.json({ error: "This source connects with the form." }, { status: 400 });
    }
    if (state.connecting && state.connecting !== name) {
      return NextResponse.json({ error: `Finish connecting ${state.connecting} first.` }, { status: 409 });
    }
    if (!state.connecting) {
      state.connecting = name;
      delete state.errors[name];
      // Deliberately not awaited: the person may take minutes (2FA).
      void connect(name)
        .then(() => {
          state.probe = { at: Date.now(), result: { ...state.probe?.result, [name]: true } };
        })
        .catch((err) => {
          state.errors[name] = (err as Error).message;
        })
        .finally(() => {
          state.connecting = null;
        });
    }
    return respond();
  }

  if (body.action === "disconnect") {
    if (state.connecting === name) {
      return NextResponse.json({ error: "Still connecting." }, { status: 409 });
    }
    if (setup.method === "sso") {
      await disconnect(name);
      state.probe = { at: Date.now(), result: { ...state.probe?.result, [name]: false } };
    } else {
      await saveCredentials(name, null);
      if (name === "gradescope") await clearGradescopeSession();
      // Also switches off anything set for it in .env.
      await setDisconnected(name, true);
    }
    delete state.errors[name];
    return respond();
  }

  return NextResponse.json({ error: 'action must be "connect" or "disconnect"' }, { status: 400 });
}

export function GET(req: Request) {
  return asVisitor(req, () => handleGET(req));
}

export function POST(req: Request) {
  return asVisitor(req, () => handlePOST(req));
}
