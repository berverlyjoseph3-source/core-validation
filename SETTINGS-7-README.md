# Feature 7: Settings and account security

Applies on top of the current `main` (Billing merged).

```bash
git switch main && git pull && git switch -c feature/settings
# unzip over the repo root
git add -A && git commit -m "feat(settings): account settings; fix password change and reset" && git push -u origin feature/settings
```
Production: back up, then `npx prisma migrate deploy` (migration `20250301000000`).

## Urgent defects fixed (present on main until this is merged)
Change password, forgot password and reset password all reported success and did nothing.
Anyone who "changed" a password before this is still on the old one: tell them to change it again.

## Also
- Reset tokens are stored as hashes and work once.
- A password change or reset refuses all earlier access and refresh tokens at once; the device that changes stays in.
- New page `/settings`: name, password, sign out other devices.

## Check in production
Reset emails need working email (SMTP) settings. Send yourself one after deploying.

## Not included
Changing email address, two-factor sign-in, a list of devices, notification preferences, API keys, account deletion.
