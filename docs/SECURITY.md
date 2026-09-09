# Security & legal notes

This project handles school account access. Take these seriously before going past
"runs on my own laptop".

## Credentials

- `.env` is git-ignored. Never commit tokens, passwords, or cookies.
- Prefer **tokens and iCal URLs** over passwords. A Canvas token can be revoked from
  Canvas settings without changing your password; a leaked password can't.
- The scrapers reuse a saved browser session (`.auth/`) so your password is typed once,
  locally, and not stored in plaintext beyond `.env`. `.auth/` is git-ignored.

## If classmates will use it

This moves you from "personal tool" to "service that stores other people's school
credentials", which is a different risk category:

- You must **encrypt credentials at rest** (per-user key, not one global secret) and
  serve only over HTTPS.
- Check each platform's Terms of Service. Automated access with the user's own
  credentials for personal aggregation is the low-risk case; a third party collecting
  many students' credentials is not. Canvas has an official API and is fine to use with
  a token. Gradescope scraping is a grey area — do it on behalf of the logged-in user
  only, at a low request rate.
- Student assignment data is an education record. If you store other students' data,
  **FERPA**-style expectations apply even if you're a student: get consent, let people
  delete their data, don't share it.
- Rate-limit and cache. Don't hammer school servers; scrape on a schedule (e.g. every
  few hours), not on every page load.

## Recommended path

Ship Milestone 1 as a **local CLI / single-user app** for yourself. Only build the
multi-user hosted version once the connectors are solid and you've read the ToS.
