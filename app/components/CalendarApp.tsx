"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AssignmentsResponse, AssignmentsStreamEvent } from "@/app/lib/types";
import MonthGrid from "./MonthGrid";
import Agenda from "./Agenda";
import LoadingScreen, { type SyncProgress } from "./LoadingScreen";

export default function CalendarApp({
  fresh = false,
  needsAttention,
  onManage,
}: {
  /** Skip the server's cache on first load (e.g. right after connecting). */
  fresh?: boolean;
  /** A source still needs connecting -- shows the link in red. */
  needsAttention: boolean;
  /** Opens the Connections screen. */
  onManage: () => void;
}) {
  const [data, setData] = useState<AssignmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const now = new Date();
  const [view, setView] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [hideDone, setHideDone] = useState(false);
  const [showPrep, setShowPrep] = useState(false);
  const [hideStudy, setHideStudy] = useState(false);
  const [hideOverdue, setHideOverdue] = useState(false);
  const [progress, setProgress] = useState<SyncProgress | null>(null);

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    setError(null);
    setProgress(null);
    try {
      setData(await fetchWithProgress(fresh, setProgress));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }, []);

  useEffect(() => {
    void load(fresh);
  }, [load, fresh]);

  const toggle = useCallback(async (id: string, done: boolean) => {
    setData((d) =>
      d
        ? { ...d, assignments: d.assignments.map((a) => (a.id === id ? { ...a, done } : a)) }
        : d,
    );
    try {
      await fetch("/api/completion", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, done }),
      });
    } catch {
      // revert on failure
      setData((d) =>
        d
          ? {
              ...d,
              assignments: d.assignments.map((a) =>
                a.id === id ? { ...a, done: !done } : a,
              ),
            }
          : d,
      );
    }
  }, []);

  const tz = data?.timezone ?? "UTC";

  // Past due and not handed in or ticked off.
  const isOverdue = (a: AssignmentsResponse["assignments"][number]) =>
    Boolean(a.dueAt) && new Date(a.dueAt!).getTime() < Date.now() && !a.submitted && !a.done;

  const visible = useMemo(() => {
    if (!data) return [];
    return data.assignments.filter(
      (a) =>
        (showPrep || a.kind !== "prep") &&
        (!hideStudy || a.kind !== "exam") &&
        (!hideDone || !a.done) &&
        (!hideOverdue || !isOverdue(a)),
    );
  }, [data, showPrep, hideStudy, hideDone, hideOverdue]);

  // A source that failed because the school sign-in is missing/expired.
  const needsSignIn = Boolean(
    data?.sources.some((s) => s.error && /not signed in|sign-in has expired/i.test(s.error)),
  );

  const doneCount = data?.assignments.filter((a) => a.done).length ?? 0;
  const prepCount = data?.assignments.filter((a) => a.kind === "prep").length ?? 0;
  const studyCount = data?.assignments.filter((a) => a.kind === "exam").length ?? 0;
  const overdueCount = data?.assignments.filter(isOverdue).length ?? 0;

  return (
    <>
      <div className="topbar">
        <h1>CanBlackHomeScraper</h1>
        <div className="sources">
          {loading && !data ? (
            "loading…"
          ) : error ? (
            <span className="err">error: {error}</span>
          ) : data ? (
            <>
              {data.sources.map((s, i) => (
                <span key={s.name}>
                  {i > 0 && " · "}
                  {s.error ? (
                    <span className="err" title={s.error}>
                      {s.name} failed
                    </span>
                  ) : (
                    `${s.name} ${s.count}`
                  )}
                </span>
              ))}
              {" · "}
              <button
                onClick={() => load(true)}
                style={{
                  background: "transparent",
                  border: "1px solid var(--border)",
                  color: "inherit",
                  borderRadius: 5,
                  padding: "1px 7px",
                  cursor: "pointer",
                }}
              >
                refresh
              </button>
              {" · "}
              <button
                onClick={onManage}
                className={`linkbtn${needsAttention || needsSignIn ? " err" : ""}`}
              >
                connections
              </button>
            </>
          ) : null}
        </div>
      </div>

      <div className="toolbar">
        <label>
          <input
            type="checkbox"
            checked={showPrep}
            onChange={(e) => setShowPrep(e.target.checked)}
          />
          show prep &amp; reading ({prepCount})
        </label>
        <label>
          <input
            type="checkbox"
            checked={hideStudy}
            onChange={(e) => setHideStudy(e.target.checked)}
          />
          hide must study ({studyCount})
        </label>
        <label>
          <input
            type="checkbox"
            checked={hideDone}
            onChange={(e) => setHideDone(e.target.checked)}
          />
          hide completed ({doneCount})
        </label>
        <label>
          <input
            type="checkbox"
            checked={hideOverdue}
            onChange={(e) => setHideOverdue(e.target.checked)}
          />
          hide overdue ({overdueCount})
        </label>
      </div>

      {loading && !data ? (
        <LoadingScreen
          title="Loading your assignments"
          note="Checking Canvas, Blackboard and Gradescope."
          progress={progress}
        />
      ) : (
        <div className="layout">
          <MonthGrid
            assignments={visible}
            tz={tz}
            year={view.y}
            month={view.m}
            onPrev={() =>
              setView((v) => (v.m === 0 ? { y: v.y - 1, m: 11 } : { ...v, m: v.m - 1 }))
            }
            onNext={() =>
              setView((v) => (v.m === 11 ? { y: v.y + 1, m: 0 } : { ...v, m: v.m + 1 }))
            }
            onToday={() => setView({ y: now.getFullYear(), m: now.getMonth() })}
            onToggle={toggle}
          />
          <Agenda assignments={visible} tz={tz} onToggle={toggle} />
        </div>
      )}
    </>
  );
}

/**
 * Loads assignments from the streaming endpoint, reporting each source as it
 * finishes. Falls back to the plain request if streaming isn't available.
 */
async function fetchWithProgress(
  fresh: boolean,
  onProgress: (p: SyncProgress) => void,
): Promise<AssignmentsResponse> {
  const params = new URLSearchParams({ stream: "1" });
  if (fresh) params.set("fresh", "1");
  const res = await fetch(`/api/assignments?${params}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  if (!res.body) {
    const plain = await fetch(`/api/assignments${fresh ? "?fresh=1" : ""}`);
    if (!plain.ok) throw new Error(`HTTP ${plain.status}`);
    return (await plain.json()) as AssignmentsResponse;
  }

  let progress: SyncProgress = { sources: [], finished: [] };
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffered += value;
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as AssignmentsStreamEvent;
      if (event.type === "start") {
        progress = { sources: event.sources, finished: [] };
        onProgress(progress);
      } else if (event.type === "source") {
        progress = { ...progress, finished: [...progress.finished, event.report] };
        onProgress(progress);
      } else if (event.type === "result") {
        return event.data;
      } else {
        throw new Error(event.message);
      }
    }
    if (done) throw new Error("The connection closed before loading finished");
  }
}
