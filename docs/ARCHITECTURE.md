# Architecture

```
                 ┌───────────────────────────────────────────┐
                 │                connectors/                 │
   Canvas API ──▶│  canvas.ts     ─┐                          │
   .ics feed  ──▶│  icsFeed.ts    ─┼─▶  Assignment[]  (one    │
   Playwright ──▶│  gradescope.ts ─┤     normalised shape)    │
   Playwright ──▶│  blackboard.ts ─┘                          │
                 └───────────────────────┬───────────────────┘
                                         │
                          core/aggregate.ts  (merge, de-dupe, sort)
                                         │
                    ┌────────────────────┼────────────────────┐
                    ▼                    ▼                     ▼
              src/cli.ts           core/ics.ts           web/ (later)
          "what's due" list     unified .ics feed      calendar UI + API
```

## The contract every connector implements

`src/connectors/types.ts`:

```ts
interface Connector {
  name: SourceName;                       // "canvas" | "gradescope" | "blackboard"
  isConfigured(): boolean;                // are the needed env vars present?
  fetchAssignments(): Promise<Assignment[]>;
}

interface Assignment {
  id: string;            // stable & source-prefixed, e.g. "canvas:12345"
  source: SourceName;
  course: string;
  title: string;
  dueAt: string | null;  // ISO 8601, or null if undated
  url: string | null;
  points: number | null;
  submitted: boolean;    // best-effort; false if unknown
  raw?: unknown;         // original payload, for debugging
}
```

## Why connectors, not one big scraper

- Each platform breaks differently and on its own schedule. Isolated files = isolated fixes.
- Canvas should use its API (stable, fast, allowed). Only Gradescope *must* be scraped.
- New source later (e.g. Brightspace, a department SharePoint) = one new file.

## Data flow for Milestone 1

1. `cli.ts` loads config, instantiates every configured connector.
2. Runs `fetchAssignments()` for each in parallel; a failing connector logs and yields `[]`.
3. `aggregate()` concatenates, de-dupes (same title + same day + same course), sorts by `dueAt`.
4. Prints a grouped list: Overdue / Today / This week / Later.

## Later

- `core/store.ts` — cache results (SQLite) so the UI is instant and scrapes run on a cron.
- `web/` — Next.js app: calendar view, per-course filter, `/api/feed.ics`.
- `core/study.ts` — ranking: `priority = f(daysUntilDue, points, estimatedEffort, submitted)`.
