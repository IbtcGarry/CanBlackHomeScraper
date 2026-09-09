# CanBlackHomeScraper

One dashboard + one calendar for everything due across **Canvas**, **Blackboard**, and **Gradescope**.

## Roadmap

1. **Milestone 1 (now):** pull assignments from all three sources and show a single "what's due" list. ← _we are here_
2. **Milestone 2:** unified calendar (web UI + downloadable `.ics` feed).
3. **Milestone 3:** study suggestions (prioritise by due date, weight, and time-to-complete).

## How it gets the data

| Source | Preferred method | Fallback |
| --- | --- | --- |
| Canvas | Official REST API + personal access token | iCal calendar feed |
| Blackboard | iCal "external calendar link" | Headless-browser scrape (Playwright) |
| Gradescope | Headless-browser login + scrape (no public API) | Canvas, if your school syncs Gradescope into it |

Each source is a **connector** (`src/connectors/`) that returns the same normalised `Assignment` shape.
Adding/removing a source never touches the rest of the app.

## Quick start

```bash
npm install
npx playwright install chromium      # only needed for Gradescope / Blackboard scraping
cp .env.example .env                  # then fill in .env  (see docs/INFO-NEEDED.md)
npm run due                          # prints everything due, soonest first
```

## Status

Scaffold only. Canvas connector is implemented against the real API; Gradescope and
Blackboard connectors have working skeletons with the site-specific selectors/flows
marked `TODO` — those need one real login to finish. See [docs/INFO-NEEDED.md](docs/INFO-NEEDED.md).

## Security note

This tool handles your school logins. Read [docs/SECURITY.md](docs/SECURITY.md) before
you run it anywhere other than your own machine, and before you let a classmate use it.
