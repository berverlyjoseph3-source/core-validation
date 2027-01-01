# Settings + review hardening (apply on current `main`)

Includes Feature 7 (see SETTINGS-7-README.md), fixes from the review of Features 5 and 6, and the landing page crash fix.

```bash
git switch main && git pull && git switch -c feature/settings-hardening
# unzip over the repo root
git add -A && git commit -m "feat: settings, account security and billing hardening" && git push -u origin feature/settings-hardening
```
Production: back up, then `npx prisma migrate deploy` (migrations `20250301000000`, `20250302000000`).

## Review findings addressed
- A contact with linked appointments cannot move to another organization; `from` after `to` is rejected.
- Header and account page show the active workspace's subscription; account-wide features use what the person's
  own workspaces paid for, never less than before.
- Provider amount must match exactly; otherwise the payment is held for review.
- Mixing monthly and yearly purchases keeps exactly the value paid.
- A checkout that never reached the provider is marked failed (a later confirmed payment can still settle it).
- Deleted payments are copied to `billing_payment_archive` (deleting a workspace still works).
- Team seat limits: built, OFF by default (`BILLING_ENFORCE_LIMITS=true` to enable). Free 1, Starter 3,
  Professional 10, Enterprise 100. Nobody is ever removed. No other feature is limited.

## Before enabling seat limits
Free workspaces with more than one person keep them but cannot invite more. Tell those customers first.

## Still open
Real Flutterwave/Stripe test payments; refunds and chargebacks; automatic renewal; double-booking prevention,
reminders and calendar sync; the landing page's layout and claims.
