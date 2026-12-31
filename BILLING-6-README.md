# Feature 6: Billing

Apply after Appointments (Feature 5) is merged into `main`.

```bash
git switch main && git pull && git switch -c feature/billing
# unzip over the repo root
git add -A && git commit -m "feat(billing): Flutterwave and optional Stripe payments" && git push -u origin feature/billing
```
CI uses test-only values and a stand-in provider; no real keys belong in GitHub for the tests.

## Going live
1. Back up, then `npx prisma migrate deploy` (migration `20250228000000`, new tables only).
2. Set `APP_URL` to the address of the web app (people return there after paying).
3. Flutterwave: set `FLUTTERWAVE_SECRET_KEY` (a v3 secret key) and `FLUTTERWAVE_WEBHOOK_HASH` (a long random value,
   also entered under Settings > Webhooks with URL `https://<api host>/api/webhooks/flutterwave`; turn retries on).
4. Optional `BILLING_UGX_PER_USD` offers shilling prices (for UGX mobile money). You keep this rate up to date.
5. Stripe only with a company registered in a Stripe-supported country: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
   webhook `/api/webhooks/stripe` for `checkout.session.completed` and `checkout.session.async_payment_succeeded`.
6. **Before real customers:** make one full payment with test keys for each provider and method you offer.

## Protections
Server-side prices; unknown request fields rejected; hosted checkout (no card data here); signed callbacks only, then
re-checked with the provider; reference, amount and currency must match; one transaction pays once; concurrent and
repeated callbacks apply once; owner/admin only to pay; workspace isolation; checkout rate limited.

## Not included
- Automatic renewal, invoices/receipts, coupons, saved cards, usage overage charges.
- Refunds and chargebacks do not remove a plan; handle them by hand.
- Plan limits are not enforced on any feature yet, so nothing is locked.
