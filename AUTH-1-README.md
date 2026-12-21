# UPCATERS Core + Auth (feature 1)

This is Core 0 with the Authentication feature merged in. Replace your repo contents with this folder (keep your `.git`), commit to a branch such as `recovery/auth`, and push.

## What Auth contains
- Email + password: register, login, refresh (with rotation and reuse detection), logout, logout-all, /me, sessions, forgot/reset password, email verification, API keys.
- Frontend: /login, /register, /forgot-password, /reset-password, /auth/callback, and a temporary /dashboard page that shows who is signed in (the real dashboard replaces it later).
- Google / LinkedIn / Facebook / Twitter sign-in code is included but NOT tested (needs real credentials).

## Test it: just push to GitHub
The workflow (.github/workflows/ci.yml) now starts Postgres (with pgvector) and Redis, then checks:
1. API: install, prisma generate, tsc, apply all 9 migrations, build, boot, /health, /health/ready, 404
2. API: raw SQL check (every raw query is planned against the migrated schema), then 13 auth checks (register, duplicate, weak password, /me, wrong password, login, refresh, token reuse rejected, sessions, logout, refresh after logout, access token rejected after logout)
3. Frontend login code run against the live API
4. Frontend: tsc, 7 tests, production build
Two green jobs = Auth passed. If red, open the failed step and paste its error.

## Try it by hand (needs Postgres with pgvector + Redis)
```bash
# apps/api
cp .env.example .env     # set DATABASE_URL and REDIS_URL, JWT_SECRET and JWT_REFRESH_SECRET (32+ characters), ENCRYPTION_KEY (64 hex characters)
npm install && npx prisma generate && npx prisma migrate deploy && npm run dev
BASE_URL=http://localhost:3000 node scripts/auth-smoke.mjs     # expect: All auth checks passed.
# apps/frontend
cp .env.example .env && npm install && npm run dev            # open /register, create an account, you land on /dashboard
```

## Repairs made to the original code (all verified against a real database)
Security:
- login() did not check the password at all (any password worked). Fixed.
- register() hashed the password but never saved it. Fixed.
- Refresh tokens: the family id in the token, the stored hash and the cache disagreed, so refresh always failed. Fixed.
- Rate limiter counted every request twice, and was never connected to Redis (it silently used memory). Fixed.
Other:
- /me returned only the token contents; now returns the full profile, and the frontend reads it correctly.
- refreshAccessToken looked up the user with an empty string; removed.
- Google callback passed its arguments in the wrong order; verification email called with wrong arguments.
- Database: first migration had two primary keys on usage_logs; 11 enum types and a few columns/one table the schema expects were never created. New migration 20250117000001_align_enums fixes this, plus @map names in schema.prisma.
- Logger now prints Error details instead of {}.
- 39+ generated path-banner comments removed.

## Fixed after the first GitHub run
- CI failed because Prisma's native engine sends raw-SQL parameters as text, and Postgres rejects text for uuid columns (`column "user_id" is of type uuid but expression is of type text`). My earlier local runs used a more forgiving driver and missed it. 21 raw queries now cast their uuid/jsonb parameters, and `scripts/check-raw-sql.py` (a CI step) plans every raw query against the real schema so this cannot return unnoticed.
- Five tables the Auth code uses (token_blacklist, login_attempts, trusted_devices, session_activity, session_alerts) and two api_keys columns existed in no migration; the code swallowed the errors. New migration 20250117000002_auth_support_tables adds them.
- Logout never invalidated the access token (the blacklist code was never called). Logout and logout-all now blacklist the access token, and the JWT check rejects blacklisted tokens.
- jwt-auth.guard.ts imported the logger through a path that only works outside the compiled build (`../../../src/utils/logger`), so `node dist/index.js` crashed on start.

## Known limits
- OAuth providers untested. Google's PKCE verifier is kept in server memory, so it breaks with more than one API instance.
- Email sending is not tested (no SMTP in CI); with no SMTP configured, verification and reset emails will not arrive.
- Billing hook removed from Redis init (restored with billing).
- logout-all revokes the refresh tokens and the current access token; other access tokens already issued stay valid until they expire (15 minutes).
- Endpoints beyond the smoke test (forgot/reset password, API keys, trusted devices) have their SQL checked against the schema but no behaviour tests yet.
- Needs Redis: without it the API starts but login and refresh fail.
- Migrations: 20250117000001 sorts between existing ones. A database that already ran migrations 1-3 will simply apply it; use `migrate deploy`, not `migrate dev`.
