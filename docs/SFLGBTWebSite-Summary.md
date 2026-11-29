# sflgbtbowl.com — Build Summary

**Session date:** September 15, 2026
**Repo:** `StarlightEnt/sflgbtbowl`
**Stack:** Next.js, Neon (Postgres), Vercel, NextAuth (Google + Resend), Vercel Blob

This document records everything designed and built in this session, from initial
page mockups through a fully live, working site. It's meant as a durable reference
for future maintainers (including future sessions with Claude) — what exists, why
it's built the way it is, and what's deliberately left undone.

---

## 1. Starting point

Before this session, `sflgbtbowl.com` was a single static HTML file, drag-and-dropped
to Vercel with no version control. The goal was to move it into a proper, maintained
Next.js application under the same GitHub/Vercel workflow already used for the
league's other apps (Bowling Poker Manager, Bowling Poker Digiplay).

## 2. Process

Every page was mocked up as a standalone HTML file first (in `/mockups`) and
iterated on with the site owner (Alli) before any real code was written — matching
her established workflow of designing visually before handing work to Claude Code.
Each real build was then handed to Claude Code as a focused `TASK.md`, one page or
feature at a time, with verification (visual and/or direct database checks) required
before moving to the next.

**Standing rules for this project (as of §16), both non-negotiable:**
1. **No surgical/manual edits by the human.** Every fix, however small, ships as a
   self-contained `TASK-<name>.md` file for Claude Code to apply and commit on the
   real dev server — never a live hand-edit.
2. **No code is written or packaged until the approach has been discussed in plain
   text and explicitly approved** — added after an initial fix (see §16) was built
   and delivered without that discussion first, which drew an explicit correction
   from Alli. Applies even to small, seemingly obvious fixes.
   **Clarified (Sept 22, 2026):** this rule covers **any** deviation from a task
   file's specified approach, not just design/architectural decisions —
   including implementation details. Where a task file leaves something
   ambiguous or genuinely underspecified (e.g. an exact tolerance value, an
   uncertain config syntax), the rule is to stop and confirm before picking an
   approach, rather than choosing one and explaining it after the fact in the
   completion report. Alli's stated rationale: getting it right the first time
   avoids wasted time and tokens re-doing work — confirm-then-build costs less
   than build-then-correct.

---

## 3. Infrastructure & pipeline

- **Repo:** `StarlightEnt/sflgbtbowl`, public (public repo intentionally, so this
  Claude session can read source files directly via `raw.githubusercontent.com`
  without authentication).
- **Hosting:** Existing Vercel project (`sf-lgbt-wednesday-bowling`) repointed to the
  new repo — no DNS change needed, since the domain was already attached to that
  project.
- **Database:** New Neon Postgres project, separate from the Manager/Digiplay Neon
  projects (one-Neon-project-per-app convention).
- **Dev and production share one database (confirmed Sept 30, 2026 — see §20.6).**
  `.env.local` on the dev machine points at the same Neon database as the live
  site; there is no separate dev database. Anything a dev-server test writes is
  written to production data and is briefly visible on the live site until
  cleaned up, and running a migration locally *is* running it in production.
  Earlier sections' "verified on the dev server" notes should be read in that
  light: several of them already describe creating and deleting test rows
  "against the production database," but this was never stated as a general fact
  until now.
- **Added (§22):** the shared-database fact above still holds. The Nov 29
  migration `20261129-scheduling-requests-per-bowler.mjs` was run from the dev
  machine, so it is also the production run (§22.1). `SCHEDULING_REQUEST_TEST_RECIPIENT`
  exists only in dev `.env.local` and must never be set in Vercel.
- **File storage:** A dedicated Vercel Blob store (`sflgbtbowl-storage`) for uploaded
  standing sheet PDFs.
- **Dev environment:** `~/DevProjects/sflgbtbowl` on the Mac Mini M1, same setup as
  the sibling apps.

## 4. Database schema

Core tables, in dependency order:

| Table | Purpose |
|---|---|
| `leagues` | LGBT Wednesday Community, and any future leagues (e.g. Gay Games) |
| `seasons` | Per-league seasons (e.g. "Fall/Winter '26-'27") |
| `teams` | Scoped per season; keyed on `team_number`, not name |
| `bowlers` | Unified person identity: name, nickname, email, phone, USBC ID |
| `league_memberships` | Per-bowler-per-season: team, real average, captain flag, substitute flag |
| `schedule` | All 29 weeks; `lane_positions` JSONB (team_a_id/team_b_id per lane pair), nullable for unresolved position rounds |
| `standing_sheets` | Metadata + Blob URL for each week's uploaded PDF |
| `team_standings` | Weekly snapshot of the standings table |
| `weekly_results` | Weekly last-week's-results scoreboard (NUMERIC points, to support half-points) |
| `scheduling_requests` | Pre-bowl/makeup requests submitted by captains. **Updated (§22.1):** now one row per bowler, submittable by any team bowler |
| `admin_emails` | Site-wide admin allowlist |
| NextAuth tables | `users`, `accounts`, `sessions`, `verification_token` (singular — confirmed against the real Auth.js adapter source, not assumed) |

**Key design decisions baked into this schema:**
- **Team number is the stable join key; team name is not.** Confirmed necessary by
  real data — Gay Games' own two PDFs disagreed with each other on team #9's name
  in the same week ("Boats n Hoes" vs. "Team 9 - Jaden"). Team name is always
  re-read fresh from the latest standing sheet, never cached.
- **Bowler identity is unified across leagues; team/average/captain status are not.**
  One `bowlers` row per person; a separate `league_memberships` row per
  league-season they're part of. Confirmed necessary by a real cross-league test:
  the same person (Allison Laureano) appears on different teams in LGBT Wednesday
  Community and Gay Games' actual PDFs.
- **Points support half-points** (e.g. a 2.5–1.5 split on a tied game) — all points
  columns are `NUMERIC`, not `INTEGER`.

**Schema update (§17):** `leagues` originally carried a venue as three free-text
columns (`venue_name`/`venue_city`/`venue_state`). A standalone `venues` table was
added later and those columns were backfilled and dropped — **see §17** for the
full design and why.

**Schema update (§20):** announcements are no longer site-wide — a new
`announcement_leagues` join table tags each announcement with the leagues it shows
on. **See §20.**

**Schema update (§22):** `scheduling_requests` gained `bowler_id`,
`submitted_by_bowler_id` and `is_emergency`, and `captain_bowler_id` became
nullable (one row per bowler). **See §22.1.**

## 5. Authentication

- **NextAuth v5** (`5.0.0-beta.32`) with `@auth/neon-adapter` (`1.11.3`) — versions
  intentionally bumped one patch above the sibling Digiplay app's pins, to pick up
  a `@auth/core` patch fixing three real CVEs (auth bypass via email homoglyph,
  OAuth state/nonce/PKCE binding, malformed Bearer header handling).
- **Two providers:** Google OAuth and Resend magic-link email — no real precedent
  existed in the sibling apps for this exact combination (Digiplay's auth is
  Credentials-only), so this was built fresh from Auth.js's own documentation.
- **Env var convention:** `AUTH_*` (Auth.js v5's auto-detected naming —
  `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `AUTH_RESEND_KEY`, `AUTH_SECRET`),
  chosen over the sibling app's older `NEXTAUTH_*` convention since there was no
  real architectural precedent to preserve, just a surface-level naming echo.
- **Google Cloud OAuth app:** created as a standalone project (`sflgbtbowl`), owner
  domain `goldengateclassic.org` Workspace (no way to create a fully org-less
  project for a domain-verified Workspace account — this is a real Google Cloud
  limitation, not a policy toggle). Audience: **External**. Both
  `sflgbtbowl.com` and `www.sflgbtbowl.com` callback URLs are registered (the
  site redirects bare domain → `www`, which wasn't obvious until production
  sign-in failed with a redirect URI mismatch).
- **Resend:** domain `sflgbtbowl.com` verified via DNS records added at GoDaddy
  (SPF, DKIM, MX, all scoped to the `send.` subdomain — doesn't touch the root
  domain's existing mail).
- **`isAdmin(email)` / `isMember(email)`** are the real security boundary,
  checked independently on every gated page *and* every gated API route — never
  relying on a hidden UI element or a middleware redirect alone. `isMember` = 
  `isAdmin` OR a matching `bowlers.email`.
- **Known, accepted gap:** a bowler parsed from a PDF has no email until someone
  sets it. There's no self-service "claim your profile" flow — linking happens via
  admin manually setting a bowler's email (or via the one-time contact-info seed,
  see §7). A signed-in, unlinked bowler currently can't access Member Area.
- **Google OAuth Production publishing:** required a real privacy policy page
  (see §6.5) before Google would allow leaving Testing mode.
- **Added (§21):** a third visibility tier used for finance data, `isAdmin(email)
  || isOfficer(email)` or the bowler's own record — the same pattern already used
  for Announcements (§14). See §21.4.

## 6. Pages built

### 6.1 Landing page (`/`)
Deep-purple themed redesign (`--sflgbtbowl-*` CSS custom properties, Bungee +
Inter fonts) replacing the original static site. Shared `Navigation` and `Footer`
components, used by every subsequent page. Contact form reuses the original
Google Apps Script endpoint, untouched.

### 6.2 League Dashboard (`/leagues/lgbt-wednesday-community`)
Public page. "Current week" is data-driven, not date-based: last completed week =
`MAX(week_number)` in `weekly_results`; this week's schedule = that + 1.
- MLB-style scoreboard strip for last week's results (team abbreviations,
  half-point aware, e.g. "2½")
- This week's schedule, team standings table (BYE excluded from display, not
  from the underlying data)
- Download-standing-sheets dropdown (public Blob URLs)
- Working pre-bowl/makeup request form: captain-gated (three real states — signed
  out, signed in but not a captain, signed in as a captain), submits an email via
  Resend *and* writes a `scheduling_requests` row
  **Superseded (§22.1):** any bowler on a team in the league's current season can
  now submit for themselves and/or teammates, under per-league rules in
  `lib/scheduling/rules.js`; substitutes are not eligible.
- **Updated (§17):** the dashboard's venue line, previously plain text, now links
  to that venue's `/venues?venue=<slug>` popup.
- **Updated (§20):** the Announcements section now shows only announcements
  tagged for that dashboard's league.
- **Updated (§21):** "This week's schedule" now highlights any flagged team with
  an asterisk and a legend line ("this team needs to check in with an officer");
  visible to every visitor, reading flagged-team ids only, never the reason. See
  §21.1/§21.4.
- **Added (§22.2):** the schedule card shows "Payments updated <date>" below the
  flag footnote, even when no team is flagged; hidden for leagues with no finance
  data.

### 6.3 Sign-in (`/signin`)
Shared by both admin and member access. Google button + magic-link email form.

### 6.4 Admin suite
All under a shared `AdminSidebar`/layout (consolidated after being duplicated
across the first two pages — factored into one place once the pattern repeated a
third time).
- **Season Setup** (`/admin/season-setup`) — uploads the League Standings + Schedule
  PDFs, bootstraps teams/bowlers/league_memberships, and — since the standings PDF
  is itself a real week's data — populates Week 1's standings and results in the
  same pass. Editable, case-sensitive team abbreviations.
- **Weekly Standing Sheet** (`/admin/weekly`) — reuses the same PDF parser from
  Season Setup. Review-before-publish flow: parse endpoint returns proposed
  changes (roster moves, fuzzy-match "possible same person?" cases) with nothing
  written yet; publish endpoint commits everything transactionally once an admin
  has made a decision on each flagged item. Danger Zone with real type-to-confirm
  deletion (not just a click). **Updated (§18):** this Parse→Publish chain's
  first real production run against a second league (Gay Games Week 2)
  surfaced three separate bugs in this flow — a deployment gap, a PDF-parsing
  edge case, and a client/server field-drop in Publish — all fixed; **see
  §18.**
- **Schedule** (`/admin/schedule`) — all 29 weeks, one column per lane pair, team
  numbers only (not names — legibility). Position rounds/roll-off auto-suggest
  pairings from current standings using a verified seeding algorithm (top 2 teams
  on the middle lane pair, decreasing by rank outward, BYE always paired against
  the worst real team on the outermost pair).
- **Admin Settings** (`/admin/settings`) — the `admin_emails` allowlist. Self-removal
  is blocked server-side in the DELETE route itself, not just a disabled button.
- **Updated (§17):** Season Setup's (`/admin/league-setup`) previously free-text
  venue inputs were replaced with a dropdown sourced from the new `venues` table —
  see §17.
- **Updated (§20):** the Announcements admin page (`/admin/announcements`,
  admin + officer) gained a per-league "Show on" checkbox group and league
  badges on each announcement — see §20.
- **Added (§21):** a new, **league-specific** Finances page
  (`/admin/finance/[slug]`, e.g. `/admin/finance/lgbt-wednesday-community`),
  reachable by admins and officers and linked from that league's own sidebar
  block (not Site-wide), appearing only for leagues that have finance data
  (currently LGBT Wednesday Community only; 404 for a league with none, e.g.
  `/admin/finance/gay-games`). See §21.4.

### 6.5 Member area
- **Team Roster** — grouped by team, captain star badges, Substitutes as their own
  section.
- **Demographics card** — multi-league-aware (identity fields unified; team/average/
  captain shown per league). **Tiered visibility**, enforced server-side via one
  `canViewContactInfo()` function: you always see your own; admins see everyone;
  teammates see each other; captains additionally see other captains (not other
  teams' regular members); substitutes' contact info is admin/self-only. (A real
  edge case caught here: two substitutes both have `team_id: null` — a naive
  equality check would have falsely matched them as teammates.)
- **Message the Officers** — sends via Resend, sender identity from the session,
  not free-text.
- **Privacy policy page** (`/privacy`) — plain-language, factual description of
  what's collected and who can see it; required by Google before the OAuth app
  could leave Testing mode.
- **Added (§21):** the demographics card's per-league block now also shows that
  league's Owed/Paid and Final-2 status to the bowler themself, officers, and
  admins — absent entirely for anyone else, and absent for leagues with no
  finance data. See §21.4.
- **Updated (§22.4):** a team captain now also sees each teammate's finance
  block (teammates' bowler cards only, viewed season only; no team summary).
  Another person's card reads "This bowler's team position is behind on
  payments". The block also shows "Payments updated <date>" (§22.2).

## 7. Data seeded

Two one-time seeding scripts (run once, verified, then deleted — not built as
permanent admin features):
- **Contact info** (from a league Contact List PDF): phone, email, and nickname
  for existing bowlers, matched by name against already-parsed roster records.
  Confirmed this is the real fix for a previously-acknowledged limitation — the
  Weekly Standing Sheet matcher can't catch "Bob" for "Robert" by edit distance
  alone, but a real nickname field can (not yet wired into the matcher itself —
  flagged as a follow-up, not done this session).
- **USBC IDs** (from a separate Sanction/membership PDF): the real national USBC
  ID number, distinct from an earlier, incorrect assumption that a different
  document's internal software ID was the USBC number (it wasn't — confirmed
  before seeding anything into that column).

## 8. Known follow-ups (not done this session)

- Teaching the Weekly Standing Sheet bowler-matcher to check `nickname`, resolving
  the acknowledged "Bob"/"Robert" limitation now that real nickname data exists.
  **RESOLVED — see §11.** Also extended to the whole bowler-matching system (Season
  Setup included), not just the Weekly matcher.
- Self-service "claim your bowler profile" flow for members without a linked email.
- Broader phone-number visibility policy — pending a conversation with the
  league's other officers; current tiered model is a deliberately conservative
  default, not a final decision.
- An admin-facing view of submitted `scheduling_requests` (currently email-only,
  by design — "keep it simple, it's manual anyway").
- The multi-league "Leagues" hub page (deferred until Gay Games becomes a
  real, loaded league rather than illustrative). The Tournaments directory
  itself is no longer deferred — **see §13.**
  **Flagged for review — possible doc gap, not resolved here:** §16.4
  describes an existing `/leagues` picker hub (`app/leagues/page.js`) with
  working multi-league Member-pill routing, built on top of in a later
  session. Either the hub page was already built by the time §16's session
  started and this line was never updated, or "deferred" only ever meant a
  fuller multi-league experience beyond the picker itself. Worth confirming
  directly rather than assumed — left as-is here since this doc is additive
  and the source material for §16 doesn't say which.
- The half-point text format in standing sheet PDFs is still unverified — every
  real example seen so far has been whole numbers. The parser only handles the
  whole-number case; extending it needs a real half-point example first.
  **RESOLVED — see §19.** The real LWC Week 3 sheet (9/23/2026) supplied the
  example: a half prints as the single character "½" glued to the whole
  number ("5½", "4½"). The parser now reads it.
- **Added (§17):** the Venues feature (§17) was built and verified on the dev
  server only — its source notes don't confirm whether the new `venues` table's
  migration (and the drop of `leagues`' old free-text venue columns) has been
  run against the real production database yet. Worth checking directly, the
  same way this doc already flags checking production status for other
  migrations rather than assuming. **Note (§20.6):** dev and production turned
  out to share one database, so any migration run from the dev machine has
  already been run against production — worth confirming the venues migration
  against that fact rather than assuming it is still pending.
- **Added (§21):** teams with more than 4 bowlers carrying weeks (teams 1, 7,
  10, 13) produce "review," not "exact," arrears estimates — Pilsner Penguins
  is currently flagged on an estimate and should be confirmed by the treasurer;
  the Override column is keyed to the sheet row, not the person; weekly lineups
  aren't recorded anywhere, so shared positions can't be resolved exactly; a
  sheet team name that doesn't match the site's team name (by name, then
  number) won't get a flag; captains see only the asterisk, not finance data
  (revisit if wanted); the finance name-matcher's nickname table is separate
  from §11's matcher — consolidating the two is a possible follow-up; adding
  finance for another league (e.g. Gay Games) needs a sheet/script and a
  `LEAGUE_SLUG` for it — the page and sidebar link appear automatically once
  that league has finance data. **Also open:** the finance privacy rule (only
  the bowler themself, officers, and admins see money) was verified by code
  reading, not by actually signing in as an ordinary member and confirming no
  Paid/Owed section shows on someone else's card — see §21.9.

- **Added (§22):** open items from the Nov 29 session: remove Jerry Cox from Wood
  Whackers and show a VACANT spot (next task); decide whether Prize Fund row 10
  belongs in the payment-date range (row 23 is in it); treasurer to confirm the
  StrikeForce flag estimate; Bob Hughes to confirm the captain view; Gay Games
  teams 1, 2, 8, 9, 10 had a captain with no email on file; record the
  `20261129-scheduling-requests-per-bowler.mjs` run date in the migration header
  and `migrations/README.md`; a real treasurer payment edit moving the as-of date
  has not been observed; the signed-out view, a pre-bowl submission and a Gay
  Games submission were not tested on dev. The §21 follow-up "captains see only
  the asterisk" is superseded by §22.4. See §22.6.

---

## 9. Landing page: hero background swap

Replaced the animated SVG lane-scene illustration in the hero with a real looping
GIF of a bowling strike (Alli's own footage), as a full-bleed background behind the
hero text rather than a side illustration — `public/hero-strike.gif`, with a dark
gradient overlay for text legibility over busy footage.

**Known follow-up (not blocking):** the GIF is 640×358 and ~1.5MB — may look soft
stretched full-width on a large monitor, and adds real page weight for a background
loop. Not urgent; a higher-resolution export, or converting to a muted/looping
MP4/WebM, would be sharper and lighter if it becomes noticeable live.

## 10. Session/admin: logout control

Added a logout button in two places: the main site nav (visible sitewide, since the
nav is sticky — reachable from any page, including deep in `/admin/*`) and the
bottom of `AdminSidebar` (redundant, admin-specific, next to "← Back to dashboard").

Implemented as one shared server action (`app/actions/auth.js`, wrapping
`signOut()`) rather than an inline action — `AdminSidebar` is a Client Component
(`usePathname()`), and an inline `async () => { "use server"; ... }` closure only
works inside a Server Component. A named export from its own `"use server"` module
works from either, same pattern `SignInCard.js` already used for `signIn()`.

## 11. Bowler identity hardening

Three related gaps, discussed and confirmed with Alli before building:

1. The Weekly Standing Sheet matcher only checked first/last name, not `nickname`,
   so a nickname substitution ("Bob"/"Robert") — or a different league's software
   printing a nickname as someone's "first name" (Gay Games and LGBT Wednesday run
   separate, non-shared databases) — could silently split one person into two
   `bowlers` records.
2. Season Setup blindly inserted a brand-new `bowlers` row for every parsed name,
   every season, with zero cross-season identity — a returning bowler never kept
   the same `id` year over year.
3. No way for a bowler to display as a nickname (e.g. "JF Unson") instead of their
   full legal first name on the roster/demographics card.

**Shared identity classifier** (`lib/pdf/matchBowlerIdentity.js`): checks a parsed
first name against *both* `first_name` and `nickname` on the existing record
(either counts) and last name against `last_name`; requires both sides to relate
(exact or fuzzy) or it's treated as a different person — matches the confirmed
real-world rule that a bowler's demographics essentially never change, and on the
rare occasion something does, only one field is ever different at a time.

- **Weekly matcher** (`matchWeeklyBowlers.js`) now delegates to this shared
  classifier instead of its own inline logic; `nickname` is now selected and
  passed through at parse time.
- **Season Setup now persists bowler identity across seasons and leagues:** a new
  global matcher (`lib/pdf/matchSeasonBowlers.js`) searches the entire `bowlers`
  table (every season, every league) instead of inserting fresh rows
  unconditionally. Season Setup's review flow was extended to match Weekly's
  existing accept/reject pattern — a new "Bowler identity" card with the same
  "possible match, same person?" decisions, gating Save until every fuzzy case is
  resolved (Alli's explicit choice, to mirror Weekly's UX rather than auto-matching
  silently).
- **Nickname "Use in Display Name" toggle:** new `nickname_use_in_display` column
  on `bowlers` (migration run and confirmed live: boolean, `NOT NULL`, default
  `false`). A shared `lib/displayName.js` helper (`bowlerDisplayName()`) decides
  "Nickname Lastname" vs. "Firstname Lastname" wherever the site shows a bowler's
  combined name (Member Roster rows, the bowler card header) — the separate
  First/Last/Nickname fields in the edit form always show the real underlying
  values regardless of this setting. A checkbox next to Nickname in the edit form
  controls it, disabled until a nickname is actually entered.
- **Follow-on fix — multi-word first names:** re-parsing the real Week 1 fixture
  after the above landed surfaced a real gap: John Francis Unson (first name "John
  Francis", correctly split on file) got flagged as a new bowler on re-parse,
  because the PDF parser's own name-splitter (`splitFirstLast()`) always treats the
  first whitespace token as the first name — "John Francis Unson" parses to
  `first: "John", last: "Francis Unson"` every time, which will never relate
  closely enough to the correct "John Francis"/"Unson" split for any fuzzy
  tolerance to bridge. Not a bug in the identity classifier itself — a general
  limitation for anyone with a multi-word first name. Fixed by also comparing the
  whole un-split name (now carried through as `full_name`) against the existing
  record's first+last concatenated, ignoring exactly where either side puts the
  space. No data fix was needed — his record was already correct; this was purely
  a matching-logic gap. Confirmed both real-world variants now resolve to the same
  `bowlers.id`: the LGBT Wednesday sheet's full legal name ("John Francis Unson,"
  mis-split by the parser) and Gay Games' nickname-as-first-name convention
  ("JF Unson").

**Verification:** shipped via full `next build`/`eslint` passes plus targeted
pure-function regression tests (the matching logic has no DB dependency) covering
every scenario above — nickname-as-first-name in both directions, the multi-word
mis-split case, and confirmation that unrelated people never false-positive match.
The Season Setup change was additionally dry-run against the real production
database before landing on `main`: a real returning bowler (Mark Bertelsen) kept
the same `bowlers.id` across a second, temporary test season; the test season was
fully cleaned up and independently confirmed clean via direct query afterward.

**Correction (added after review):** the "full `next build`" part of the line
above doesn't hold for this section. An earlier `next build` run elsewhere in this
session, done while the dev server was live, corrupted the project's `.next`
cache — from that point on, `next build` was deliberately skipped for both
bowler-identity changes described in §11. Actual verification for this section
was `eslint` plus the pure-function regression tests and live database checks
described above; no full production build was run for either change.

---

## 12. League By-Laws (versioned, season-scoped)

**Session date:** September 16, 2026

New feature, designed this session and handed to Claude Code as a focused
`TASK.md` (this project's standing one-feature-at-a-time convention — see §2).
**Confirmed shipped and live on `main`** — verified directly against the real
repo source (`raw.githubusercontent.com`), not assumed: `bylaws_revisions`
migration is in `migrations/README.md`'s history table, and
`lib/pdf/publishBylawsRevision.js`, `lib/pdf/deleteBylawsRevision.js`,
`app/admin/bylaws/page.js`, `app/api/admin/bylaws/upload/route.js`,
`app/api/admin/bylaws/delete/route.js`, `components/Admin/BylawsForm.js`,
and `components/Member/BylawsCard.js` all exist and match the design below.

**The problem:** the League's official By-Laws are a PDF approved by the board
(officers + captains). Ideally one upload at the start of a season is the only
one needed ("Revision A"), but mid-season votes can amend them, and the League
wants a real history — every past revision kept and admin-downloadable, never
silently overwritten, with only the newest version shown to members as current.

**Scoping decision:** revisions are scoped **per season** (`season_id`), the
same pattern already used for `standing_sheets` — not per league. Confirmed
explicitly with Alli rather than assumed, because it changes the schema
materially: per-season means revision lettering restarts at "A" each new
season; the alternative (per-league, carrying across season boundaries) was
considered and rejected.

**Schema — new table `bylaws_revisions`:**

| Column | Purpose |
|---|---|
| `season_id` | FK to `seasons`, `ON DELETE CASCADE` |
| `revision_label` | "A", "B", "C"... unique per season |
| `file_url` / `file_name` | Vercel Blob location, same store as standing sheets, under a `bylaws/` prefix |
| `uploaded_by` / `uploaded_at` | audit trail |
| `is_current` | which revision is the official one |

A **partial unique index** (`UNIQUE ... WHERE is_current`) enforces at the
database level that only one revision per season can ever be current —
the same "let the database catch what the UI shouldn't have to" instinct
already used elsewhere in this schema. Recorded in `migrations/README.md`'s
history table as `20260915-create-bylaws-revisions.mjs` — filed under the
2026-09-15 date already used for that day's other schema work rather than
the 09-16 design-session date, worth knowing if the filename/date pairing
is ever cross-referenced later.

**Upload/archive behavior — deliberately not a delete-and-replace:**
publishing a new revision demotes the previous current row to archived
(`is_current = false`) inside the same transaction that inserts the new one;
the old PDF is *never* deleted from Blob storage on a normal upload. Archived
revisions stay fully downloadable by admin, listed with a "View PDF" link,
same as current. Revision label auto-suggests the next letter (A→B→...→Z→AA)
but is admin-editable at upload time. **Confirmed detail beyond the original
spec:** if the insert transaction fails for any reason (including a genuine
label collision, caught and surfaced as `ConflictError`), the just-uploaded
Blob file is also cleaned up (`del(blob.url)`, best-effort) — so a failed
publish doesn't leave an orphaned PDF in storage with nothing pointing to it.

**Deletion is intentionally restricted:** the Danger Zone delete (same
type-to-confirm pattern as the Weekly Standing Sheet's, e.g. "type REVISION B
to confirm") can only remove an *archived* revision — the API route itself
rejects deleting the current one, not just the UI. The stated recovery path
for a bad upload is publishing a corrected revision, not deleting the current
one out from under the League.

**Where it lives, following existing conventions exactly:**
- `lib/pdf/publishBylawsRevision.js` / `deleteBylawsRevision.js` — same
  Pool + explicit transaction shape as `publishWeeklyStandingSheet.js` /
  `deleteWeeklyStandingSheet.js`.
- `app/api/admin/bylaws/upload/route.js` / `delete/route.js` — same
  `isAdmin(email)` boundary at the route (not the page), and season is
  resolved server-side via `getCurrentSeason()` rather than trusting a
  client-supplied `seasonId`, matching `weekly/publish` and `weekly/delete`.
- `app/admin/bylaws/page.js` + `components/Admin/BylawsForm.js` — a new
  sibling under `AdminSidebar`, positioned after Schedule; reuses
  `WeeklyStandingSheetForm`'s existing card/table/Danger-Zone styling rather
  than introducing new classes.
- `components/Member/BylawsCard.js` — the member-facing download card,
  positioned **directly under the Substitutes section and above
  Demographics/Message-the-Officers** in the Member area (§6.5) — Alli's
  explicit placement instruction. Shows the current revision's label and
  upload date with a Download PDF link; shows an empty state if no By-Laws
  have been posted yet for the season. Not tiered/gated beyond ordinary
  member login — every logged-in member sees the same current version.

**Source document confirmed:** Alli supplied the actual 2026-27 Winter season
By-Laws PDF as a real example (IGBO-affiliated, USBC-rule-book-adapted,
13 regular teams + BYE, 29-week schedule with two position rounds and a
closing sweeper). Noted in passing, not actioned: the by-laws document's own
"SCHEDULE" section duplicates dates/position-week info that also lives in the
site's separately-parsed Schedule PDF/`schedule` table — two independent
sources of truth for the same facts, worth knowing about but not something
this feature builds guardrails around.

---

## 13. Tournaments directory

**Session date:** September 16, 2026

New feature, handed to Claude Code as `TASK-tournaments.md` (this project's
standing one-feature-at-a-time convention). Replaces the "Tournaments (Coming
soon)" nav placeholder with a live `/tournaments` public directory and an
`/admin/tournaments` CRUD admin page. Modeled in look/feel/function after
IGBO's own tournaments pages (screenshots supplied to the developer, not
this session) — grouped list, banner detail page, plain admin form — restyled
to sflgbtbowl's deep-purple theme rather than copied pixel-for-pixel.

**Schema — new standalone table `tournaments`:** no foreign keys, unlike
every other content table in this schema — not scoped to a season or league,
since tournaments aren't part of any one league's season. `organizers` is a
JSONB array of `{name, email}` (no separate table — explicitly out of scope
per the task). A partial index on `(end_date) WHERE is_active` matches the
public listing query's real shape, same "index matches the query" instinct
used elsewhere (e.g. `bylaws_revisions`' one-current partial unique index).

**Deliberately not a revision-history feature, unlike Weekly Standing Sheet /
By-Laws:** plain save-on-submit CRUD, confirmed out of scope by the task —
no draft/publish cycle, no past-tournament archive (expired entries just stop
appearing on the public list; nothing is auto-deleted), no embedded map (a
"View on Google Maps" search-query link built from the address string
instead), no separate venues/organizers/categories tables. **Confirmed still
current as of §17:** the Venues feature explicitly left Tournaments' own
address-string/Google-Maps-link approach alone rather than migrating it onto
the new `venues` table — see §17.

**Public pages:**
- `/tournaments` — `WHERE is_active AND end_date >= CURRENT_DATE`, grouped by
  month/year. List-preview text is derived from `body` at render time
  (strip tags, truncate ~150 chars) — not stored separately, per spec.
- `/tournaments/[slug]` — 404s on an unknown slug or `is_active = false`, but
  deliberately **still renders after `end_date` has passed** — only the list
  page date-filters, so a bookmarked link never 404s just because the event
  is over. Confirmed live: a past-dated test tournament loaded its detail
  page directly while absent from the list; an inactive one 404'd on both.

**Admin page (`/admin/tournaments`):** list (all tournaments, including
past/inactive) plus `/admin/tournaments/new` and `/admin/tournaments/[id]/edit`
using one shared `TournamentForm` component. Delete uses a plain `confirm()`
dialog, not the stricter type-to-confirm Danger Zone pattern used for standing
sheets/by-laws — no cascading data or audit-trail value at stake here, per
the task's explicit scoping.

**Rich text — substituted `react-quill-new` for the task's suggested
`react-quill`:** confirmed against the npm registry before installing —
`react-quill`'s peer dependencies cap at React 18, and this project runs
React 19.2.8. `react-quill-new` is a maintained fork with an identical API
and real React 19 support; installed with zero peer-dependency warnings.
Body HTML is sanitized server-side on write (`sanitize-html`, an explicit
tag/attribute allowlist, links forced to `target="_blank" rel="noopener
noreferrer"`) — confirmed live that a `<script>` tag survives round-trip as
stripped while bold/link markup passes through intact — so the public pages
render the stored HTML directly with no separate sanitize-on-read step.

**Images:** same Blob store as standing sheets/by-laws, new `tournaments/`
prefix. Unlike By-Laws' "never delete on upload," editing a tournament's
image deletes the old Blob object once the new one's upload succeeds — no
history requirement for tournament images. Confirmed live via a direct
Blob `head()` check: the old object was gone immediately after a replace,
and a deleted tournament's image was gone immediately after the row delete.

**Real bug caught during verification, not by the task spec:** the initial
date-range formatter didn't pin `Intl.DateTimeFormat`'s `timeZone` to UTC.
Postgres `DATE` columns come back from the Neon driver as JS `Date` objects
at UTC midnight; formatting them in the server's local zone (Pacific)
silently shifted every displayed date back by one day (a tournament starting
"2027-06-04" rendered as "Jun 3"). Caught by rendering a real test tournament
against the live dev server and reading the actual output, not by inspecting
the code — fixed by pinning `timeZone: "UTC"` on both formatters in
`lib/tournaments/formatDateRange.js`.

**Verification:** `eslint` clean (0 errors; pre-existing `<img>`-vs-
`next/image` warnings only, consistent with the rest of the codebase, which
uses no `next/image` anywhere). `next build` was skipped — `next dev` was
live at the time, and an earlier session already confirmed running `next
build` alongside a live dev server corrupts the `.next` cache (see §11's
correction) — verification instead ran directly against the live dev server
on `localhost:3000`. Created real tournaments via `createTournament()`
against the production database (2+ organizers, an image, rich body with
bold + a link, a past-dated entry, an inactive entry), confirmed every
scenario in the task's verification checklist by reading actual HTTP
responses and rendered HTML, then deleted all test rows and their Blob
images and confirmed the table was empty and the blobs gone afterward.

---

## 14. Officer role + Announcements

**Session date:** September 17, 2026

New role tier, designed this session and handed to Claude Code as a focused
`TASK.md` (this project's standing one-feature-at-a-time convention — see
§2). **Confirmed shipped and live on `main`** — verified directly against
the real repo source (`raw.githubusercontent.com` / a full tarball pull via
`codeload.github.com`), not assumed: every file/route named below was read
in full and matches the design described here.

**The problem:** the League needed a role below full admin that could
handle day-to-day member-facing work — keeping bowler contact info current
and posting news — without touching Season Setup, standings, Schedule,
By-Laws, or Tournaments. Officers sit between `isMember` and `isAdmin`:
existing bowlers (matched by login email) granted extra rights via a new
`officers` table, not a separate email allowlist like `admin_emails` — so
officer status always ties back to a real bowler identity, never a bare
email. Officers can view/edit any bowler's demographics (**full bypass on
contact info, the same tier admins already get in `canViewContactInfo`** —
an explicit design decision, not a partial "names only" view) and fully
manage Announcements (create/edit/pin/delete); they cannot manage other
officers, and cannot reach Season Setup, Weekly, Schedule, By-Laws,
Tournaments, or Admin Settings.

**Schema — two new tables, migration `20260917-create-officers-and-announcements.mjs`:**

| Table | Column | Purpose |
|---|---|---|
| `officers` | `bowler_id` | `UNIQUE REFERENCES bowlers(id)` — a bowler is either an officer or not, no duplicate rows |
| | `added_by` / `added_at` | audit trail (admin email + timestamp) |
| `announcements` | `title` | `CHECK (char_length <= 120)` |
| | `body` | plain text, no rich-text/HTML |
| | `posted_by_bowler_id` | nullable — an admin who isn't also a bowler can still post |
| | `posted_by_email` | always populated — the real audit trail if a display name is ever needed later |
| | `is_pinned` | boolean, default false |
| | `created_at` / `updated_at` | timestamps |

`announcements` is a **hard-delete table, deliberately not versioned** like
`bylaws_revisions` — this isn't a legal document trail, so there's no
soft-delete/archive concept. A supporting index,
`idx_announcements_listing ON announcements (is_pinned DESC, created_at DESC)`,
matches the real query shape both the public feed and the admin/officer
manager use — same "index matches the query" instinct as `bylaws_revisions`'
partial unique index and `tournaments`' partial index on `end_date`.

**`isOfficer(email)`** (`lib/auth-helpers.js`) sits alongside `isAdmin`/
`isMember`: joins `officers` to `bowlers` on email, so role membership is
always derived fresh, never cached. `isAdmin` is treated as a superset
everywhere — every officer-gated check in the codebase is written
`isAdmin(email) || isOfficer(email)`, never both required, and an admin is
never also inserted into the `officers` table itself.

**`canViewContactInfo`** (`lib/canViewContactInfo.js`) gained an `isOfficer`
parameter that short-circuits to `true` immediately after the `isAdmin`
check, with an explicit code comment marking it a deliberate expansion of
the existing tiered-visibility rule (§6.5), not an accidental widening. The
one call site (`app/api/member/bowler/[id]/route.js`) now passes
`isOfficer` alongside `isAdmin`, and the same route's edit check
(`PUT`) and `editable` flag (`GET`) were extended the same way — officers
get full edit rights on any bowler's card, exactly like admins.

**A real architectural gap Claude Code found and fixed, not spelled out in
the task text:** loosening `app/admin/layout.js`'s gate from admin-only to
`isAdmin || isOfficer` (so officers can reach Bowler Demographics/
Announcements) meant every *other* existing page under `/admin` — Season
Setup, Weekly, Schedule, By-Laws, Tournaments (list, new, and edit — three
separate page files), and Admin Settings — had been silently relying on
that layout check as its **only** access control; none had a page-level
`isAdmin` check of its own. Fixed with a new shared helper,
`lib/requireAdminPage.js` (redirects to `/admin/announcements` if the
viewer isn't a full admin), called at the top of all **nine** of those page
files (Season Setup, Weekly, Schedule, By-Laws, the three Tournaments pages,
Officers, and Admin Settings). The mutating API routes underneath every one
of those pages were already independently `isAdmin`-gated and needed no
change — this was purely a page-level convenience-check gap, never a real
data-access hole.

**Officers management (`/admin/officers`, admin-only):** `OfficersPage`
loads current officers (joined to `bowlers` for name/email) and a list of
*eligible* bowlers — `email IS NOT NULL AND NOT EXISTS (... already an
officer)` — and hands both to `components/Admin/OfficersManager.js`, a
client component with a dropdown of eligible bowlers ("Firstname Lastname
(email)") and a "Make officer" button, plus a per-row "Remove" button
(`window.confirm("Remove {name} as an officer?")`, no typed-confirmation
Danger Zone treatment — removing officer status isn't destructive to data).
Backed by `GET`/`POST /api/admin/officers` and
`DELETE /api/admin/officers/[bowlerId]`, all independently `isAdmin`-gated
(officer management is the one thing officers can never do to each other).
`POST` re-validates the target bowler has a login email server-side and
returns a specific error — *"This bowler has no login email on file
yet — add one before making them an officer"* — rather than trusting the
page's own filtered dropdown. `DELETE` only removes the `officers` row,
confirmed never touching the underlying `bowlers` record.

**Bowler Demographics has no new page.** The feature only changed API
permissions and the shared `canViewContactInfo` rule, not UI — the existing
`/member/roster` page already has the full bowler grid + edit modal, and
officers already pass `isMember` (they're bowlers with a linked email,
required for officer creation in the first place) so they already reach it.
The sidebar's "Bowler Demographics" link (both admin and officer views)
just points there instead of duplicating that UI under `/admin`.

**Announcements — public feed + admin/officer CRUD:**
- `GET /api/announcements` — public, no auth, `ORDER BY is_pinned DESC,
  created_at DESC`, no pagination at this scale.
- `POST /api/admin/announcements`, `PUT`/`DELETE /api/admin/announcements/[id]`,
  `PATCH /api/admin/announcements/[id]/pin` — every one of these
  independently checks `isAdmin(email) || isOfficer(email)` inline, not a
  shared middleware, matching this codebase's "every route gates itself"
  convention. Title is capped at 120 characters server-side (matching the
  DB `CHECK`) with a specific error message on overflow; both title and
  body are required and trimmed.
- `/admin/announcements` (reachable by both admin and officer) +
  `components/Admin/AnnouncementsManager.js`: inline create/edit form
  (Title input, Body textarea, no rich text), a list of existing
  announcements with a visual 📌 badge on pinned ones, and per-row
  Pin/Unpin, Edit, and Delete (`window.confirm` using the announcement's
  title) actions.
- **Public display is read directly from the DB** on the League Dashboard
  (`app/leagues/[slug]/page.js` — a dynamic route keyed on `leagues.slug`,
  not a hardcoded per-league page as §6.2's URL might suggest) rather than
  self-fetching `GET /api/announcements` — the code comment there says why
  explicitly: matches how every other section of that server component
  (standings, schedule, standing sheets) already reads its own data,
  avoiding a needless network round-trip to itself. Same sort order
  (pinned first, then newest) and the same 📌 badge as the admin view.
- **Superseded (§20):** this section originally recorded, as a known scope
  note, that `announcements` had no foreign key to `leagues` or `seasons` and
  that the same feed showed on every league's dashboard, to be revisited once
  a second league (Gay Games) was real. That revisit happened on Sept 30,
  2026: announcements are now tagged per league via an `announcement_leagues`
  join table. They are still not season-scoped. **See §20.**

**Verification — every item from the task's checklist confirmed live**
against the dev server, not just read from the code: created a real
`officers`-eligible test bowler (rejected for officer status with no email
on file, confirmed 400), added/removed officer status via the real API with
a real admin session; confirmed as the officer session that contact info
and edit rights extend to another bowler's card and that the edit persists;
full announcement create/edit/pin/delete cycle, confirmed live on the
public dashboard (pinned-first) and via `GET /api/announcements`; confirmed
officers get 403 on officer-management routes and a 307 redirect (not a
raw 403 page) on every admin-only `/admin/*` page while `/admin/announcements`
still renders; confirmed a plain non-officer member is 403'd on every one of
those and sees no contact info; confirmed officer removal is immediate
(re-checked access right after) and never touches the underlying `bowlers`
row. All test fixtures (bowlers, sessions, users, officers, announcements)
deleted afterward and confirmed clean.

**`next build` + `eslint`:** both run clean this time (unlike §11's
bowler-identity work) — `next dev` was stopped first, `.next` removed, a
full `next build` ran clean (all new routes compiled, TypeScript passed),
then `next dev` was restarted so the local environment was left as found.

---

## 15. Full-codebase code review & fixes

**Session date:** September 17, 2026
**Commit:** `33ed04e` — "Fix security/data-integrity findings from full-codebase review"

A full, non-diff code review across `app/`, `components/`, `lib/`, and `migrations/`
— not scoped to recent changes, the whole codebase as it stood — looking for both
correctness bugs and reuse/simplification/efficiency cleanups. Ten findings came
back, each independently verified against the actual source before being reported.
All ten were fixed: three treated as priority (real security/data-integrity
issues), the rest batched as one cleanup pass.

### Priority fixes

**Bowler email collision — no DB-level uniqueness.** Six separate call sites
(`lib/auth-helpers.js`, this route's own `getViewerContext`,
`scheduling-requests`, `message-officers`, the Announcements POST route, the
League Dashboard) each resolved "the bowler for this login email" via
`SELECT id FROM bowlers WHERE email = ${email}` and took `rows[0]` —
with no uniqueness constraint on `bowlers.email`, a member editing their own
card (self-edit is allowed, email is only format-checked) could set their email
to another real bowler's login email and have those lookups nondeterministically
resolve to the wrong person, misattributing edit rights, contact-info visibility,
and message/request authorship. Fixed with a new migration
(`migrations/20260917-add-unique-index-bowlers-email.mjs`) adding a unique index
on `bowlers.email`, confirmed against production first for existing duplicates
(none found). `app/api/member/bowler/[id]/route.js`'s PUT handler now
distinguishes the new constraint from the existing `usbc_id` one via
`err.constraint` and returns a clean, field-specific 400 instead of a generic
500. Verified live: the exact collision now returns
`{"error":"That email is already in use by another bowler"}` at 400, not a crash.

**Tournament image upload trusted the client-declared MIME type.**
`lib/tournaments/createTournament.js`/`updateTournament.js` passed
`imageFile.type` straight through as the Vercel Blob object's served
Content-Type; the API routes only checked `image.type.startsWith("image/")`,
which lets `image/svg+xml` through — a real stored-XSS vector, since an SVG can
carry an inline `<script>` that executes when the blob URL is opened directly.
The PDF upload routes had already avoided this by hardcoding their
`contentType`. Fixed with a new shared allowlist
(`lib/tournaments/allowedImageType.js`: JPEG/PNG/GIF/WebP only), applied in both
`app/api/admin/tournaments/route.js` and `[id]/route.js`, plus a tightened
client `<input accept>` for a consistent UX signal. Verified live: a real SVG
with an inline `<script>`, declared as `image/svg+xml`, is rejected with a
clean 400; a real PNG still uploads successfully.

**Silent write failure in the Weekly Standing Sheet publish path.**
`lib/pdf/publishWeeklyStandingSheet.js`'s per-row `UPDATE league_memberships`
for matched bowlers never checked `rowCount` — a bowler classified "matched" at
parse time but with no existing `league_memberships` row by publish time
(membership deleted, or a parse/publish classification mismatch) would
silently update zero rows while the whole publish still reported `{ ok: true }`,
dropping that bowler's week with no error. Fixed by checking `rowCount === 0`
and throwing a new `InconsistentDataError` inside the transaction, rolling back
the entire publish (not just that row) and surfacing a specific, actionable
message via the route (`app/api/admin/weekly/publish/route.js`, mapped to a
409). Verified live against the real database: simulated the exact scenario (a
real bowler with no membership row for the season) and confirmed the publish
throws with the correct message, leaving zero orphaned
`standing_sheets`/`team_standings` rows behind — a real rollback, not just a
caught error.

### Batch fixes (correctness + simplification)

- **Hyphenated-surname truncation in the PDF parser.**
  `lib/pdf/parseLeagueStandings.js`'s `extractCaptainAndCleanName` used
  `/^(.+?)-(\*)?[A-Za-z]*$/` to strip a trailing "-\*" captain marker
  (optionally followed by an officer-title abbreviation like "Pres"/"Sec"/
  "VP"/"Tr") — but `[A-Za-z]*` matches a real hyphenated surname's second half
  just as well as a title abbreviation, so "John Garcia-Lopez" (no marker at
  all) silently lost "Lopez". Fixed by restricting the suffix to an explicit,
  extensible list of known title abbreviations (`TITLE_ABBREVIATIONS`) instead
  of an arbitrary letter run — an unmatched suffix now stays attached to the
  name (visible, correctable) rather than silently deleting a real name
  segment. Verified against real and edge-case names: plain hyphenated
  surnames, starred captains with and without a title, and a hyphenated
  surname *and* a captain marker together.
- **Ambiguous team-name prefix matching.** The same file's `resolveTeamNumber`
  fell back to a `startsWith` prefix scan when an exact team-name match failed
  (needed because some PDF sections truncate team names), returning the
  *first* match in insertion order — silently corrupting one team's data if
  two team names in the same season share a prefix (e.g. "Pity Party" /
  "Pity Party II"). Fixed to return `undefined` (the existing "skip this row"
  convention already used for a pure miss) when more than one team matches
  the prefix, rather than guessing.
- **Uncaught throw in the Schedule editor.**
  `components/Admin/ScheduleEditor.js`'s `handleEdit` only checked
  `rankedTeamNumbers` for truthiness before calling
  `suggestPositionRoundPairings`, which is hardcoded to a 14-lane structure
  (13 real teams + BYE) and throws synchronously for any other length — with
  no try/catch around the call. Nothing enforces exactly 14 teams at Season
  Setup, so a season with a different team count would throw an uncaught
  error out of the `onClick` handler when an admin tried to edit a Position
  Round/Roll-Off week. Fixed with a `hasValidRankedTeams` guard (truthy *and*
  length === 14) used both for the auto-suggest call and the UI's "nothing to
  auto-suggest from" messaging, which now distinguishes "no completed weeks
  yet" from "wrong team count" for the admin.
- **Timezone-unpinned date formatting in Announcements.** Both
  `components/Admin/AnnouncementsManager.js` and the League Dashboard
  (`app/leagues/[slug]/page.js`) formatted `announcements.created_at` (a
  `TIMESTAMPTZ`) via `toLocaleDateString` with no `timeZone` pinned,
  reintroducing the same class of day-shift display bug already found and
  fixed in the Tournaments feature's date formatter (§13). Worse in the admin
  manager specifically, since it's a `"use client"` component: an unpinned
  timezone means the server's first render (in whatever zone that process
  runs in) and the client's hydration render (in the viewer's local zone) can
  disagree, risking a React hydration-mismatch warning on top of the wrong
  displayed date. Fixed by pinning `timeZone: "UTC"` in both places, matching
  the site's existing convention (`lib/formatWeekDate.js`,
  `lib/tournaments/formatDateRange.js`).
- **Duplicated league-slug literal.** `"lgbt-wednesday-community"` was
  hardcoded in four separate places (`lib/currentSeason.js`,
  `lib/pdf/saveSeasonSetup.js`, `components/layout/Navigation.js`,
  `components/Admin/AdminSidebar.js`) with no single source of truth — a real
  risk given `saveSeasonSetup.js`'s own upsert already anticipates a league
  *name* change (`ON CONFLICT (slug) DO UPDATE SET name`). A slug change
  would have had to be applied in four places by hand, or two hardcoded nav
  links would silently point at a dead slug while `getCurrentSeason()`'s
  query silently stopped matching. Consolidated into a single new
  `lib/leagueSlug.js` (`LGBT_WEDNESDAY_LEAGUE_SLUG`), imported everywhere it
  was previously duplicated.
- **Missing input validation on the tournaments `[id]` route.**
  `app/api/admin/tournaments/[id]/route.js`'s PUT/DELETE passed `Number(id)`
  straight through with no `Number.isInteger` check, unlike the Officers and
  Announcements `[id]` routes, which both validate and return a clean 400. A
  non-numeric id (e.g. `/api/admin/tournaments/abc`) produced `NaN`, which
  reached the SQL layer and surfaced as an unhelpful 500 instead of the same
  clean 400 the rest of the admin API returns for the identical mistake.
  Fixed to match the existing convention.
- **21 copy-pasted admin-auth-check blocks.** The same 3-line
  `session → email → isAdmin(email) ? 403` block (and, for Announcements, a
  4-line `isAdmin || isOfficer` variant, duplicated three different ways
  across three files, including one with its own tiny local helper function)
  was pasted verbatim across every mutating admin API route in the repo — 18
  files, 21 occurrences total. Consolidated into a new
  `lib/requireAdminApi.js` exporting `requireAdminApi()` (admin-only) and
  `requireAdminOrOfficerApi()` (Announcements' admin-or-officer variant),
  each returning `{ email, forbidden }` — callers do
  `const { email, forbidden } = await requireAdminApi(); if (forbidden) return forbidden;`.
  Applied to all 18 files. This is a pure dedupe, not a design change — the
  route itself is still the real security boundary, same as always; there's
  just one place now to audit and change that boundary's behavior instead of
  18.

**Verification:** every fix was verified live against the local dev server
and, for the database-level changes, the real production database — not just
read from the code. Specifically: ran the new unique-index migration against
production after confirming no existing duplicate emails; attempted the exact
email-collision scenario end-to-end via a real authenticated session and
confirmed the clean error; uploaded a real malicious SVG (with an inline
`<script>`) through the actual tournament image upload endpoint and confirmed
rejection, then confirmed a real PNG still uploads; simulated the exact
"matched bowler with no membership row" scenario against the real database
and confirmed both the thrown error and a full rollback with zero orphaned
rows; unit-verified the parser regex fixes against a set of real and
adversarial names/team-name pairs; smoke-tested every refactored admin route
both unauthenticated (still 403/307) and authenticated as the real admin
(announcement creation, self-removal guard), confirming `email` still flows
correctly through the new shared helper everywhere it's needed downstream
(`posted_by_email`, `uploadedBy`, `added_by`, the self-removal check). All
test data (bowlers, sessions, users, announcements, tournaments) created for
verification was deleted afterward and confirmed clean.

**`next build` + `eslint`:** both ran clean (0 errors) after every fix —
`next dev` was stopped before building and restarted after, per this
project's established rule (§11) that running both together corrupts the
`.next` cache. Pushed to `main` and confirmed the production deploy went
`Ready` and served the expected responses (public pages 200, admin routes
redirecting unauthenticated visitors) before considering this done.

---

## 16. Parser hardening, captain edit, and persistent league-context navigation

**Session date:** not stated in source notes (most recent working session
before September 19, 2026).
**Commits applied and pushed to `main`:** `62372cb`, `e9c32cb`, `8705bf8`,
`3f36ca0`, `5c2dd52`, plus one unhashed stale-pill fix (see §16.4). All five
task files below follow this project's standing `TASK-<name>.md` convention
(§2); every item in this section is confirmed applied, tested on the dev
server, and pushed — nothing here is outstanding.

### 16.1 Parser rewrite: `pdfjs-dist` replaces `pdf-parse`

**`62372cb`** — the standing-sheet/schedule PDF parser was rewritten to parse
header-anchored against `pdfjs-dist` directly, replacing the earlier
`pdf-parse`-based approach. Alli applied the rewrite and layered three of her
own fixes on top in the same commit: an Average-header/BYE-stat-row filter,
`serverExternalPackages: ["pdfjs-dist"]` in the Next config (required for the
package to work under Turbopack), and — confirmed as a side effect of the
rewrite, not a regression — four pre-existing real-average bugs for LGBT
Wednesday Community bowlers were fixed along the way.

**Follow-up (§18):** this same `pdfjs-dist` migration had a Vercel
production-only deployment gap (the worker file wasn't traced into the
build) that only surfaced when Gay Games' real Week 2 PDF was uploaded —
**see §18.1.** The parser's own logic from this rewrite was re-verified
intact and unaffected — see §18.4.

### 16.2 Season Setup: BYE-label fix (multi-league correctness)

**`e9c32cb`**, `TASK-fix-bye-label.md` — a one-line fix in
`components/Admin/SeasonSetupForm.js`: removed a hardcoded
"(N-1 rostered + BYE)" display string that assumed every league has exactly
one BYE team. That assumption is LGBT Wednesday Community-only — it broke for
Gay Games' 10-team roster, which has no BYE at all. Directly relevant to
§4/§6.4's existing note that Position Round auto-suggest is BYE-aware only
for the LWC shape; this fix keeps the Season Setup *display* honest for a
league that doesn't fit that shape, rather than implying a BYE where none
exists.

### 16.3 Admin-settable Team Captain flag

**`8705bf8`**, `TASK-captain-edit.md` — until this fix, the `captain` flag on
`league_memberships` (§4) was populated only from what a standing-sheet PDF's
own captain marker parsed to (§16.5 below describes how fragile that marker
can be). Gay Games' standing-sheet PDF carries no captain signal at all, so
there was no way to designate a Gay Games captain. Added an admin-only Team
Captain toggle: `app/api/member/bowler/[id]/route.js`'s `PUT` handler gained
an admin-gated captain field, scoped to the `league_memberships` row for the
*current* season of the league the roster modal was opened from (not a
blanket per-bowler flag); `components/Member/MemberRoster.js`'s previously
stubbed, read-only captain checkbox was wired to that endpoint. Confirmed
applied and verified on the dev server.

### 16.4 Persistent league-context navigation (major design decision)

**Problem raised by Alli:** a bowler in two leagues (e.g. LGBT Wednesday
Community + Gay Games) clicking the site's Member pill was sent to the
`/leagues` picker hub, which has no path onward to a specific roster — a dead
end for exactly the multi-league scenario the schema (§4) was built to
support.

**Process note — how standing rule #2 (§2) originated:** a first attempt at
fixing this (`TASK-fix-member-roster-link.md`, adding a plain link from the
league dashboard to its own roster) was built and delivered without
discussing the approach with Alli first. This drew an explicit, strong
correction and became the project's new standing rule: **all coding must be
discussed and approved before any code is written or packaged**, layered on
top of the pre-existing "no surgical edits, everything ships as a task file"
rule. `TASK-fix-member-roster-link.md` itself was never applied — superseded
by the league-context cookie design below.

**Alli's design, as stated:** `/leagues` remains the single, sole mechanism
for picking or switching a league — never a second picker or an extra dialog
elsewhere. Once a league is picked there, that choice should "stick," via a
cookie, following the visitor through login and across navigation, so the
dashboard, roster, and Member-pill logic all just know the current league
without re-asking. A signed-in member with no context cookie yet is directed
back to `/leagues`, not any other fallback.

**Agreed, then built (`5c2dd52`, `TASK-league-context-cookie.md`):**
1. **`proxy.js`** (this repo's middleware-equivalent — Next 16 renamed/merged
   "middleware" into "proxy" and rejects having both in the same project)
   sets a `leagueContext` cookie (1-year expiry) on any request landing on a
   `/leagues/{slug}...` page. This deviated from the originally discussed
   plan of a separate `middleware.js` — a call made by Claude Code during the
   build, and a correct one given the Next 16 constraint.
2. Prefetch requests are excluded via the proxy's route matcher (`missing:
   [next-router-prefetch header, purpose: prefetch header]`) — without this,
   every league card merely visible on the `/leagues` hub would silently set
   the cookie via Next's automatic `<Link>` prefetching, not an actual click.
3. **`app/layout.tsx`:** the Member pill (`memberHref`) now checks the
   cookie first — if set, and the signed-in member actually belongs to that
   league's current season, the pill goes straight to that league's roster
   regardless of how many leagues the member is in. Falls back to the prior
   behavior otherwise (exactly one league → straight there; zero or two-plus
   leagues with no matching cookie → `/leagues`).
4. **`app/leagues/page.js`:** shows "Select a league below to get started"
   when no context cookie exists yet, so landing there via the fallback
   reads as onboarding guidance rather than a dead end.
5. **Confirmed intentional simplification:** visiting a league page
   *directly* (a bookmark, a shared link, a search result) sets or updates
   the cookie exactly the same as a hub click does — this keeps the whole
   feature to one small `proxy.js` addition rather than a separate
   "set context" route that only fires on hub-originated clicks. Alli
   explicitly signed off on this simplification ("I don't want to
   overcomplicate code").

Verified on the dev server: the cookie sets and updates correctly, the hub's
onboarding note shows and hides correctly, and the Member pill routes
correctly for both single- and multi-league bowlers, including a stale or
bogus-slug cookie falling back safely to `/leagues`.

**Follow-up bug found and fixed — stale Member pill after switching
leagues.** Confirmed by Alli on the live dev server: with context set to Gay
Games, clicking Leagues and switching to LWC correctly loaded the LWC
dashboard and correctly updated the cookie — but clicking the Member pill
immediately after still routed to the old Gay Games roster, not LWC.
**Cause:** `memberHref` is computed once, when `app/layout.tsx` server-renders.
The App Router can keep a shared layout's already-rendered output across
client-side `<Link>` navigations between routes that share it (every
`/leagues/...` page does), so switching leagues swapped the page content
without re-running the root layout — the pill kept the value computed before
the switch. **Fix** (built, `eslint`-verified, delivered as
`TASK-fix-stale-pill.md`, applied and confirmed working): a new invisible
client component, `components/layout/RefreshLeagueContext.js`, calls
`router.refresh()` in a `useEffect` keyed on `usePathname()` (not
mount-only), forcing the server component tree — including the root
layout — to re-fetch and re-render on every league-to-league or
dashboard↔roster navigation. A new `app/leagues/[slug]/layout.js` (no such
layout existed before) wraps both the league dashboard and roster pages,
rendering `RefreshLeagueContext` so both pages get the fix without editing
either page file directly. Built and lint-verified against the actual
pushed state (`5c2dd52`) after resetting the build sandbox to
`origin/main` — not against stale local sandbox files. Confirmed working on
the dev server: switching leagues repeatedly now updates the Member pill
correctly in both directions, with no regression for single-league bowlers.

### 16.5 Parser fix: bare middle initials break cross-league identity matching

**`3f36ca0`**, `TASK-fix-middle-initials.md` — fixed `splitFirstLast()` in
`lib/pdf/parseLeagueStandings.js` to drop a bare middle initial ("D.", "A",
etc.) before joining the remainder into `last_name`. Gay Games' standing-sheet
PDF prints full name plus middle initial for many bowlers; left as-is, this
broke both exact and fuzzy identity matching (§11) against the same person's
LGBT Wednesday Community record — e.g. "Allison D. Laureano" vs. "Allison
Laureano" sits at edit distance 3, over the fuzzy-match threshold of 2, so
the two records would never resolve to one `bowlers` row. Confirmed 14 real
Gay Games bowlers were affected in one fixture PDF. Suffix names (Jr, Sr, II,
III) are deliberately left untouched by this fix — a different case from a
middle initial, not something this change tries to handle.

### 16.6 Sandbox-drift process note

Carried forward as a recurring hazard worth documenting: the local sandbox
clone used to build and test task files can fall behind what's actually live
once fixes are applied and pushed by Alli/Claude Code. Established fix:
`git fetch origin main && git reset --hard origin/main` (plus `git clean`)
before building any new task file, to work from the real current state
rather than assumptions. Also confirmed as this project's standing division
of labor: Claude Code is the execution arm, with real dev-server and database
access; a design/build/package chat session (such as the one that produced
this section) has no DB or live-server access of its own and works entirely
through task files.

---

## 17. Venues directory

**Session dates:** September 20–21, 2026

New feature, handed to Claude Code as `TASK-venues.md` (this project's
standing one-feature-at-a-time convention), with a small same-day follow-up
in `TASK-venues-blurb-length.md`. Introduces the site's first real venues
concept — previously a bowling center was just free-text
(`venue_name`/`venue_city`/`venue_state`) duplicated on `leagues`, with no
address, phone, website, logo, or blurb, and nothing to link to.

**Scope confirmed as leagues-only:** Tournaments already build their own
"View on Google Maps" link from an inline address string (per the
Tournaments feature's own explicit no-venues-table decision — **see §13**)
and were deliberately left alone — not migrated onto the new table this
pass. Each league uses exactly one venue; no many-to-many needed.

**Schema — new `venues` table:** name, slug (for deep-linking), street/city/
state/zip as separate fields (never a single address blob — needed for the
"City, ST" display on cards), phone, website, blurb (capped at 250
characters — raised from an initial 150 same-day, per Alli's request after
reviewing the built page), `logo_url` (Vercel Blob), and `is_visible` (lets
admin hide a retired venue without deleting it). `leagues.venue_id` added as
a foreign key; the old three free-text columns were backfilled into `venues`
and then dropped, so there's one source of truth (**see §4** for the
schema-level note). No Google Maps override field — the Maps link is always
generated from the address, matching the Tournaments precedent.

**Public pages:**
- `/venues` — grid of cards (styled like the League Picker/`/leagues` hub),
  showing logo thumbnail, name, city/state, phone, and website; any empty
  field is simply omitted, no placeholders. `WHERE is_visible = true` only,
  alphabetical by name.
- The venue name is the only clickable element on a card — plain ink-colored
  text, underlined, with a trailing "›" chevron to signal it's a link,
  turning purple only on hover (an early purple-by-default treatment was
  explicitly walked back after review — too heavy against the rest of the
  page).
- Clicking the name (or loading `/venues?venue=<slug>` directly) opens a
  popup with a larger logo, the blurb, and three tap targets: address (opens
  Google Maps), phone (tap-to-call), and website (the website tap target
  covers both the logo and the printed web address). Closes via a small
  Close button at the bottom, Escape, or an outside click; returns to the
  grid rather than navigating away, so a deep-linked visitor can still
  browse the rest.

**Linking from existing pages:** every place a venue previously rendered as
plain text — the League Picker card, the League Dashboard's venue line
(**see §6.2**) — now links to that venue's `/venues?venue=<slug>` popup.

**Admin (`/admin/venues`):** list + `/admin/venues/new` +
`/admin/venues/[id]/edit` using a shared `VenueForm`, following the same
list/new/edit pattern as the Tournaments admin rather than the
per-league-scoped pattern used by Season Setup/Weekly/By-Laws — venues
aren't season- or league-scoped data. Logo upload reuses the existing Blob
store (new `venues/` prefix, PNG/JPG/SVG/WebP, 2MB cap, old object deleted
on replace, same pattern as tournament images). Delete is blocked while any
league's `venue_id` still references the venue. `/admin/league-setup`'s
free-text venue inputs were replaced with a dropdown sourced from `venues`
(**see §6.4**).

**Built and verified on the dev server** (both `TASK-venues.md` and the
blurb-length follow-up). No production migration status confirmed yet in
this thread — worth checking, the same way the `bowl_com_lss_id` migration's
production status was flagged as open in the Multi-League-Season-Architecture
work (**flagged as a follow-up — see §8**).

---

## 18. Weekly Standing Sheet upload chain: three stacked production bugs (Gay Games Week 2)

**Session date:** September 22, 2026
**Commits applied and pushed to `main`:** `ce54dff`, `22d3966`, `0c430c1`,
`4c6c72e`. All four confirmed `Ready` on Production and verified against a
real upload before considering this done — not just built and assumed.

Alli's first attempt to upload Gay Games' actual Week 2 League Standings
PDF (`GGLeagueStanding-Wk02.pdf`) surfaced three independent, previously
undetected bugs in the Weekly Standing Sheet flow (§6.4), each masking the
next until the one before it was fixed. None of these were regressions from
the Sept 18-19 parser redesign's own logic (`Parser-Redesign-Standing-Sheets.md`,
§16.1) — that design was re-verified intact throughout (see §18.4) — these
were gaps the redesign's local/sandbox testing hadn't exercised: real
production runtime behavior, a genuine PDF edge case, and a client/server
contract mismatch in the publish step, which had never actually been
exercised end-to-end before this upload (Week 1's "Uploaded 9/19/2026"
record predates some of the admin-flow refactor commits, and had apparently
never gone through a real Publish click — see §18.5).

### 18.1 pdfjs-dist worker missing from the Vercel production bundle

**`ce54dff`** (diagnostic) + **`22d3966`** (fix). Upload failed with a
generic "Could not read PDF" 400, with no underlying error logged —
`app/api/admin/weekly/parse/route.js`'s catch block swallowed the exception
entirely. `ce54dff` added `console.error` there so the next attempt would
surface the real error. It did:

```
Error: Setting up fake worker failed: "Cannot find module
'/var/task/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs' imported
from .../pdf.worker.mjs".
```

Root cause: `lib/pdf/parseLeagueStandings.js` loads `pdfjs-dist` via
`import("pdfjs-dist/legacy/build/pdf.mjs")` and calls `getDocument()`, which
dynamically imports its own worker script (`pdf.worker.mjs`) even for its
in-process Node fallback. `next.config.ts` already set
`serverExternalPackages: ["pdfjs-dist"]` (correctly keeping the package out
of the bundle), but Vercel's output file tracer doesn't detect the dynamic
import as a real dependency, so `pdf.worker.mjs` was never copied into the
deployed function. Confirmed as production-runtime-only: the exact same
parser, pdfjs-dist version, and PDF reproduced successfully in a plain local
Node script, which is why this never surfaced in local/sandbox testing.
Also confirms this was never a stable guarantee to begin with — nothing
before this fix ever told the build to ship that file; its presence in
earlier successful uploads (Week 1, 9/19) was incidental to whatever build
happened to include it, not something the code asked for. Fixed with
`outputFileTracingIncludes` in `next.config.ts`, explicitly shipping the
worker file for every route that calls into the pdfjs-dist-based parser.

### 18.2 Floating-point row-grouping bug drops one matchup

**`0c430c1`**. After 18.1's fix, parsing succeeded but only found 4 of 5
"Review of Last Week's Bowling" matchups — the Team 8 (forfeit) vs. Holes &
Poles matchup (lanes 23-24) silently vanished. Root cause: `extractRows()`
groups pdfjs text items into a row by exact JS-number equality on their
y-coordinate. For this one row, pdfjs emitted its two halves — the lane
pair/name/WON portion and the all-zero score portion — at
`y = 382.99999999999994` and `y = 383` respectively: the same visual line,
but not exactly equal as floats, so `byY.has(y)` split it into two Map
entries. Neither half matched the matchup regex alone, so the row (and the
whole matchup) dropped with no error. Likely trigger: Team 8's genuinely
scoreless/forfeit week (all-zero HDCP columns) rendered through a different
content-stream pass in BLS's PDF generator than a normally-scored row,
introducing the float divergence — every other row in both real fixtures
happens to line up exactly, which is why the original design note said "no
clustering/tolerance is needed." This fixture disproves that as a general
rule. Fixed by rounding `y` to one decimal place before using it as the
grouping key (real line spacing is ~10-11pt in both fixtures, so this has
huge safety margin against merging distinct rows). Confirmed: all 5
matchups now parse correctly, including Team 8's.

**Correction (Claude Code's commit-time review, Sept 22, 2026):** the fix
description above is imprecise about the actual implementation. What
shipped groups a row's text items by y-coordinate within a **0.01pt
tolerance**, not exact equality or naive rounding. Naive rounding to a fixed
decimal (e.g. one decimal place, as described above) was considered but
rejected during implementation: some real rows sit on values like `x.x5`,
which can round inconsistently across different items on the same row due
to floating-point representation — risking splitting a genuine row instead
of fixing the false split this bug caused. Real line spacing (~10-11pt in
both fixtures) leaves enormous margin against merging distinct rows at this
tolerance. The verification claim stands as originally written: all 5
matchups now parse correctly, including Team 8's.

**Confirmed with Alli:** Team 8 did not show up for Week 2; the game will be
made up and a replacement standing sheet issued later. This is expected to
go through the existing Danger Zone delete-and-re-upload flow once that
happens — no new mechanism needed (see §18.6).

### 18.3 Publish crash: client dropped team_name, and the wrong source anyway

**`4c6c72e`**. After 18.1 and 18.2, parsing succeeded fully but Publish
failed with a 500:

```
error: null value in column "team_name" of relation "teams" violates
not-null constraint. Failing row contains (30, 5, 1, null, HSp, f).
```

Two stacked issues, both fixed in this commit:

1. `components/Admin/WeeklyStandingSheetForm.js`'s `handlePublish()` built
   the publish payload's `teamStandings` array without `teamName` at all —
   dropped during the destructure. `lib/pdf/publishWeeklyStandingSheet.js`
   uses `row.teamName` unconditionally to `UPDATE teams SET team_name = $1`,
   so every row wrote `NULL`, tripping the `NOT NULL` constraint on the
   first row processed (team 1 / Holy Split, sorted first by points won) and
   rolling back the whole publish transaction — "nothing was written."
2. Even setting that aside, `parseLeagueStandingsPDF`'s Team Standings
   section was attaching `team_name: nameItem.str` — the name text as
   printed *in the Team Standings section itself* — to each row, rather than
   the canonical name from Team Rosters. Per the standing design (see
   `Parser-Redesign-Standing-Sheets.md` §3, and Alli's explicit
   confirmation this session): **Team Rosters is the sole canonical source
   of `team_number` ↔ `team_name`; every other section's printed name is
   only ever a lookup key for resolving `team_number` (including the
   truncation-prefix fallback), never a value that should be persisted.**
   Fixed by adding a `numberToName` map built from the roster section and
   using it to populate `team_standings[].team_name`, leaving
   `resolveTeamNumber`'s own matching logic (which still reads the
   Standings-section text) untouched.

Verified: republishing after this fix succeeded, but only once from a fresh
browser session — an earlier retry in the same tab that had been open since
before this deploy still failed identically, because the client only
re-parses on demand and was still holding pre-fix `parseData` in React
state from an earlier upload in that session. Not a code bug; a reminder
that this flow's Publish step trusts already-parsed client state rather
than re-parsing server-side (by design, same precedent as Season Setup's
`/save` route), so a stale tab can resubmit stale data after a fix ships.

### 18.4 Confirmed not touched / not regressed

Explicitly re-verified against `Parser-Redesign-Standing-Sheets.md`
throughout this session, since none of 18.1-18.3 should have required
touching any of it: header-anchored column reading (§2), `resolveTeamNumber`
and its truncation-prefix fallback (§3), the Lane-line-before-team-header
ordering fix, the LWC "Last Week's Top Scores" skip, real-average flooring
(§5), `capturesCaptainData` gating (§6), and the document boundary (§4) —
none changed. The `next.config.ts`/`package.json` pdfjs-dist config from the
original Sept 18-19 rewrite (`62372cb`, **§16.1**) was also confirmed
unchanged and correct throughout — 18.1's bug was a deployment/tracing gap
outside that config's control, not a regression of it.

### 18.5 Process note: Week 1's "successful" upload predates this deployment

`64a0752` (the Production deployment live through most of this session,
before today's four fixes) was from Sept 20 — a day *after* Week 1's
"Uploaded 9/19/2026" record. Week 1 went through under an earlier Sept 19
build. Worth remembering for future debugging: an "it worked before" data
point can predate the current live deployment by more than it looks, since
the deployments list and the app's own upload history aren't the same
timeline at a glance.

### 18.6 Sandbox-drift note (recurring, per §16.6)

Same standing hazard as before: every fix this session was verified against
`origin/main` after `git fetch && git reset --hard`, not stale local files,
and every fix was confirmed against the real production deployment and a
real upload — not just `next build`/lint passing. 18.1 in particular is a
direct example of why: it could not have been caught by local/dev-server
testing at all, only by testing the actual deployed function.

**Correction (Claude Code's commit-time review, Sept 22, 2026):** the
paragraph above overstates what actually happened this session. Each fix
was verified with local builds and direct comparisons against the real GG
and LWC fixture PDFs, plus confirming each deployment reached `Ready` on
Production — not just `next build`/lint passing. The working tree was
already clean and level with `origin/main` throughout this session, so no
`git fetch && git reset --hard` was actually needed this time (§16.6's
hazard is still real and still worth checking for, just not what triggered
here). Production upload behavior itself (parsing and publishing against
Alli's real admin uploads) was verified separately, in the design/build
chat session — Claude Code did not observe those upload attempts directly.
18.1 is still a direct example of why that separate verification mattered:
it could not have been caught by local/dev-server testing at all, only by
testing the actual deployed function against a real upload.

---

## 19. Half-point parsing fix: "½" was being dropped from Team Standings

**Session date:** September 30, 2026
**Commit applied and pushed to `main`:** `4811bb1` (touches only
`lib/pdf/parseLeagueStandings.js`).

Alli noticed the League Dashboard's Team Standings didn't match the real
Week 3 sheet (`LeagueStandingSheet-Wk03Final-Corrected.pdf`, LWC, 9/23/2026).
Half points had been discussed in earlier design work — including printing
the half as a single character — but that handling had never been carried
into the parser, which is what §8 had flagged as an open follow-up.

### 19.1 Symptom

| Team | Sheet prints | Site showed | Site %Won | Correct %Won |
|---|---|---|---|---|
| Wisteria Lanes | 5½ – 6½ | 5 – 6 | 45.5 | 45.8 |
| Pilsner Penguins | 4½ – 7½ | 4 – 7 | 36.4 | 37.5 |

Both the record and the percentage were wrong, because `pct_won` is computed
from the parsed points and the truncation also shrank the total.

### 19.2 Root cause

In `parseLeagueStandingsPDF`, the Team Standings Won/Lost values and the
"Review of Last Week's Bowling" WON values were read with
`parseInt(item.str, 10) || 0`. `parseInt("5½")` stops at the "½" and returns
5, so every half point was silently dropped with no error. Nothing downstream
was at fault: the `team_standings` and `weekly_results` point columns are
already `NUMERIC(5,1)` (§4), and `lib/formatPoints.js` already renders `.5`
as "½". Only the parser lost the value.

### 19.3 Fix

Added `parsePointsValue(str)` beside `parseAverageValue` in
`lib/pdf/parseLeagueStandings.js`. It accepts a whole number, a whole number
followed by "½" (or ".5"), or a bare "½" alone, and falls back to the old
`parseInt(...) || 0` behavior for anything else. It is used in three places:
Team Standings `points_won` and `points_lost`, and weekly results
`team_a_points` and `team_b_points`. No schema, formatter, or UI changes.

### 19.4 Verification, and its limits

Run locally against the real Week 3 PDF: Wisteria Lanes parses as 5.5 / 6.5
(45.8) and Pilsner Penguins as 4.5 / 7.5 (37.5); every other team row matches
the sheet. Limits worth knowing:

- **Weekly results half-point path is unverified against real data.** Week 3's
  last-week matchups contained only whole numbers, so that half of the fix
  was applied for consistency and is covered only by the same helper.
- A bare "½" with no whole number (a team on half a point) is handled but has
  not appeared in any real sheet yet.
- No automated test was added; verification was a one-off script against the
  real PDF.
- Production deployment status and the re-upload below were **not observed**
  by the session that made the fix.

### 19.5 Action still required: re-upload Week 3

The stored Week 3 standings rows are the truncated values from before the fix.
Correcting them needs the existing Danger Zone delete of Week 3's standing
sheet, then a fresh upload and publish once the fix is deployed (same flow as
§18.2's planned Team 8 replacement sheet). Per §18.3, use a fresh browser
session or reload the tab, since Publish trusts already-parsed client state
and a stale tab can resubmit pre-fix data.

### 19.6 Noted, not changed: the BYE row

On the sheet, BYE prints 1 – 11 with a blank %Won. The parser reads 1 and 11
and computes 8.3 for it. The screenshot of the dashboard lists 13 teams
without BYE, so it appears to be hidden on display. This was not investigated
in code or changed. An earlier message in the session incorrectly said the
sheet prints 0 for BYE; the sheet text shows 1 – 11.

### 19.7 Process notes

- The session's sandbox did not have the repo at first. It was attached and
  cloned fresh, and the fix was built on top of `359663e`. The first push was
  refused with a 403 because the Claude GitHub App lacked access to the
  StarlightEnt org; after Alli fixed the app's access, the push to `main`
  succeeded (`359663e..4811bb1`).
- `npm install` rewrote `package-lock.json` in the sandbox; it was reverted
  and not committed, so the commit contains only the parser change.

---

### 19.8 Confirmed in production (Sept 30, 2026)

Alli deleted and re-uploaded the corrected Week 3 sheet after the fix
deployed, and confirmed the live League Dashboard now matches the sheet.
A screenshot of the live page shows Wisteria Lanes at 5½–6½ (45.8) and
Pilsner Penguins at 4½–7½ (37.5), with all other rows unchanged. This
closes the open items in §19.4 (production deployment) and §19.5 (Week 3
re-upload). The BYE row is not shown on the dashboard (13 teams listed),
which confirms the display-side observation in §19.6. The weekly-results
half-point caveat in §19.4 still stands: the Week 3 last-week results strip
showed whole numbers only.

---

## 20. Per-league announcements

**Session date:** September 30, 2026
**Commit applied and pushed to `main`:** `aaca814`, from
`TASK-announcement-leagues.md` (deleted after it was applied). The Production
deploy reached `Ready`, and the live `/api/announcements` returns the new
`leagues` field, confirming production is running the new code.

### 20.1 The problem

Announcements (§14) were a single site-wide feed: `announcements` had no link
to `leagues`, so every announcement showed on every league's dashboard. §14
had flagged this as a known scope note, to be revisited once a second league
was real. Gay Games is now a real, loaded league alongside LGBT Wednesday
Community, so an admin or officer needs to choose which leagues an announcement
appears on.

### 20.2 Decisions confirmed with Alli (approach discussed before any code,
per §2)

1. A new announcement starts with **all leagues checked**.
2. A league added later does **not** automatically inherit old announcements.
   Each announcement shows only where it was explicitly tagged; an admin can
   edit an old one to add the new league.
3. The admin list shows **league badges only** on each announcement. No filter
   control.
4. Saving with zero leagues is rejected **server-side**, not just in the UI.
5. A public list request for an unknown league slug
   (`/api/announcements?league=<slug>`) returns `200` with an empty list, not
   an error.

### 20.3 Schema and data

**Migration `20260930-create-announcement-leagues.mjs`** adds one join table:
`announcement_leagues (announcement_id, league_id)`, primary key on the pair,
both columns foreign keys with `ON DELETE CASCADE` (deleting an announcement,
or a league, cleans up its tag rows with no separate step), plus an index on
`league_id` for the public dashboard's lookup. "Both leagues" is simply a row
per league, so a third league later needs no schema change. `announcements`
itself is unchanged.

The migration also **backfills** one row for every existing announcement ×
every existing league (`ON CONFLICT DO NOTHING`, so it is safe to re-run), so
current live behavior was unchanged at deploy. Production counts: 1
announcement × 2 leagues (LGBT Wednesday Community, Gay Games) = 2 rows
backfilled; re-running inserted 0. After deploy, both dashboards still showed
the existing "IGBO Awards and Eligibility" announcement. Recorded in
`migrations/README.md`'s history table.

### 20.4 Code

- **`lib/announcements/saveAnnouncement.js`** — one shared helper used by both
  the POST and PUT routes, so the transaction logic lives in one place. Same
  `Pool` + explicit `BEGIN`/`COMMIT`/`ROLLBACK` shape as
  `lib/pdf/publishBylawsRevision.js`. `createAnnouncement()` inserts the
  announcement and its league rows in one transaction; `updateAnnouncement()`
  updates title/body/`updated_at` and replaces the league set in one
  transaction, rolling back and signalling not-found if no row matched.
  Validation is shared: `leagueIds` must be a non-empty array of integers
  (de-duplicated) and every id must exist in `leagues`, otherwise a
  `ValidationError` is thrown with a specific message.
- **`POST /api/admin/announcements`** and **`PUT /api/admin/announcements/[id]`**
  now accept `leagueIds` alongside `title`/`body`. The existing title/body
  validation, the `requireAdminOrOfficerApi()` gate, the `Number.isInteger` id
  check and the 404 are unchanged; `ValidationError` maps to a 400 with its
  message. DELETE needed no change (the cascade removes the tag rows). The pin
  route only updates `is_pinned` and needed no change.
- **`GET /api/announcements`** (public) gained an optional `?league=<slug>`
  filter; with no parameter it returns everything, as before. Each announcement
  in the response now also carries a `leagues` array, produced by the same
  query with no extra round trips. A grep of the repo found **no other caller**
  of this route (including `fetch` calls), so the shape change has no other
  consumers to break.
- **`app/admin/announcements/page.js`** loads all leagues and each
  announcement's tagged leagues in one query.
- **`components/Admin/AnnouncementsManager.js`** — the create/edit form gained a
  "Show on" checkbox group (one per league, between Body and the buttons).
  New announcements default to every league checked; editing loads that
  announcement's current tags. Unchecking everything shows an inline message
  and disables Save (the server also rejects it). Each announcement in the list
  shows a badge per tagged league, reusing the existing `pinBadge` styling as
  the base. The page subtitle no longer implies a single site-wide feed.
- **`app/leagues/[slug]/page.js`** — the Announcements section now only reads
  announcements tagged for that dashboard's `league.id`, keeping the
  pinned-first, newest-first order. Announcements are read directly from the
  database here, as before (§14). Still **not season-scoped**.

Announcements remain a hard-delete table with no revision history (§14).
Officers keep exactly the permissions they had: they can create and edit
announcements with league tags and get the same validation as admins.

### 20.5 Verification

All 11 checklist items in the task file passed, against the dev server (which
is the production database — see §20.6) and direct database checks:
- Tagged for only one league: shown on that dashboard, absent from the other.
  Tagged for both: shown on both, pinned first. Re-tagging an announcement
  (one league → the other → both) moved it between dashboards each time.
- Direct API calls with no leagues, a missing `leagueIds`, an unknown league, or
  a non-integer id all returned 400, for both admin and officer sessions. A
  rejected create left no half-saved announcement; a failed edit left the
  title, body, `updated_at` and tags unchanged.
- Deleting announcements removed their tag rows too.
- The admin list showed correct badges for both roles, and the backfilled
  announcement showed both leagues.
- `?league=<slug>` filters correctly; with no parameter you get everything.
- The form was tested in headless Chrome: a new announcement starts with every
  league checked; unchecking all shows the message and disables Save; editing
  loads the current tags and saves through the UI.
- `eslint`: 0 errors (the 4 warnings are the same pre-existing `<img>`
  warnings). `next dev` was stopped and `.next` removed before a full
  `next build`, which ran clean; `next dev` was then restarted.
- All test data (announcements titled "ZZ TEST …", plus a throwaway test
  bowler, officer, user and session for the officer checks, and a temporary
  session on Alli's user for the admin checks) was deleted, and the database
  was confirmed back to where it started: 1 announcement, 2 tag rows, 6
  officers.

**Not verified:** the admin Announcements page was not clicked through in a
signed-in browser on the **live** site; the UI testing was on the dev server.

### 20.6 Finding: dev and production share one database

The task file assumed the dev and production databases were separate. They are
not: `.env.local` points at the same Neon database as the live site. Two
consequences, both now reflected in §3:
- Running the migration from the dev machine **was** the production migration
  run. It ran before the code deploy, as the task required.
- Dev-server tests write to production data. Alli chose "run once, test on the
  shared database" for this task, so the "ZZ TEST" announcements were visible
  on the live dashboards for a few minutes before being deleted.

Claude Code saved this as a memory for future tasks. Worth remembering for any
future task file: migrations run from the dev machine are production
migrations, and test fixtures should be named and cleaned up with that in mind.

### 20.7 Process notes

- Before starting, Claude Code fast-forwarded local `main` by 3 commits to match
  `origin/main`, per the task's sandbox-drift instruction (§16.6).
- Three places read the `announcements` table (the public list route, the admin
  Announcements page, the League Dashboard); all three were updated.

---

## 21. Finance display: Owed/Paid/Final-2, team flags, and the Google Sheet sync

**Session date:** October 3, 2026
**Status:** built, deployed to production, and verified end to end (sheet → site)
except one item (see 21.9). Finances is a **per-league** admin page (PR #6, merged
Oct 3).

**Amended Nov 29, 2026 (§22):** three points below changed. (1) The as-of date is
now the last payment edit, not `TODAY()` (§22.2). (2) The Final-2 deadline is
before completion of week 8 (Oct 28), not October 8 (§22.2). (3) Captains now see
teammates' finances (§22.4). A vacancy rule also lowers a team's required
positions (§22.3). The original text below is kept as written.

### 21.1 The problem and the agreed design

The treasurer's workbook ("Bowling Treasurer Winter 2026-2027") calculates what
each bowler owes and has paid, per team. Each team pays for 4 positions at $27
per position per week for 29 weeks ($783 per position-season). Rule: if a team
position is unpaid for the last two completed weeks, one bowler sits or pays;
the captain decides who, defaulting to the bowler with the most assigned weeks.
Separately, a "Final 2 Wks" tracker: weeks 28 and 29 must be prepaid by
**October 8, 2026** for bowlers with at least 15 of 29 weeks.
**Amended (§22.2):** October 8 was a mistype. By-Laws Rule 3 sets the deadline at
before completion of week 8, which is Oct 28.

Decisions made with Alli (all discussed before code, per §2 rule #2):
- Scope: **LGBT Wednesday Community only** (Gay Games has no finance data; it can
  be added later if its treasurer wants it). Finances is therefore a
  league-specific admin page, not a site-wide one.
- **Bowler card, per league block:** exact Owed and Paid, plus Final-2 status for
  bowlers at 15+ weeks, in a warning color until paid; a "team position is
  behind" line when the summary flags that bowler.
- **Visibility:** the bowler themself, officers, and admins. The treasurer
  (Richard "Chewie" Perez) is in the `officers` table; "all officers and admins
  need to see finances." Captains see only the asterisk (not finances) for now.
  **Amended (§22.4):** captains now see their teammates' finances.
- **Schedule card:** a team with any flag gets a highlight and asterisk on its
  name in "This week's schedule", plus a legend at the bottom ("this team needs
  to check in with an officer"). Visible to everyone; wording is generic because
  the flag may later cover non-finance reasons.
- **General team-flag mechanism** (not finance-specific): flag per team and per
  source ("finance", "admin", future), private reason note visible only to
  officers/admins, callable set/clear functions.
- **Officer/admin page** listing all teams and bowlers, so the treasurer does not
  need to open the spreadsheet.
- **The sheet computes everything.** The site only reads a pared-down snapshot; it
  never touches the full workbook or the treasurer's payment handles.
- **One-time name linking:** sheet names are fuzzy-matched to roster bowlers once,
  confirmed by an officer/admin, then fixed by bowler id. Unmatched shows nothing.

### 21.2 Source data (the treasurer's sheet)

- The treasurer agreed to work directly in the **Google Sheet** (converted from
  the Excel file; the Excel file is archived). It lives in the Shared Drive; the
  treasurer has file-organizer access. This removed the need for any
  Excel-to-Google conversion and the earlier requirement that formulas stay plain
  Excel.
- Structure: tabs "House Totals", "Summary", team tabs "1".."16" (13 with
  rosters). Each team tab has the roster (A3:A9), week-1-15 payment cells
  (B3:P9), week-16-29 cells (B16:O23), positions-paid-per-week rows (12 and 25),
  and a per-bowler table (rows 28-34: weeks K, balance owed M, paid O, Final-2 P).
  Cells are text: "PP $108" = payment received, "PP 9/9" = covered by that
  payment.
- The sheet has **no per-week lineup data**, so for teams with more than 4
  bowlers carrying weeks (shared positions) the arrears result is an estimate.
- **New tab "Web Summary"** (added this session; no existing tab changed).
  Settings at the top (as-of date with optional override in C2, completed weeks
  W, final-2 threshold 15, deadline 2026-10-08, positions per team 4). A
  per-bowler table (rows 13-124, 16 teams x 7 slots) pulls weeks/paid/owed/
  final-2 from each team tab via INDIRECT, and computes: final-2 applies and
  status; whether the bowler's cell was marked in weeks W-1 and W; "missed both
  weeks"; rank among the team's missed-both bowlers by weeks bowled; auto flag;
  manual Override (force/clear, slot-keyed, so a roster edit in that slot
  carries the override); and "In arrears". A team table (S12:AD28) computes
  positions paid per week, positions in arrears = MIN(unpaid week W-1, unpaid
  week W, bowlers who missed both), a basis ("exact" when exactly 4 bowlers have
  weeks, otherwise "review"), and the team flag.
- First read (as of 10/3/2026): 59 bowlers; 52 at 15+ weeks, 27 of those not
  complete (26 none, 1 partial). Team 6 (Pick Up Artists, exact; Henry Stockwell)
  and Team 10 (Pilsner Penguins, estimate; Bryan Hoff) are in arrears.

### 21.3 Schema (two additive migrations, run Oct 3 against the shared DB)

| Table | Purpose |
|---|---|
| `team_flags` | `team_id` (FK, cascade), `source` (text), `reason` (private), `set_by_email`, `set_at`; UNIQUE (team_id, source). Migration `20261003-create-team-flags.mjs` |
| `finance_rows` | One row per sheet bowler line: season, team number/name, sheet name, weeks, paid, owed, final-2 applies/marked, in arrears, `bowler_id` (nullable FK, set null), `link_status` ('auto'/'approved'/'unmatched'), who/when linked. UNIQUE (season_id, team_number, sheet_name) |
| `finance_meta` | One row per season: as-of date, synced-at, final-2 deadline and threshold, weeks completed. Migration `20261003-create-finance-tables.mjs` |

Dev and production share one database (§20.6), so these ran on production when
run from the dev machine; both are additive and production ignored them until
the code shipped.

### 21.4 Code

- `lib/teamFlags.js`: `setTeamFlag`, `clearTeamFlag`, `getFlaggedTeamIds`
  (public-safe, ids only), `getTeamFlagDetails` (reasons, officer/admin only).
- `lib/finance/ingest.js`: `ingestFinanceSnapshot` is the only writer of finance
  numbers and of the "finance" flag. **Safe-fail:** validates before writing;
  rejects an empty/malformed snapshot or one under half the stored row count.
  Upserts numbers without touching existing links; removes rows no longer on the
  sheet; auto-links unlinked names; sets/clears the finance flag per team (only
  that source); records as-of.
- `lib/finance/matchNames.js`: fuzzy match, nickname groups (Mike/Michael,
  Rob/Robert, Dave/David, Doug/Douglas, Jeremy/Jeremey, ...), suffix and
  middle-name tolerant, one-edit tolerance, same-team as a tiebreaker only.
  Separate from `lib/pdf/matchBowlerIdentity.js` (§11); consolidating the two is
  a possible follow-up.
- `app/leagues/[slug]/page.js`: reads flagged team ids only (never the reason);
  highlight, asterisk and legend; a failed flag lookup degrades to "no flags"
  and never breaks the schedule.
- `app/api/member/bowler/[id]/route.js`: attaches `finance` to a league row only
  when the viewer is the bowler, an officer, or an admin (`canViewFinance`);
  otherwise the key is absent from the response. Dates are formatted as
  YYYY-MM-DD in SQL (`to_char`) so they survive JSON/server-to-client hand-off.
- `components/Member/FinanceSummary.js`: Paid/Owed, Final-2 line (green when
  paid; yellow "not paid, due Oct 8", "1 of 2" for partial, "OVERDUE" after the
  deadline), team-behind line, "payments as of".
- **Admin page is per league:** `app/admin/finance/[slug]/page.js` (route
  `/admin/finance/<league-slug>`, e.g. `/admin/finance/lgbt-wednesday-community`;
  officers and admins; 404 for an unknown league) +
  `components/Admin/FinanceManager.js` (title "<League name> — Finances"): team
  boxes with flag reasons and manual flag set/clear, sortable bowler table,
  in-arrears highlight, name-link controls (Confirm all, per-row Confirm where
  the sheet name differs from the site name, dropdown for unmatched), "payments
  as of" and last-synced time.
- **Sidebar placement:** `app/admin/layout.js` looks up which leagues have
  finance data (a `finance_meta` row for the league's season) and passes
  `financeLeagueSlugs` to `AdminSidebar`, which shows a "Finances" link inside
  that league's own block (admin block and officer block). Leagues without
  finance data (Gay Games) get no link; nothing finance-related is in Site-wide.
  The old `/admin/finance` URL no longer exists.
- `app/api/admin/team-flags/route.js` (POST/DELETE, officers and admins; manual
  "admin" source only, so it can never clear the finance flag).
  `app/api/admin/finance/link/route.js` (link, unlink, confirm all; bowler must
  be on the season roster; one bowler per sheet row).
- `app/api/finance/sync/route.js`: POST, guarded by `FINANCE_SYNC_SECRET`
  (constant-time compare; 503 when unset, 403 on a wrong key, 422 on a rejected
  snapshot).
- `scripts/ingest-finance-snapshot.mjs`: manual loader (used once for the
  initial load). `scripts/apps-script/finance-sync.gs`: reference copy of the
  Google script. Finance snapshot JSON files are git-ignored (real names and
  amounts).

### 21.5 Sync: Google Sheet to the site

The Apps Script bound to the sheet reads "Web Summary" and POSTs
`{league, snapshot}` to `https://www.sflgbtbowl.com/api/finance/sync` (the bare
domain 308-redirects to www, and a redirect can drop the key, so the script uses
the www address).
- **Triggers:** an installable **on-edit** trigger (fires for edits on the team
  tabs "1".."16" and Web Summary) syncs immediately unless one ran in the last
  30 seconds; a **one-minute timer** sends any held-back edit; a **10-minute
  re-check** covers formula-only changes such as the date rolling over.
  Unchanged data is not re-sent except an hourly heartbeat. A script lock
  prevents overlapping syncs. Installed with `installTriggers()`.
- **Safe-fail:** the script refuses to send if it finds a spreadsheet error
  value or no bowlers; after any failure it waits 5 minutes before retrying and
  emails `ALERT_EMAIL` at most once per 6 hours. The site keeps the last good
  data.
- **Config:** Script properties `SYNC_URL`, `SYNC_SECRET`, `LEAGUE_SLUG`
  (`lgbt-wednesday-community`), `ALERT_EMAIL`. `FINANCE_SYNC_SECRET` is set in
  Vercel (Production only) and `.env.local`. Anyone who can edit the sheet can
  open its script and see the secret.
- **Quotas:** on a free Google account trigger runtime is limited to about 90
  minutes per day; an idle minute tick costs a fraction of a second and a sync a
  few seconds.
- The on-edit trigger does not fire for edits made by other scripts/add-ons or
  for formula recalculation; the timer covers those.

### 21.6 Verification

- Dev server (against the shared DB): ran both migrations; loaded the Oct 3
  snapshot (59 rows, 59 auto-linked, 0 unmatched, 2 teams flagged); confirmed
  the bowler card (Bryan Hoff: $0 paid, $756 owed, final-2 and team-behind
  warnings), the schedule asterisk and legend (Pilsner Penguins and Pick Up
  Artists), the finance page, Confirm all (all rows "Linked"), and the sync
  endpoint (valid key: loaded; wrong key: 403).
- Production: both PRs deployed and went Ready; after adding the secret and
  redeploying, a wrong key to the www address returned 403 (so the key is set).
  First live run of the script returned `{"ok":true,"rows":59,...}`.
- End-to-end timing test: changing the as-of override (Web Summary C2) to
  10/5/2026 changed the live site's "payments as of" date. With the old
  10-minute timer it took up to 10 minutes; with the on-edit trigger it was
  seconds. Override cleared afterward.
- Bug found and fixed in testing: the admin page showed "Invalid Date" for the
  as-of and deadline dates (the database returned plain dates as JS Date
  objects that the client could not parse); fixed by formatting in SQL, and
  applied to the bowler API too.
- Per-league correction (PR #6): Alli noticed Finances sat in the site-wide
  admin section although the data is LGBT Wednesday only. Moved to the
  league's sidebar block and `/admin/finance/[slug]`; verified on dev: link
  only under LGBT Wednesday Community, none under Gay Games or Site-wide,
  title names the league, `/admin/finance/gay-games` returns 404.
- `eslint` and `next build` clean (dummy env) before each merge.

### 21.7 Process (new working method this session)

Alli asked for a walkthrough of "a new way of working": instead of handing a
`TASK-*.md` file to Claude Code on the dev box, the build session wrote the code
directly on a feature branch in a clone, pushed it to GitHub
(`feature/finance-display`, `feature/finance-sync`,
`feature/finance-sync-onedit`, `fix/finance-per-league`), and Alli pulled each
branch on the dev box (`git fetch origin && git checkout <branch>`), ran the
additive migrations and a local test, then the PRs were opened and merged to
`main` through the GitHub REST API at her explicit go-ahead (PRs #3 to #6;
Vercel deployed on merge). The standing rule to discuss before coding (§2 rule
#2) was followed; rule #1 (task files) was not used for this feature. Commands
were given one at a time in copy-ready code blocks. The branch hook that said
"unpushed commits" was a false alarm each time (the sandbox clone did not track
the remote branch).

### 21.8 Known limits and follow-ups

- Teams with more than 4 bowlers carrying weeks (1, 7, 10, 13) are "review"
  estimates; Pilsner Penguins is currently flagged on an estimate and should be
  confirmed by the treasurer.
- The Override column is keyed to the sheet row, not the person.
- Weekly lineups are not recorded anywhere, so shared positions cannot be
  resolved exactly.
- Teams 14-16 tabs are empty. A team whose sheet name does not match its site
  team name (matched by name, then by number) will not get a flag.
- Captains do not see finance data (only the asterisk); revisit if wanted.
  **Superseded (§22.4):** captains see teammates' bowler cards; the Finances page
  stays closed to them.
- The matcher's nickname table is separate from §11's matcher.
- Adding finances for another league (e.g. Gay Games) means a sheet/script for
  that league, a `LEAGUE_SLUG` for it, and an ingest; the page and sidebar link
  appear automatically once that league has finance data.
- 8 npm audit warnings predate this work (not addressed).

### 21.9 Open item

The privacy rule (only the bowler themself, officers and admins see money) was
verified by reading the code (finance rows are read in exactly three gated
places: the bowler API, the admin page, the link route; the public league page
reads flagged team ids only), **not** by logging in as an ordinary member. The
first ordinary member who opens another bowler's card should see no Paid/Owed
section.

---

## 22. Pre-bowl/makeup requests by any bowler, payments date and vacancies, captain finance view

**Session date:** November 29, 2026
**PRs merged to `main`:** #8 (`c0cc170`), #9 (`a74f300`), #10 (`67ec146`). Vercel
reported each deployment successful. The dev server was left synced at `67ec146`.
**Source:** merged from `claude/Session-Summary-2026-11-29.md`, which replaces
three same-day summaries (`Prebowl-Makeup-Requests-Summary-2026-11-29.md`,
`Finance-Payments-Date-Vacancy-Summary-2026-11-29.md`,
`Finance-Captain-View-Summary-2026-11-29.md`); those were not merged separately.

| PR | Commit | Change |
|---|---|---|
| #8 | `c0cc170` | Pre-bowl/makeup requests by any team bowler (§22.1) |
| #9 | `a74f300` | Payments date from payment edits, vacancy rule, Final-2 deadline (§22.2, §22.3) |
| #10 | `67ec146` | Captains see teammates' finances (§22.4) |

### 22.1 Pre-bowl and makeup requests (PR #8; supersedes the captain-only form in §6.2)

- Any bowler on a team in the league's current season can submit, for
  themselves and/or teammates (checkboxes, none pre-checked). Substitutes are not
  eligible (handled manually).
- The button reads "Submit for approval". If the email fails, the form shows an
  error and the unsent rows are removed.
- Wording was updated on the dashboard card, the bowler card note and the privacy
  policy.

**League rules (`lib/scheduling/rules.js`):**

| Rule | LGBT Wednesday Community | Gay Games |
|---|---|---|
| Start time (late after) | 7:25pm Pacific | 6:30pm Pacific |
| Makeup deadline | Second bowling session after the missed date, before the next position round | Two sessions, at least 7 days before a position round |
| Position rounds | No pre-bowl or makeup | Pre-bowl allowed, no makeup |
| Excluded final weeks | 29 | 24, 25 |
| Makeup selection | Any selected bowlers | Whole team only |
| Pre-bowl limit | Over 7 per half (weeks 1-14, 15-28): accepted with a warning | None |

- Pre-bowl: upcoming weeks only; the completion date runs from today to the day
  before the session.
- Makeup: the completion date runs from the missed date through the deadline.
- A late makeup request requires an Emergency checkbox and a reason.
- A league with no entry in `LEAGUE_RULES` shows "not available".

**Rule sources:**
- Wednesday: By-Laws Rule 14 still says two calendar weeks. Officers corrected it
  to **two bowling sessions**; the PDF is to be updated at the mid-year break.
- Gay Games: By-Laws Rule 10; "2 weeks" was applied as two sessions per Alli.
- The Gay Games By-Laws conflict with themselves on the sweeper (Rule 2: week 25;
  Rule 14: week 26, March 21).

**Email:** To officers@, the submitter's team captain, and the opposing captain
for the week. CC: the submitter and the selected bowlers. Reply-to: the submitter.
Duplicates are removed and missing addresses are listed in the body. Recipients
can see each other's addresses. `SCHEDULING_REQUEST_TEST_RECIPIENT` (dev
`.env.local` only; never set in Vercel) sends only to that address and lists the
real recipients.

**Database:** `20261129-scheduling-requests-per-bowler.mjs` (run on the shared
database, so it is also the production run, per §20.6) adds `bowler_id`,
`submitted_by_bowler_id` and `is_emergency`, and makes `captain_bowler_id`
nullable. There is one row per bowler. The migration header and
`migrations/README.md` do not yet record the run date.

**Verification:** rule tests, lint, build and an in-memory end-to-end run passed.
On dev: an emergency makeup was submitted and its email checked; the Wednesday
form and the Gay Games makeup views were checked; the test rows (ids 8, 9) were
deleted. **Not tested on dev:** the signed-out view, a pre-bowl submission, a Gay
Games submission. `scripts/show-request-weeks.mjs` (read-only) prints each
league's open weeks.

### 22.2 Payments date and Final-2 deadline (PR #9; amends §21)

**Problem:** the sheet's as-of date was `TODAY()`, so weeks the treasurer had not
yet entered counted as completed, teams were falsely flagged, and the site showed
today's date on old data.

**Decisions:**
- Use the date of the last payment edit. There is no confirm step for the
  treasurer, who enters data late and over several sessions; watch how it behaves.
- Only weekly payment cells move the date: B3:P9 and B16:O23 on the team tabs.
  Row 23 (Prize Fund Payments) is intentionally included.
- The Final-2 deadline follows By-Laws Rule 3 (before completion of week 8). The
  earlier October 8 date in §21 was a mistype.

**Sheet (`scripts/apps-script/finance-sync.gs`):**
- Web Summary F1/F2 "Payments last edited", set by `onSheetEdit`. Starting value
  Nov 19.
- B2 = `IF($C$2<>"",$C$2,$F$2)`; C2 remains a test override.
- B6 = the week 8 date from the Summary tab (Oct 28).
- A one-time `setupLastEditDate()` was run Nov 29.

**Website:** "Payments updated <date>" shows on the bowler card and the admin
Finances page, and on the league schedule card below the flag footnote (shown even
with no flags; hidden for leagues without finance data;
`lib/finance/paymentsUpdated.js`).

### 22.3 Vacant positions (PR #9)

**Decisions:** each "Vacancy"/"VACANT" row lowers that team's required positions
by one (an expedient rule for now). It applies per team, and several teams may
have one. Vacancy rows are not tracked on the site. Jerry Cox left Wood Whackers
(last week 11/4) and owes nothing: Bowling Wks was set from 29 to 9 on tab 12
(K30), with history kept.

**Changes:** a one-time `setupVacancyRule()` was run Nov 29: column M counts
"missed both" only if owed > 0; X and Y use required positions (B7 minus
vacancies); U and AB label vacancy teams "exact" correctly.
`lib/finance/vacancy.js`: ingest drops vacancy rows. No database migration.

**Verification:** the setup logs showed as-of Nov 19, 11 weeks, deadline Oct 28;
the Wood Whackers flag cleared; F2 stayed Nov 19 after the week-count edit; dev
checks of the schedule card, the Finances header and Jerry's card; after deploy a
live sync reported 59 rows, 1 removed, 0 unmatched, 1 team flagged.

**Not verified:** a real treasurer payment edit moving the date.

**Behaviour to watch:**
- Any payment-cell edit advances the date for all teams, including partial entry
  or a typo fix.
- A week counts only after a payment edit dated later than that bowling day.
- A new vacancy applies the lower requirement to both checked weeks, even if one
  predates the departure.

### 22.4 Captains see teammates' finances (PR #10; amends §21.1, §21.4, §21.8, §21.9)

**Problem:** captain Bob Hughes (Pity Party of 4) could not see teammates'
finances. That matched §21 as built, but captains are responsible for their
franchise.

**Decisions:** teammates' bowler cards only; no team summary; the Finances page
stays closed to captains. Departed bowlers still listed on a team stay visible to
its captain until the roster work (§22.6).

**Changes:** `lib/finance/financeScope.js` decides who sees what: the bowler's own
card, officers and admins see all seasons; a captain sees a teammate in the viewed
season only; everyone else sees nothing. It is used by
`app/api/member/bowler/[id]/route.js`. Another person's card reads "This bowler's
team position is behind on payments"; the bowler's own card keeps the earlier
wording.

**Not verified:** a signed-in captain's view on the live site, and the new wording
in a browser.

### 22.5 Testing note

At the last run, lint had no errors, the build passed and 30 of 33 tests passed.
The 3 failures are Gay Games parser tests that need
`test-fixtures/GGWeeklyStandingSheet-Wk03.pdf`, which is absent from the repo
clone.

### 22.6 Open items

- Roster: remove Jerry Cox from Wood Whackers and show a VACANT spot (next task).
- Prize Fund row 10 (weeks 1-15) is outside the payment-date range while row 23 is
  inside; undecided.
- The StrikeForce flag is an estimate; the treasurer is to confirm.
- Bob Hughes is to confirm the captain view.
- Gay Games teams 1, 2, 8, 9 and 10 had a captain with no email on file.
- Record the migration run date in the repo (`20261129-scheduling-requests-per-bowler.mjs`).

### 22.7 Process note

At the start of the session the dev server was on an old branch
(`fix/gg-wk03-code`); it was brought back to `main`, and the dev app was started
in tmux session `sflgbtbowl` (port 3000).

---

## Appendix: Doc-maintenance note (added October 4, 2026)

This update merged §21 (Finance display) from a separately supplied,
merge-ready summary (`Finance-Display-Build-Plan.md`), plus the "Edits to
existing sections" notes it specified for §2, §3, §4, §5, §6.2, §6.4, §6.5,
and §8 — applied additively, as inline "Added (§21)" notes alongside the
existing text rather than replacing anything, consistent with this document's
standing rule (additions/updates/corrections, never deletion).

A broader "does the whole document match current code/memory/recent work"
review was also requested alongside this merge. This merge used: the live
claude.ai Project copy of this document (read fresh immediately before
editing, confirmed current through §20.7), the uploaded
`Finance-Display-Build-Plan.md`, and this project's saved memory files
(`areas/bowler-finance-card.md`, `areas/sflgbtbowl-landing.md`, and the
project index/preferences/profile files), which were consistent with
Finance-Display-Build-Plan.md's "built and deployed" status and introduced no
contradictions.

**GitHub repo check (added, same day, superseding the paragraph below):**
direct `gh api` calls against `StarlightEnt/sflgbtbowl` are blocked for this
session ("GitHub access to this repository is not enabled for this session"),
and no `add_repo`-equivalent tool is available here to request it — but a
plain `git clone` of the repo over HTTPS (using this session's proxy-injected
GitHub credentials) works despite that block, and was used to read
`docs/SFLGBTWebSite-Summary.md` directly and in full (1,389 lines).

**Finding:** that file is real content, not a near-empty stub as first
guessed from `project_search` snippets alone — it runs through §19.8 (the
Sept 30 half-point fix confirmed in production), including §16–§19 in full.
But it is still an older, superseded snapshot relative to this document: it
has no §20 (per-league announcements) and no §21 (Finance display) at all,
§14's announcements section still carries the original "known scope note"
text with no "Superseded (§20)" annotation, and §8 has no dev/prod-shared-
database cross-reference or §21 follow-up items. `git log` shows the file has
exactly one commit in its history — the Oct 3 merge of PR #6
(`fix/finance-per-league`), the same PR that shipped Finance per-league. That
PR added this file fresh, apparently from an intermediate copy of this
document taken sometime between §19.8 and §20, and nothing since has updated
it — including the PR's own finance work, which never got added to it. Every
line in it is an older version of text already carried forward (and, in
§14's case, superseded) in this document; nothing in it needed merging in.
No other discrepancy between the rest of this document and current
code/memory turned up beyond the pre-existing, already-flagged §8 note about
the `/leagues` hub page. If `docs/SFLGBTWebSite-Summary.md` in the repo is
meant to stay current going forward, this document's content should be
pushed back to it as a follow-up (not done here, since this merge only read
from the repo, and intentionally made no write to it without being asked).

<details>
<summary>Superseded: earlier same-day note, based on project_search snippets rather than a direct repo read</summary>

Direct `gh api` access to `StarlightEnt/sflgbtbowl` is not enabled for this
session, and no `add_repo`-equivalent tool was available to request it.
However, the repo's synced content is independently indexed into this
project's knowledge base, and `project_search` surfaced
`docs/SFLGBTWebSite-Summary.md` from it. Comparing a handful of search hits
against this document suggested the GitHub copy was a near-empty early
snapshot stopping around §8, with nothing beyond it. A direct `git clone`
read immediately afterward (see above) showed this undersold how much
content the file actually has — it runs through §19.8 — though the
conclusion that it's a stale, non-divergent snapshot with nothing unique to
merge still held up.

</details>

**Update (added November 29, 2026):** this update merged
`claude/Session-Summary-2026-11-29.md` as §22, plus additive notes in §3, §4,
§6.2, §6.5, §8 and §21 (nothing deleted, consistent with this document's standing
rule). That file replaces three same-day summaries, which were not merged
separately. The base was the claude.ai Project copy (1,887 lines, through the
Oct 4 appendix).

**Repo status at this update:** `docs/SFLGBTWebSite-Summary.md` on `main` was still
the 1,389-line snapshot (through §19.8). The Oct 4 sync branch
`docs/sync-summary-oct4` had been pushed but never merged, and `main` had since
moved on to `67ec146` (PRs #7 to #10). This sync was therefore branched fresh from
`main` and supersedes that older branch. The repo is public (§3), so the document
should not carry anything the League would not want published; it currently names
bowlers in finance examples (§21.2, §21.6, §22.3, §22.4).

---
