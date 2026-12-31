# Feature 5: Appointments

Applies on top of `main` (tag v0.4.0-core-stable).

```bash
git switch main && git pull && git switch -c feature/appointments
# unzip over the repo root
git add -A && git commit -m "feat(appointments): organization-scoped appointments" && git push -u origin feature/appointments
```
Production: back up, then `npx prisma migrate deploy` (migration `20250227000000`). It moves appointments into each
creator's personal workspace, detaches links to other organizations' contacts and gives rows that end before they
start a one-hour length. Originals of changed rows are kept in `crm_migration_quarantine`.

## Fixed from the original
- Appointments belonged to one user; any CRM contact id was accepted, including another account's.
- Fake sample appointments; failed create, update and delete looked successful.
- The suggested start time was UTC shown as local time.
- The "Cancel" button permanently deleted. Cancel and Delete are now separate, and Delete asks first.
- No server check that the end is after the start. Past items were listed as upcoming.

## Not included
- No emails, reminders or calendar sync (the Calendar agent is not part of this feature).
- Double bookings are not blocked. No editing or rescheduling screen (the API supports it). No contact picker.
- The list shows the latest 500. A save whose reply is lost can be duplicated if submitted again.
