# Team hardening (review of Team-2, commit 0909ae2)

Apply this AFTER merging `feature/team` into `main`, on its own branch:
```bash
git switch main && git merge feature/team && git push        # Team-2 is already green
git switch -c feature/team-hardening
# unzip this folder over the repo (keep .git), then:
git add -A && git commit -m "fix(team): invitation security, organization context, DB constraints, dependency updates"
git push -u origin feature/team-hardening                    # GitHub runs the full pipeline on the branch
```
When both CI jobs are green, tell me "Hardening passed" and merge it.

## The seven review items

| # | Item | Outcome |
|---|------|---------|
| 1 | Invitation accepted at registration without email verification (critical) | **Fixed, and the fix is stronger than suggested.** Registration no longer accepts anything. An invitation now needs (a) a signed-in account whose email is VERIFIED and equals the invited address, and (b) the one-time token that is emailed only to that address. Verification alone would still allow this attack: register with the victim's address and your own password; the verify email goes to the real owner, who may click it. Without the token that account still gets nothing (tested). Verification itself was incomplete: registration never sent the email, and the verify step was not atomic. Both fixed; tokens are stored hashed. |
| 2 | Operations default to the caller's own organization | **Fixed.** Routes are `/api/team/organizations/:orgId/...`. Middleware `requireOrganizationRole` checks membership and role for that organization (404 for non-members and unknown ids alike, 403 for too low a role). An admin invited into another organization now manages it. |
| 3 | No complete invitation lifecycle | **Fixed.** INVITED -> accept (ACTIVE) / decline (DECLINED) / revoke (REMOVED) / expire (7 days) / renew (new invite replaces the old link). Single-use token, conditional update (cannot be claimed twice or by two people). New email template, all values HTML-escaped. |
| 4 | Duplicate organizations under concurrency | **Fixed in the database.** `organizations.personal_owner_id` is UNIQUE, `memberships(organization_id,user_id)` is UNIQUE, an ACTIVE membership must have a user (CHECK). The code reads the winner after losing a race. Migration `20250221000000_team_hardening` also cleans up duplicates already in existing data (tested on such data). |
| 5 | Organization-level isolation for CRM, documents, ... | **Foundation done, rollout pending (see Unresolved).** `requireOrganizationRole` + the permission rules are reusable. CRM/Documents are not integrated yet, so there is nothing to scope today. |
| 6 | 18 vulnerabilities (5 critical, 10 high, 3 moderate) | **Analysed and reduced.** See below. |
| 7 | Missing regression coverage | **Added.** 80 API checks (13 auth + 67 team), 25 frontend tests, 2 contract tests against the live API. |

## Roles (enforced on the server, mirrored in the UI)
- OWNER: everything; the owner's own membership cannot be changed or removed.
- ADMIN: invite MEMBERS, remove MEMBERS, see pending invitations. Cannot invite admins, change roles, or touch admins/owner.
- MEMBER: read-only; does not see pending invitations (they contain other people's emails).

## Dependency audit (item 6)
All 18 findings were inherited from the original dependency list; the one package Team added (`date-fns`) has none.
| | Before | After |
|---|---|---|
| API, production scope | 11 (1 critical) | **0** with `npm audit --omit=dev --omit=optional --omit=peer` |
| Frontend, production scope | 3 | **0** |
| API, everything incl. dev tools | 18 (1 critical, 14 high, 3 moderate) | 11 (0 critical, 10 high, 1 moderate) |
| Frontend, everything incl. dev tools | 18 (5 critical) | 15 (5 critical, all in Vite/Vitest dev tooling) |

Upgraded: bcrypt 5 -> 6 (removes `tar` and `node-pre-gyp`, the critical finding), nodemailer 6 -> 11 (unintended-domain delivery bug), zod 3 -> 4 on both apps (memory exhaustion on oversized input; `error.errors` became `error.issues`, 11 places), react-router-dom 6 -> 7 (open redirect in `<Link>`/`useNavigate`), google-auth-library -> 11, `@hookform/resolvers`, `@types/nodemailer`. CI now fails on any new high/critical production finding.

## Other bugs found while doing this
- The email log never saved (`status` was a lowercase string for an uppercase enum, hidden by `as any`), and it would have stored the raw one-time links in the database and the application log. Fixed: correct enum values; links and tokens are redacted from stored and logged email data. (There is a test.)
- Email verification and invitation tokens are stored as SHA-256 hashes.
- The team page lost the server's error reason (fixed in Team-2) and was missing its dark `Layout` wrapper (fixed).

## API changes (nothing outside this repo used the old paths)
Removed: `GET /api/team`, `POST /api/team/invite`, `PATCH|DELETE /api/team/members/:id...`.
Added: `GET /api/team/organizations`, `GET /api/team/organizations/:orgId`, `POST .../invitations`, `PATCH .../members/:id/role`, `DELETE .../members/:id`,
`GET /api/team/invitations`, `GET /api/team/invitations/lookup?token=`, `POST /api/team/invitations/accept`, `POST /api/team/invitations/:id/decline`.
Frontend: workspace switcher, role-aware controls, invitations panel, `/invitations/accept?token=` page, invitation link shown after inviting.

## Unresolved (documented, not ignored)
1. **Item 5 rollout.** When CRM, Leads, Documents etc. are recovered, each table gets `organization_id`, every query filters by it, and routes mount behind `requireOrganizationRole`. This is an acceptance criterion for each of those features, with a cross-organization test.
2. **Dev-tooling vulnerabilities.** Vite 5/Vitest 1/jsdom 23/typescript-eslint 6 (frontend) and the Prisma CLI (`prisma` 6, via `effect`, `deepmerge-ts`; API). None ships to users. The Vite one affects developers running the dev server (do not expose it to a network). Upgrading to Vite 8 / Vitest 5 hit an npm peer-dependency conflict and Prisma 7 is a migration of its own (new config file); both deserve a separate change.
3. **Invitation email depends on SMTP.** No mail server is configured in CI, so delivery is not tested; the invitation link is also shown to the inviter to share by hand.
4. **Account squatting.** Someone can still register an address they do not own and block the real owner from registering it. This change makes such an account powerless for invitations; a "claim this address" flow is a separate item.
5. Password-reset tokens are still stored in plain text (verification and invitation tokens are hashed now).
6. The Prisma client logs one `error` line when it loses a deliberate concurrent-creation race; it is handled and harmless.
7. I could not view the Team pages in a real browser here (no browser available); the layout fix is covered by tests only. Please look at /team once.
