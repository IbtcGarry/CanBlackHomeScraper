"use client";

import { useMemo } from "react";
import type { AssignmentDTO } from "@/app/lib/types";
import { KIND_META } from "@/app/lib/types";
import { buildMonthGrid, dayKey, todayKey, ymd } from "@/app/lib/dates";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

interface Props {
  assignments: AssignmentDTO[];
  tz: string;
  year: number;
  month: number; // 0-indexed
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  onToggle: (id: string, done: boolean) => void;
}

export default function MonthGrid({
  assignments, tz, year, month, onPrev, onNext, onToday, onToggle,
}: Props) {
  const cells = useMemo(() => buildMonthGrid(year, month), [year, month]);
  const today = todayKey(tz);

  const byDay = useMemo(() => {
    const map = new Map<string, AssignmentDTO[]>();
    for (const a of assignments) {
      if (!a.dueAt) continue;
      const key = dayKey(a.dueAt, tz);
      let list = map.get(key);
      if (!list) map.set(key, (list = []));
      list.push(a);
    }
    for (const list of map.values()) {
      list.sort((x, y) => (x.dueAt ?? "").localeCompare(y.dueAt ?? ""));
    }
    return map;
  }, [assignments, tz]);

  return (
    <div className="cal">
      <div className="cal-head">
        <strong>
          {MONTHS[month]} {year}
        </strong>
        <div className="btns">
          <button onClick={onPrev}>‹</button>
          <button onClick={onToday}>Today</button>
          <button onClick={onNext}>›</button>
        </div>
      </div>

      <div className="grid">
        {DOW.map((d) => (
          <div key={d} className="dow">
            {d}
          </div>
        ))}

        {cells.map((date) => {
          const key = ymd(date);
          const inMonth = date.getMonth() === month;
          const items = byDay.get(key) ?? [];
          return (
            <div
              key={key}
              className={`cell${inMonth ? "" : " dim"}${key === today ? " today" : ""}`}
            >
              <div className="num">{date.getDate()}</div>
              {items.map((a) => (
                <Chip key={a.id} a={a} onToggle={onToggle} />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Chip({
  a,
  onToggle,
}: {
  a: AssignmentDTO;
  onToggle: (id: string, done: boolean) => void;
}) {
  return (
    <div
      className={`chip${a.done ? " done" : ""}`}
      style={{ ["--k" as string]: KIND_META[a.kind].color }}
    >
      <input
        type="checkbox"
        checked={a.done}
        onChange={(e) => onToggle(a.id, e.target.checked)}
        title="Mark complete"
      />
      {a.url ? (
        <a className="t" href={a.url} target="_blank" rel="noreferrer" title={`${a.course} — ${a.title}`}>
          {a.title}
        </a>
      ) : (
        <span className="t" title={`${a.course} — ${a.title}`}>
          {a.title}
        </span>
      )}
    </div>
  );
}
