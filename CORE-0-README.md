# UPCATERS Core 0

The smallest runnable base: an Express API with a health check, and a React shell with the landing page and a /status page that talks to the API. Every recovered feature gets added on top of this.

## What is in it
- API: config, logger, Prisma client + the full 34-model schema and migrations, security headers, error handler, /health and /health/ready.
- Frontend: Vite + React + Tailwind shell, landing page, /status page, 3 tests.
- Not in it yet: auth, billing, agents, everything else. Those come one at a time.

## Test 1: API (from apps/api)
```bash
cp .env.example .env          # then set DATABASE_URL to your Postgres
npm install
npx prisma generate           # REQUIRED: creates the database client
npx tsc --noEmit              # expect: no output (no errors)
npx prisma migrate deploy     # creates the tables
npm run dev                   # expect: "API listening on port 3000"
```
In a second terminal:
```bash
curl -i localhost:3000/health          # expect HTTP 200, "status":"healthy", "database":"connected"
curl -i localhost:3000/health/ready    # expect HTTP 200, {"ready":true}
curl -i localhost:3000/nope            # expect HTTP 404, "code":"NOT_FOUND"
```
No database yet? /health still answers 200 with "status":"degraded" and /health/ready answers 503. That also proves the server runs.

## Test 2: Frontend (from apps/frontend)
```bash
cp .env.example .env          # VITE_API_URL=http://localhost:3000
npm install
npx tsc --noEmit              # expect: no output
npm test -- --run             # expect: 3 passed
npm run build                 # expect: "built in" with no errors
npm run dev                   # open http://localhost:5173
```
Open `/` and check the landing page looks right. Open `/status` while the API runs: it should show Status healthy and Database connected.

## Tell me
"Core passed", or paste the first error and the command that produced it.

## Known limits
- Verified here: frontend tsc, build, 3 tests; API boot and endpoints with a stubbed database.
- Not verified here: `prisma generate`, migrations, and a real Postgres connection (sandbox could not download Prisma binaries). You run those.
- A malformed JSON request body returns code INTERNAL_ERROR (status 400); the code label is misleading and will be fixed with the error-handler pass.
- PricingComparison.tsx puts a div inside a table row (React warning, page still renders).
- apps/frontend has no ESLint config, so `npm run lint` is not available yet.
- The old agents ErrorBoundary now lives in src/components/common; when agents are integrated, point their imports there.

## GitHub checks (no terminal needed)
Push this folder to a branch. The workflow in `.github/workflows/ci.yml` runs on every push and shows green or red under the repo's Actions tab (and in the GitHub app):
- api: install, `prisma generate`, `tsc`, `prisma migrate deploy` on a throwaway Postgres, boot the API, check /health, /health/ready and the 404.
- frontend: install, `tsc`, 3 tests, production build.
Both green = Core passed. If one is red, open the failed step and paste its error to me.

Note: the repo has 8 migrations; check they cover all 34 models. Core only needs the tables the migrations create; each later feature will add its own migration when it is recovered.

## Database needs pgvector
The migrations run `CREATE EXTENSION vector`. Any Postgres you use (local, Neon, Supabase, Docker) must have pgvector. Neon and Supabase support it; for Docker use the `pgvector/pgvector:pg16` image.
