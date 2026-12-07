# UPCATERS Core + Auth (feature 1)

This is Core 0 with the Authentication feature merged in. Replace your repo contents with this folder (keep your `.git`), commit to a branch such as `recovery/auth`, and push.

## What Auth contains
- Email + password: register, login, refresh (with rotation and reuse detection), logout, logout-all, /me, sessions, forgot/reset password, email verification, API keys.
- Frontend: /login, /register, /forgot-password, /reset-password, /auth/callback, and a temporary /dashboard page that shows who is signed in (the real dashboard replaces it later).
- Google / LinkedIn / Facebook / Twitter sign-in code is included but NOT tested (needs real credentials).

## Test it: just push to GitHub
The workflow (.github/workflows/ci.yml) now starts Postgres (with pgvector) and Redis, then checks:
1. API: install, prisma generate, tsc, apply all 9 migrations, build, boot, /health, /health/ready, 404
2. API: 12 auth checks (register, duplicate, weak password, /me, wrong password, login, refresh, token reuse rejected, sessions, logout, refresh after logout)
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

## Known limits
- OAuth providers untested. Google's PKCE verifier is kept in server memory, so it breaks with more than one API instance.
- Email sending is not tested (no SMTP in CI); with no SMTP configured, verification and reset emails will not arrive.
- Billing hook removed from Redis init (restored with billing).
- Needs Redis: without it the API starts but login and refresh fail.
- Migrations: 20250117000001 sorts between existing ones. A database that already ran migrations 1-3 will simply apply it; use `migrate deploy`, not `migrate dev`.
