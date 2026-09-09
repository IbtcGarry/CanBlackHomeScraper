import type { Assignment } from "../connectors/types.js";

/** Build a single VALARM-free iCalendar feed from aggregated assignments. */
export function buildIcs(items: Assignment[], name = "CanBlackHomeScraper"): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CanBlackHomeScraper//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escapeText(name)}`,
  ];

  const stamp = toIcsDate(new Date().toISOString());
  for (const a of items) {
    if (!a.dueAt) continue;
    const due = toIcsDate(a.dueAt);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${a.id}@canblackhomescraper`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${due}`,
      `DTEND:${due}`,
      `SUMMARY:${escapeText(`${a.title} — ${a.course}`)}`,
      `DESCRIPTION:${escapeText(describe(a))}`,
      ...(a.url ? [`URL:${a.url}`] : []),
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

function describe(a: Assignment): string {
  const bits = [`Source: ${a.source}`];
  if (a.points != null) bits.push(`Points: ${a.points}`);
  bits.push(`Submitted: ${a.submitted ? "yes" : "no / unknown"}`);
  if (a.url) bits.push(a.url);
  return bits.join("\n");
}

function toIcsDate(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeText(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

/** RFC 5545 says fold lines longer than 75 octets. */
function fold(line: string): string {
  if (line.length <= 75) return line;
  const out: string[] = [];
  let rest = line;
  out.push(rest.slice(0, 75));
  rest = rest.slice(75);
  while (rest.length > 74) {
    out.push(" " + rest.slice(0, 74));
    rest = rest.slice(74);
  }
  if (rest) out.push(" " + rest);
  return out.join("\r\n");
}
