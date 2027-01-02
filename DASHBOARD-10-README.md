# Feature 10: Dashboard

Applies on top of the current `main`. No database, API or dependency changes.

```bash
git switch main && git pull && git switch -c feature/dashboard
# unzip over the repo root
git rm apps/frontend/src/pages/account/Account.tsx   # replaced by the dashboard
git add -A && git commit -m "feat(dashboard): workspace dashboard" && git push -u origin feature/dashboard
```
Shows new leads (7 days), upcoming appointments, unread conversations, open deal value per currency,
the next five appointments and quick actions. Signing out is in the user menu.
