# What I need from you to build each connector

Fill in as much as you can. The **bold** items are blockers for Milestone 1.

---

## 0. Scope (one answer changes the whole design)

- [ ] Is this **just for you**, or will classmates log in too?
      (Just you = simplest & safest. Multi-user = we need real credential encryption,
      a hosted server, and a ToS/FERPA think — see docs/SECURITY.md.)
- [ ] Where do you want it to run? (your laptop only / a cheap VPS / Vercel+DB / other)

---

## 1. Your school's login flow  ← the single most important thing

For **each** of Canvas and Blackboard, tell me what happens when you click "Login":

- [ ] Does it go straight to a username/password box **on that site**?
- [ ] Or does it **redirect to a school sign-in page** (e.g. `login.myschool.edu`,
      Microsoft, Google, Okta, Duo, Shibboleth)?
- [ ] Is there **2-factor / Duo push / an authenticator app**?
- [ ] The domains involved, e.g. `canvas.myschool.edu`, `blackboard.myschool.edu`,
      and the SSO domain you land on.

> Why it matters: SSO + 2FA means we can't do a silent scripted login. The workaround
> is a one-time browser sign-in where you complete 2FA yourself and we reuse the saved
> session — doable, but it changes the code.

---

## 2. Canvas  (**blocker**)

- [ ] Your Canvas base URL: `https://__________.instructure.com` (or `canvas.myschool.edu`)
- [ ] A **personal access token**:
      Canvas → **Account → Settings → "+ New Access Token"** → copy the token.
      (Purpose: "CanBlackHomeScraper". Leave expiry blank or set a date.)
      Paste it into `.env` as `CANVAS_TOKEN`, don't paste it in chat.
- [ ] If your school **disabled** personal tokens: instead grab the calendar feed —
      Canvas → **Calendar → "Calendar Feed"** (bottom-right) → copy the `.ics` URL
      into `.env` as `CANVAS_ICS_URL`.

## 3. Blackboard  (**blocker** — pick the easiest that works)

- [ ] **Best:** Blackboard → **Calendar → "Get External Calendar Link"** → copy the
      `.ics` URL into `.env` as `BLACKBOARD_ICS_URL`. Done.
- [ ] If there's no such link: which Blackboard is it —
      **"Learn Ultra"** (modern, left nav rail) or **"Original"** (older, tabs at top)?
- [ ] If scraping is needed: the URL of your Blackboard "Courses" or "Assignments/Due
      Dates" page, and a **saved copy of that page's HTML** with personal details you
      don't want shared blanked out (File → Save Page As → "Webpage, complete").

## 4. Gradescope  (**blocker** — no API, must scrape)

Both sign-in methods are supported in code — you just pick one in `.env`:

- **Email + password:** set `GRADESCOPE_EMAIL` / `GRADESCOPE_PASSWORD`. Runs headless.
- **School SSO** ("Log in with School Credentials"): set `GRADESCOPE_SSO=true`, leave
  email/password blank. First run opens a browser window; you sign in once (with
  2FA), then the session is reused. `npm run due -- --relogin` reopens it if it expires.

Still needed to finish the scraper:

- [ ] A **saved copy of the HTML** of (a) your dashboard (`gradescope.com/account`)
      and (b) one course page that lists assignments — so the table selectors can be
      pinned to the real markup. Blank out anything private.
- [ ] _Or_ just fill in one method above and run `npm run due`; paste me any error
      and we fix the selectors from there.

## 5. Nice-to-have

- [ ] Your timezone (e.g. `America/New_York`) for correct due-time display.
- [ ] A screenshot of each "assignments" view so the output list matches what you expect.
- [ ] Any courses you want **excluded** (old/cross-listed sections).

---

### How to share files safely

- Put saved HTML / screenshots in a folder and drag them into the chat, **or**
- commit them under `samples/` in a **private** repo (this one is private by default).
- **Never** paste tokens, passwords, or session cookies into chat — put them in `.env`,
  which is git-ignored.
