"use client";

import { useEffect, useState } from "react";

/** How far a sync has got: the sources being checked and those finished so far. */
export interface SyncProgress {
  sources: string[];
  finished: { name: string; count: number; error?: string }[];
}

const LABELS: Record<string, string> = {
  canvas: "Canvas",
  blackboard: "Blackboard",
  gradescope: "Gradescope",
};
const label = (name: string) => LABELS[name] ?? name;

/**
 * Full-page "please be patient" screen for the slow moments: checking your
 * connections, and the first fetch from Canvas, Blackboard and Gradescope.
 * Counts the seconds so it's clearly still working. With `progress`, also
 * shows a bar that fills as each source finishes, and which ones are done.
 */
export default function LoadingScreen({
  title,
  note = "Please be patient — this can take up to a minute.",
  progress,
}: {
  title: string;
  note?: string;
  progress?: SyncProgress | null;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const total = progress?.sources.length ?? 0;
  const done = progress?.finished.length ?? 0;
  // A sliver while starting, so the bar never looks stuck at empty.
  const percent = total ? Math.max(6, Math.round((done / total) * 100)) : 6;

  return (
    <div className="login" role="status" aria-live="polite">
      <div className="login-card loading-card">
        {!progress && <div className="spinner" aria-hidden="true" />}
        <h1>{title}</h1>
        <p className="sub">{note}</p>

        {progress && (
          <>
            <div
              className="progress"
              role="progressbar"
              aria-label="Sources checked"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={done}
            >
              <div className="progress-fill" style={{ width: `${percent}%` }} />
            </div>
            <ul className="progress-list">
              {progress.sources.map((name) => {
                const r = progress.finished.find((f) => f.name === name);
                return (
                  <li key={name} className={r ? (r.error ? "failed" : "done") : "waiting"}>
                    <span className="progress-mark" aria-hidden="true">
                      {r ? (r.error ? "!" : "✓") : "…"}
                    </span>
                    {label(name)}
                    <span className="progress-note">
                      {r ? (r.error ? "couldn't load" : `${r.count} found`) : "checking"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <p className="elapsed">{seconds}s</p>
      </div>
    </div>
  );
}
