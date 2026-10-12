"use client";

import { useEffect, useState } from "react";
import LoadingScreen from "@/app/components/LoadingScreen";

/**
 * Where the "Send to CanBlack" bookmark (see CanvasHelper.tsx) lands. The
 * bookmark runs on the student's own signed-in Canvas tab, asks Canvas for
 * their calendar feed link (/api/v1/users/self/profile -> calendar.ics),
 * and comes here with it in the URL fragment — never sent to any server's
 * logs. This page hands it to the normal Connect flow (which test-syncs it)
 * and goes back to the calendar.
 */
export default function ConnectCanvasPage() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const icsUrl = params.get("ics") ?? "";
    const from = params.get("from") ?? "";
    // Drop the link from the address bar / history right away.
    history.replaceState(null, "", window.location.pathname);

    let ok = false;
    try {
      const ics = new URL(icsUrl);
      ok = ics.protocol === "https:" && /^\/feeds\/calendars\/[^/]+\.ics$/.test(ics.pathname);
    } catch {
      ok = false;
    }
    if (!ok) {
      setError("That didn't look like a Canvas calendar link. Open Canvas, sign in, and click the bookmark again.");
      return;
    }

    void (async () => {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "connect",
          source: "canvas",
          fields: { icsUrl, baseUrl: /^https:\/\//.test(from) ? from : undefined },
        }),
      });
      if (res.ok) {
        window.location.replace("/");
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? `Couldn't connect Canvas (HTTP ${res.status}).`);
    })();
  }, []);

  if (!error) {
    return (
      <main className="wrap">
        <LoadingScreen title="Connecting Canvas" note="Please be patient — checking your Canvas calendar." />
      </main>
    );
  }
  return (
    <main className="wrap">
      <div className="login">
        <div className="login-card">
          <h1>Canvas didn&apos;t connect</h1>
          <p className="sub">{error}</p>
          <a className="primary" href="/" style={{ display: "block", textAlign: "center", textDecoration: "none" }}>
            Back to connections
          </a>
        </div>
      </div>
    </main>
  );
}
