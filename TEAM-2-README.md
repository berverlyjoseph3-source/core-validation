> **Superseded in part by TEAM-3-HARDENING-README.md** (organization-scoped routes, invitation acceptance flow).

# UPCATERS feature 2: Team and Organizations

Built on top of your `main` (Core 0 + Auth). Put it on its own branch first, let GitHub test it, then merge.

## What it adds
- Every user gets a workspace (organization) the first time they open Team; they are its OWNER.
- Owner/admin can invite people by email, change a member's role (ADMIN or MEMBER), and remove members.
- Frontend: /team page (members, pending invites, invite dialog), linked from /dashboard.
- API: GET /api/team, POST /api/team/invite, PATCH /api/team/members/:id/role, DELETE /api/team/members/:id (all need a login).

## Test it separately (the loop we agreed)
```bash
git switch -c feature/team
# unzip this folder over the repo (keep .git), then:
git add -A && git commit -m "feat(team): recover Team and Organizations" && git push -u origin feature/team
```
Open the Actions tab for the `feature/team` branch. Two green jobs = Team passed. The API job now runs, in order:
type check, migrations, raw-SQL check, boot + /health, 13 auth checks, 21 team checks, then the real login and Team
code of the frontend against the live API. Paste the failing step's output if anything is red.
When it is green tell me "Team passed" and merge:
```bash
git switch main && git merge feature/team && git push
```

## Repairs made to the original Team code
- Invited people who had no account yet were never activated. Registering now links any pending invitations for that email.
- Re-inviting a removed member did nothing (status stayed REMOVED). It now brings them back.
- You could invite yourself or an existing member, creating a second membership row with a different role. Now rejected with 409.
- Emails are compared case-insensitively (A@x.com and a@x.com were two invitations).
- A malformed member id caused a server error; it is now validated and returns 400.
- The team controller imported its request type from the billing middleware, which would have pulled the whole billing and
  usage-metering system (1,600+ lines, Stripe, BullMQ) into this feature. It now uses the auth guard's type, so Team is independent of billing.
- The frontend lost the server's reason for a rejected invite (the API client rejects with a plain object, not an Error). The dialog now shows e.g. "this person is already a member".
- Expected rejections (cannot remove the owner...) are logged as warnings once, not twice as errors.
- Added accessible labels to the role dropdown and remove button.

## Known limits (the original design, not regressions)
- The API only manages the workspace the requester OWNS. An ADMIN of someone else's workspace cannot manage it yet, so
  the ADMIN role does not grant extra power today, and being a member of a workspace does not give access to anything else yet.
  Making CRM, Leads and Documents organization-owned is a later step, as the schema comment itself says.
- No invitation email is sent and there is no accept/decline step; existing users become ACTIVE immediately.
- Plan limits for team size (billing) are not applied; they return with the Billing feature.
- date-fns was added to the frontend; commit the updated package-lock.json files that are included.
- `npm audit` reports vulnerable packages in both apps (inherited from the original dependency list). Not touched here; worth a separate pass.
