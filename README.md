# CanBlackHomeScraper

One dashboard + one calendar for everything due across **Canvas**, **Blackboard**, and **Gradescope**.

## Roadmap

1. **Milestone 1 — done:** pull assignments from all sources into one list (`npm run due`).
2. **Milestone 2 — in progress:** web calendar with a checkbox per assignment. ← _here_
3. **Milestone 3:** study suggestions (prioritise by due date, weight, time-to-complete).

## How it gets the data

| Source | Preferred method | Fallback |
| --- | --- | --- |
| Canvas | Official REST API + personal access token | iCal calendar feed |
| Blackboard | iCal "external calendar link" | Headless-browser scrape (Playwright) |
| Gradescope | Headless-browser login + scrape (no public API) | Canvas, if your school syncs it in |

Each source is a **connector** (`src/connectors/`) returning the same normalised
`Assignment`. `src/core/collect.ts` merges + de-dupes them; both the CLI and the
web app consume that.

## Quick start

```bash
npm install
npx playwright install chromium      # only for Gradescope / Blackboard scraping
cp .env.example .env                  # then fill it in — see docs/INFO-NEEDED.md
```

**Web app** (calendar + checkboxes):

```bash
npm run dev        # http://localhost:3000
```

The app opens on a **Connections screen** until your sources are connected.
Each school sign-in source has its own **Connect** button: it opens a Chrome
window on this computer for that site (NetID + 2FA; pick your school on
Gradescope), and the row shows **✓ Connected** when it's done. The **×** next to
it disconnects that source and stops syncing it. Reopen the screen from the
calendar's "connections" link. `npm run login [canvas|blackboard|gradescope]`
does the same from the terminal.

**CLI** (terminal list):

```bash
npm run due            # what's due, grouped MUST STUDY / ASSIGNMENTS
npm run due -- --all   # include prep & reading
npm run feed           # write a combined calendar.ics
```

## Layout

```
app/                Next.js web app (calendar UI + /api routes)
  api/assignments   GET  -> merged, de-duped assignments + completion state
  api/completion    POST -> tick / untick one assignment
src/connectors/     canvas · blackboard · gradescope · icsFeed
src/core/           collect · aggregate · classify · icalParse · ics · cache
src/cli.ts          the `npm run due` command
lib/store.ts        completion state -> .data/completion.json  (single-user, file-backed)
docs/               INFO-NEEDED · ARCHITECTURE · SECURITY
```

## Status

Canvas + Blackboard work via their calendar feeds. Gradescope's scraper is written
but its selectors are unverified — needs one real login or a saved copy of the
dashboard HTML. See [docs/INFO-NEEDED.md](docs/INFO-NEEDED.md).

Completion state is a local JSON file — fine for one person on one machine. Multi-user
needs a real database and an auth story: [docs/SECURITY.md](docs/SECURITY.md).

## Security note

This tool handles your school logins. Read [docs/SECURITY.md](docs/SECURITY.md) before
running it anywhere but your own machine, and before letting a classmate use it.
