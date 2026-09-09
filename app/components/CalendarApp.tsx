"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AssignmentsResponse } from "@/app/lib/types";
import MonthGrid from "./MonthGrid";
import Agenda from "./Agenda";

export default function CalendarApp() {
  const [data, setData] = useState<AssignmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const now = new Date();
  const [view, setView] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [hideDone, setHideDone] = useState(false);
  const [showPrep, setShowPrep] = useState(false);

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/assignments${fresh ? "?fresh=1" : ""}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData((await res.json()) as AssignmentsResponse);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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

  const visible = useMemo(() => {
    if (!data) return [];
    return data.assignments.filter(
      (a) => (showPrep || a.kind !== "prep") && (!hideDone || !a.done),
    );
  }, [data, showPrep, hideDone]);

  const doneCount = data?.assignments.filter((a) => a.done).length ?? 0;
  const prepCount = data?.assignments.filter((a) => a.kind === "prep").length ?? 0;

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
            checked={hideDone}
            onChange={(e) => setHideDone(e.target.checked)}
          />
          hide completed ({doneCount})
        </label>
      </div>

      {loading && !data ? (
        <div className="spin">Fetching assignments from your feeds…</div>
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
