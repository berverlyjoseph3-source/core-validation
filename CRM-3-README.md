# Feature 3: CRM and Leads, plus the five outstanding Team Hardening fixes

Applies on top of `feature/team-hardening` (commit 34ee6c5). Nothing is recreated: the hardening code is
kept, and the corrections below are focused changes on top of it.

```bash
git switch feature/team-hardening   # or main, once hardening is merged
git switch -c feature/crm-leads
# unzip this folder over the repo (keep .git and your lockfiles are included), then:
git add -A && git commit -m "feat(crm): organization-scoped CRM and Leads; verification and invitation race fixes" && git push -u origin feature/crm-leads
```
Check the Actions tab. When both jobs are green, tell me "CRM passed". If a step fails, the workflow prints the API log.
Production database: run `npx prisma migrate deploy` yourself after a backup (migration `20250222000000` moves existing CRM/lead rows into each owner's personal workspace). Nothing in this package runs migrations anywhere but throwaway CI databases.

## Part 1. The five outstanding fixes

| # | Item | What was done |
|---|------|---------------|
| 1 | No tests for verifyEmail / resendVerification | New `scripts/verification-smoke.mjs` (42 checks): valid, invalid, missing, malformed, expired, reused and mismatched-email tokens; hashed storage; 20 simultaneous clicks on one link (exactly one wins); service-level races; resend over HTTP (401, 200, rate limit 5/hour, old link dies); delivery failure, delivery exception, token-creation failure and recovery; every outcome gives an identical anonymous response. Runs in CI. |
| 2 | Verification race | `claimVerificationToken` is one transaction: the token claim re-checks unused AND unexpired, then the user update re-checks the account's CURRENT email; if either fails the whole transaction (including the token claim) rolls back. Tests cover expiry and email change between lookup and claim, the rollback, and 12 concurrent claims. |
| 3 | Invitation expiry race | `claimPendingInvitation` is a single conditional update that re-checks status, the one-time token hash, the invited email AND expiry at the moment of the claim. Tests: expiry between lookup and claim, renewed invitation (old token), wrong email, declined, 10 concurrent claims. |
| 4 | Resend false success | The email sender's `{success:false}` was ignored and a failed token creation returned null that nobody checked. `issueEmailVerification` now reports exactly what happened; old links are replaced in one transaction (a failure can no longer leave the account with no valid link); `resendVerification` returns an internal outcome; `describeResendOutcome` decides what the user sees: signed-in users get the truth (503 with a retry message on failure), anything reachable anonymously gets one identical generic response. Failures are logged internally. The endpoint is now rate limited (5/hour). |
| 5 | Dependency and build validation | `npm ci` succeeds from both lockfiles; `prisma validate` passes; all migrations apply to a fresh pgvector database; new `scripts/check-schema-drift.py` (CI step) proves every column, enum type and unique index in schema.prisma exists in the migrated DB; raw-SQL check; API type check, 207 API checks, 61 frontend tests, 3 live contract tests, production build. Dev-tool findings reviewed separately (below). CI now uses `npm ci`. |

Mutation-tested: removing the expiry condition, the email condition, the delivery-failure handling or the invitation expiry condition makes the matching tests fail.

### Found while doing this
- **Verification emails pointed at a page that does not exist.** The link was built from `APP_URL` (the website) as `/verify-email`, but verification is an API endpoint; clicking the link went nowhere, so nobody could verify by email. It now uses `API_URL` (`/api/auth/verify-email`, which redirects to the login page, which already understands the result). Set `API_URL` in production.
- Email data (links, tokens) is redacted from the email log and application log.

### Dev-tool dependency review (separate from production; 0 production findings in both apps)
| App | Dev-only findings | Where |
|---|---|---|
| API (11) | 10 high, 1 moderate | `prisma` CLI (+ `@prisma/config`, `effect`, `deepmerge-ts`; fix is Prisma 7), the typescript-eslint v6 chain + `minimatch` (lint only), `nodemon` |
| Frontend (15) | 5 critical, 8 high, 2 moderate | Vite 5 / Vitest 1 / `@vitest/ui` / `@vitest/coverage-v8` / `tinypool` / `esbuild` / `vite-node` (the dev server and test UI), `jsdom` + `parse5`, the typescript-eslint v6 chain + `minimatch` |
None of these ships to users or runs on the server. The Vite/Vitest ones matter only while developing: do not expose the dev server or the Vitest UI to a network. Fixes need major upgrades (Vite 8 + Vitest 5 hit an npm peer conflict here; Prisma 7 is a migration of its own); they deserve a separate change.

## Part 2. CRM and Leads (organization-owned from the start)

Recovered from the original: companies, contacts, deals (pipeline), contact timeline/notes, leads, lead scoring fields,
lead conversion, bulk lead actions. Messages/conversations are a separate feature and are NOT included.

**Isolation (the acceptance criterion from the earlier review):**
- Every CRM and lead row has a required `organization_id`; `user_id` now means "created by". Access is decided only by organization.
- Routes: `/api/organizations/:orgId/crm/...` and `/api/organizations/:orgId/leads/...`, behind `requireOrganizationRole('MEMBER')`. Non-members get 404 (same as a missing organization).
- Records that reference each other (a contact's company, a deal's contact...) must be in the same organization: checked in code AND enforced by database triggers (a deal pointing at another organization's contact is rejected by the database itself; tested by bypassing the application).
- Roles: any member can read and work with CRM data; deleting contacts/leads (single or bulk) needs ADMIN.
- 25 isolation checks (of 78 CRM checks): every read/edit/delete/convert/note/move through another organization's path or with another organization's ids returns 404 and changes nothing; Alice's data is verified untouched afterwards.
- Migration `20250222000000` backfills existing rows into each creator's personal workspace (creating one if needed); tested on legacy data.

**Bugs fixed from the original:** deals and contacts could reference other users' companies/contacts and notes could be added to anyone's contact; leads could be converted repeatedly (duplicate contacts) and set to CONVERTED by hand (lead lost, no contact); bulk actions had no size limit; a deal move and its timeline entry were not atomic and concurrent moves overwrote each other (now 409); error logs contained customers' emails; a deal value over ~$21M crashed with a 500; contact emails are normalised; converting a lead now reuses a company of the same name instead of ignoring the lead's company.

**Frontend:** the stores shipped with hard-coded demo contacts, deals and leads, showed them whenever the API failed, and swallowed errors after changing local state (a failed delete looked successful; a failed lead conversion invented a contact in the browser). Rewritten to be server-authoritative: no demo data, real loading/empty/error states, and changes appear only after the server accepts them. The "Add Contact" button did nothing; contact, deal and lead creation dialogs were added. Contact timelines are loaded when a contact is opened (they were never loaded from the server). Pages: `/crm`, `/leads`, linked from `/dashboard`.

## Known limits
- Lists are capped at 500 rows (no pagination or server-side search yet).
- Deal and lead values are entered in dollars (cents internally).
- Lead scoring fields are stored and shown; there is no automatic scoring engine here (the original had none in this module).
- `assigned_agent` on leads is stored, but nothing assigns agents yet.
- Verification and invitation links are single-use GET/page links; some email scanners open links and would consume a verification link (the user can request a new one).
- I could not view the pages in a browser here: layout is covered by tests only. Please open /crm and /leads once.
- Unresolved from before: account squatting ("claim this address" flow), password-reset tokens stored in plain text, SMTP delivery untested, OAuth providers untested.
