# Feature 3 review: six issues investigated and fixed

Applies on top of `feature/crm-leads` (commit 1aa7b6c). Focused changes only; no feature was added in this package.

```bash
git switch feature/crm-leads
git switch -c fix/crm-review
# unzip this folder over the repo (keep .git), then:
git add -A && git commit -m "fix: stale workspace data, legacy CRM links, verification links, browser e2e tests" && git push -u origin fix/crm-review
```
CI now also runs the legacy-data migration check and the browser tests (Chromium is installed by the workflow).
Production database: take a backup and run `npx prisma migrate deploy` yourself. The CRM scoping migration now also quarantines legacy cross-organization links (see 3).

## Confirmed problems, causes, fixes

| # | Issue | Verdict | Root cause | Fix |
|---|-------|---------|-----------|-----|
| 1 | Previous workspace data visible after switching | **Confirmed** (4 separate defects) | (a) nothing cleared the team/CRM/leads stores when a different person signed in, so the next person briefly saw the previous person's data and the app asked for the previous person's workspace id; (b) a slow answer for workspace A could arrive after switching to B and replace B's data; (c) each store action resolved the workspace twice (once for the URL, once for its checks), so a switch in between sent the request to the wrong place; (d) a remembered workspace id was trusted without checking it was one of the user's workspaces, and after being removed from the selected workspace the app kept asking for it until a reload | `session-reset.ts` wipes the three stores whenever the signed-in person changes; every fetch/mutation drops answers for a workspace that is no longer selected; the workspace is resolved once per action; a remembered id is only trusted if it is in the loaded list; a 404 for the selected workspace reloads the list and falls back to the person's own workspace (once, no loops) |
| 2 | Cross-organization access or record assignment | **Not a defect, hardened with tests** | Already enforced in code and by database triggers (previous change). Investigated mass assignment (sending `organizationId`/`userId`/`id` in a body) and found none possible: the schemas strip unknown fields | Added regression tests: bodies carrying another organization's or user's ids land in the URL's organization with the caller as creator, for contacts, companies, deals and leads, and updates cannot move or re-attribute a record |
| 3 | Existing records missing organization ownership | **Confirmed** (not "missing", but wrong) | The migration gave every row an organization (none are NULL), but older code allowed rows to point at another user's company or contact. Those rows were moved into different organizations and left pointing at each other: the migration finished without complaint, the new triggers only guard new writes, and a contact's detail view (which includes its deals and company) would show one organization's data inside another's | Migration now copies every such row in full to `crm_migration_quarantine`, then removes the link (company links are detached, the record is kept; deals and notes that hang off another organization's contact are removed from the live tables). New `scripts/check-crm-migration.py` (a CI step) builds legacy data, runs the migration and verifies: nothing lost silently, nothing left violating, Bob's workspace created, later migrations apply. It fails against the old migration |
| 4 | Valid email tokens unusable when delivery fails | **Confirmed** | Resend retired every older link before sending. If the new email failed, the link the person had already received was dead and the only valid one had never been delivered. (Invitations: a renewal replaces the single stored token by design, but the inviter was never told if the email failed) | New links start inactive and are activated only after the email was really sent, under a lock on the account; a failed send discards the new link and leaves the earlier ones alone; two simultaneous resends leave exactly one valid link. Invitation responses now include `emailDelivered`, and the dialog tells the inviter to share the link by hand when the email did not go out |
| 5 | Mail scanners consuming tokens | **Confirmed for verification, not for invitations** | The verification link was a GET that verified on open (reproduced: one plain GET verified the account). Invitation links open a page that only reads (and needs a login), and accepting is a POST: safe | The email now links to a website page `/verify-email` with a "Confirm my email" button that POSTs the token; the old GET endpoint only forwards to that page and consumes nothing (links already sent keep working); the POST is rate limited |
| 6 | No real-browser end-to-end validation | **Confirmed** | There were only unit tests with mocked APIs and API scripts | Playwright tests (`apps/frontend/e2e`, 8 tests, real Chromium, real API, database and Redis): registering through the form; mail-scanner request vs button; sign out and in as someone else with no reload (including a watcher that fails if the previous person's data is on screen even for a split second); switching workspaces by clicking; removal while the app is open; sending, accepting and re-using an invitation; a stranger's link. Added `@playwright/test` (dev only, no audit findings). CI runs them and uploads the report if they fail |

Also fixed while testing: Team, CRM and Leads were missing from the side navigation (reachable only through links on the account page); invitation dialog selectors/labels.

## Files affected
API: `src/auth/services/password-reset.service.ts`, `src/routes/auth.routes.ts`, `src/services/team.service.ts`, `src/controllers/team.controller.ts`, migration `20250222000000_crm_leads_organization_scoping`, new `scripts/check-crm-migration.py`, scripts `verification-smoke.mjs`, `team-smoke.mjs`, `crm-smoke.mjs`.
Frontend: `src/store/{team,crm,leads}.store.ts`, new `src/store/session-reset.ts`, `src/main.tsx`, new `src/pages/auth/VerifyEmail.tsx`, `src/App.tsx`, `src/components/common/Layout.tsx`, `src/pages/team/Team.tsx`, new `playwright.config.ts` and `e2e/`, `package.json` and lockfile.
CI: `.github/workflows/ci.yml`, `.gitignore`.

## Test results (all run here against real Postgres 16 + pgvector, Redis and Chromium)
- API: `tsc` clean, production build, `prisma validate`, 35 raw SQL queries planned, 0 schema drift, legacy-data migration check passes.
- API smoke checks: 233 pass (auth 13, team 80, verification 56, CRM 84).
- Frontend: `tsc` clean, 82 unit tests (21 new for stale data, recovery and the verify page), 3 live contract tests, production build.
- Browser: 8 of 8 pass.
- Each fix proven by failing without it: reproduction scripts for 4 and 5 (a plain GET verified the account; a failed resend killed the delivered link), the old migration fails the legacy check, removing the session reset fails both the unit tests and the browser test.
- Audits: production dependencies 0 findings in both apps (CI-gated). Dev-tool findings unchanged: API 11 (Prisma CLI, lint chain), frontend 15 (Vite 5, Vitest 1, jsdom, lint chain).

## Remaining unresolved risks
- Quarantine is review-only: nothing reads `crm_migration_quarantine`; someone should look at it after migrating a real database, and drop it when done.
- Invitation renewal still replaces the single stored token, so renewing kills the previous link by design (the inviter is told if the email failed and always receives the new link).
- Some mail scanners follow links and run scripts; the confirmation page needs a click, so only an automated click would consume it.
- The browser tests ran here on Chromium only (the sandbox's bundled build); CI uses Playwright's own Chromium. Firefox/Safari are not covered. Visual layout is still only checked by structure, not by eye.
- Still open from before: account squatting ("claim this address"), plain-text password-reset tokens, SMTP and OAuth providers untested, 500-row list caps, dev-tool vulnerabilities (Vite/Vitest/Prisma 7 need major upgrades).
- The next feature is not in this package.
