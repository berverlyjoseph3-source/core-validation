# Feature 9: Reports and Analytics

Applies on top of the current `main`. No database migration, no new dependency, no new settings.

```bash
git switch main && git pull && git switch -c feature/reports
# unzip over the repo root
git add -A && git commit -m "feat(reports): workspace reports and analytics" && git push -u origin feature/reports
```
- `/dashboards` (Reports): current pipeline, leads, appointments, team, CSV download.
- `/analytics`: 7, 30 or 90 days compared with the period before, daily activity, lead sources, channels.
- Only counts and sums are returned, per workspace. Currencies are never added together.
- "Converted" and "Deals won" are dated by the record's last change, so editing an old one moves it.
- Also fixes Messages scrolling the whole page when a conversation opens.

Not included: AI usage and cost analytics (agents are not recovered yet), forecasts, scheduled reports.
