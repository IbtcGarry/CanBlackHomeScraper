"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ConnectionDTO, SessionResponse } from "@/app/lib/types";
import CalendarApp from "./CalendarApp";
import ConnectionsScreen from "./ConnectionsScreen";
import LoadingScreen from "./LoadingScreen";

const POLL_MS = 2000;

/** Every source you haven't switched off is connected. */
const allSet = (s: SessionResponse) =>
  s.connections.some((c) => c.status === "connected") &&
  s.connections.every((c) => c.status === "connected" || c.turnedOff);

/**
 * Shows the Connections screen until your sources are connected, then the
 * calendar. The calendar's "connections" link brings the screen back.
 */
export default function SessionGate() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [view, setView] = useState<"connections" | "calendar" | null>(null);
  // Bumped whenever a connection changes, so the calendar refetches fresh.
  const [changes, setChanges] = useState(0);
  const wasConnecting = useRef(false);

  const apply = useCallback((next: SessionResponse) => {
    if (wasConnecting.current && !next.connecting) setChanges((n) => n + 1);
    wasConnecting.current = Boolean(next.connecting);
    setSession(next);
    // First answer decides where to start.
    setView((v) => v ?? (allSet(next) ? "calendar" : "connections"));
  }, []);

  const check = useCallback(
    async (fresh = false) => {
      try {
        const res = await fetch(`/api/session${fresh ? "?fresh=1" : ""}`);
        apply((await res.json()) as SessionResponse);
      } catch {
        // Keep showing the last known state; the next poll or click retries.
      }
    },
    [apply],
  );

  const post = useCallback(
    async (action: "connect" | "disconnect", c: ConnectionDTO) => {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, source: c.name }),
      });
      if (res.ok) {
        apply((await res.json()) as SessionResponse);
        if (action === "disconnect") setChanges((n) => n + 1);
      } else {
        void check();
      }
    },
    [apply, check],
  );

  /** Connects with a form's fields; resolves to an error message or null. */
  const submitForm = useCallback(
    async (c: ConnectionDTO, fields: Record<string, string>): Promise<string | null> => {
      try {
        const res = await fetch("/api/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "connect", source: c.name, fields }),
        });
        const body = (await res.json()) as SessionResponse & { error?: string };
        if (!res.ok) return body.error ?? `HTTP ${res.status}`;
        apply(body);
        setChanges((n) => n + 1);
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    },
    [apply],
  );

  useEffect(() => {
    void check();
  }, [check]);

  // Coming back to this tab after connecting Canvas in another one.
  useEffect(() => {
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [check]);

  // While a Chrome sign-in window is open, poll until it lands or fails.
  useEffect(() => {
    if (!session?.connecting) return;
    const t = setInterval(() => void check(), POLL_MS);
    return () => clearInterval(t);
  }, [session?.connecting, check]);

  // Before the first answer: checking every connection can take a while.
  if (view === null) return <LoadingScreen title="Checking your connections" />;

  if (view !== "calendar") {
    return (
      <ConnectionsScreen
        session={view ? session : null}
        onConnect={(c) => void post("connect", c)}
        onSubmitForm={submitForm}
        onDisconnect={(c) => void post("disconnect", c)}
        onDone={() => setView("calendar")}
      />
    );
  }

  return (
    <CalendarApp
      // Remount (and refetch, skipping the cache) after a connection changes.
      key={changes}
      fresh={changes > 0}
      needsAttention={session ? !allSet(session) : false}
      onManage={() => {
        setView("connections");
        void check(true);
      }}
    />
  );
}
