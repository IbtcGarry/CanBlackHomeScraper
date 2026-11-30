# CanBlack: One Dashboard for Canvas, Blackboard and Gradescope

**Live site:** https://canblackhomescraper.vercel.app · **Mobile version:** [CanBlackHomeScraperMobile](https://github.com/IbtcGarry/CanBlackHomeScraperMobile)

At UIC, my classes post assignments across three different sites: Canvas, Blackboard and
Gradescope. Checking all three every day was easy to forget, so I built CanBlack. It signs in to
each platform, pulls every assignment into one list, and shows it as a calendar and agenda you
can check off as you go.

<p align="center"><img src="public/uic-logo.png" alt="UIC logo used on the CanBlack front page" width="160"/></p>

## Features

- **One calendar for everything:** a month grid and an agenda that merge Canvas, Blackboard and Gradescope assignments, with duplicates removed.
- **Smart grouping:** items are sorted into MUST STUDY (exams and quizzes), ASSIGNMENTS and PREP, with filters to hide completed or overdue work.
- **Checkboxes that stick:** mark an assignment done and it stays crossed off after a refresh.
- **One school sign-in:** a single UIC SSO login (with 2FA) can be shared across all three sites instead of logging in three times.
- **Connections screen:** connect each platform from the website; credentials are stored encrypted.
- **Live progress:** the loading screen streams real progress while each source syncs.
- **Command-line mode:** `npm run due` prints what's due in the terminal, and `npm run feed` exports a combined `.ics` calendar file.

## Tech Stack

| Layer | Tools |
|---|---|
| Web app | Next.js 16 (App Router), React 19, TypeScript |
| Scraping | Playwright (headless Chrome) and node-html-parser |
| Data sources | Canvas REST API, Blackboard and Canvas calendar (.ics) feeds, Gradescope pages |
| Storage | Supabase (Postgres) for encrypted sessions and completion state |
| Hosting | Vercel |

## How It Works

Each platform has its own **connector** that turns its data into the same `Assignment` shape.
The app runs every connector in parallel, merges and de-duplicates the results, and sends them
to the calendar UI. If one site fails, the others still load.

```mermaid
flowchart LR
    C[Canvas API / .ics feed] --> CC[canvas.ts]
    B[Blackboard .ics feed / Playwright] --> BC[blackboard.ts]
    G[Gradescope via Playwright] --> GC[gradescope.ts]
    CC --> A[aggregate.ts<br/>merge, de-dupe, sort]
    BC --> A
    GC --> A
    A --> CLI[CLI: what's due]
    A --> ICS[Combined .ics feed]
    A --> WEB[Next.js calendar app]
```

More detail is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and how credentials are handled
is in [docs/SECURITY.md](docs/SECURITY.md).

## How I Built It

I designed the project around connectors from the start, because each platform breaks in its own
way: Canvas has an official API, Blackboard offers a calendar feed, and Gradescope has no API at
all, so it has to be scraped with a headless browser. Milestone 1 was a command-line tool that
printed everything due. Milestone 2 turned it into a Next.js web app with a calendar, an agenda
and checkboxes, reusing the same connectors. After that I added shared school sign-in, a
connections screen and encrypted storage so the app could run hosted on Vercel instead of only on
my laptop.

## Timeline

| Date | Milestone |
|---|---|
| Sep 9, 2026 | Built the connectors and CLI, split work into MUST STUDY / ASSIGNMENTS / PREP, added Gradescope login, and shipped the calendar web app (Milestone 2) |
| Sep 23, 2026 | Added one shared UIC SSO login across Canvas, Blackboard and Gradescope |
| Oct 12, 2026 | Added the connections screen, hosted sessions, faster sync with a progress bar, and the UIC red-and-white theme |

## Bugs Fixed and Challenges

- **Wrong due dates:** all-day events from calendar feeds showed up on the wrong day, and the feeds included non-assignment noise. I fixed the date handling and filtered the noise out.
- **Logging in three times:** each site asked for its own UIC login and 2FA. I made the connectors share one saved browser session, so one sign-in covers all three.
- **Slow Blackboard sync:** Blackboard was waiting out 30-second timeouts on UIC's hidden login form. Skipping those waits and loading Gradescope course pages in parallel made syncing much faster.
- **Old courses showing up:** Gradescope listed every past course, so I limited it to the current term.
- **Build errors in Next.js:** Turbopack couldn't resolve the `.js` import paths in the shared code, so I switched to extensionless imports.

## Run It Locally

```bash
git clone https://github.com/IbtcGarry/CanBlackHomeScraper.git
cd CanBlackHomeScraper
npm install
cp .env.example .env   # fill in the sources you use
npm run dev            # web app at http://localhost:3000
npm run due            # or: what's due, in the terminal
```
