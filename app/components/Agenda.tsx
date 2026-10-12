"use client";

import { useMemo } from "react";
import type { AssignmentDTO } from "@/app/lib/types";
import { KIND_META } from "@/app/lib/types";
import { formatDayLabel, formatTime, relativeDue } from "@/app/lib/dates";
import type { AssignmentKind } from "@/src/connectors/types";

const ORDER: AssignmentKind[] = ["exam", "assignment", "prep"];

interface Props {
  assignments: AssignmentDTO[];
  tz: string;
  onToggle: (id: string, done: boolean) => void;
}

export default function Agenda({ assignments, tz, onToggle }: Props) {
  const groups = useMemo(() => {
    const sorted = [...assignments].sort((a, b) =>
      (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999"),
    );
    return ORDER.map((kind) => ({
      kind,
      items: sorted.filter((a) => a.kind === kind),
    })).filter((g) => g.items.length > 0);
  }, [assignments]);

  return (
    <aside className="agenda">
      {groups.length === 0 && <div className="empty">Nothing due in range. 🎉</div>}
      {groups.map((g) => (
        <div key={g.kind}>
          <h2>
            {KIND_META[g.kind].label} ({g.items.length})
          </h2>
          {g.items.map((a) => {
            const rel = relativeDue(a.dueAt, tz);
            return (
              <div key={a.id} className={`row${a.done ? " done" : ""}`}>
                <input
                  type="checkbox"
                  checked={a.done}
                  onChange={(e) => onToggle(a.id, e.target.checked)}
                />
                <div className="body">
                  <div className="title">
                    {a.url ? (
                      <a
                        href={a.url}
                        target="_blank"
                        rel="noreferrer"
                        className="open-link"
                        title={`Open on ${a.source === "gradescope" ? "Gradescope" : a.source === "canvas" ? "Canvas" : "Blackboard"}`}
                      >
                        {a.title}
                      </a>
                    ) : (
                      a.title
                    )}
                  </div>
                  <div className="meta">
                    <span
                      className="tag"
                      style={{ background: KIND_META[a.kind].color }}
                    >
                      {KIND_META[a.kind].short}
                    </span>
                    <span>{a.course}</span>
                    {a.dueAt && (
                      <span
                        className={`due${rel.startsWith("overdue") ? " overdue" : ""}`}
                      >
                        {formatDayLabel(a.dueAt, tz)}
                        {!a.allDay && ` · ${formatTime(a.dueAt, tz)}`} · {rel}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </aside>
  );
}
