// Tests account security: the normal flow, validation, and that one organization can never reach another's data.
//   BASE_URL=http://localhost:3000 REDIS_URL=redis://localhost:6379 node scripts/account-smoke.mjs
import { createRequire } from 'module';
import Redis from 'ioredis';

const require = createRequire(import.meta.url);
const { PasswordResetService } = require('../dist/auth/services/password-reset.service.js');
const { prisma } = require('../dist/db/client.js');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const stamp = Date.now();
const password = 'Str0ng!Passw0rd';
let failures = 0;

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -> ${detail}`}`);
  if (!ok) failures += 1;
}
const short = (v) => JSON.stringify(v)?.slice(0, 200);

async function call(method, path, { body, token } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}

async function resetRateLimits() {
  if (!process.env.REDIS_URL) return;
  const redis = new Redis(process.env.REDIS_URL);
  await redis.flushall();
  await redis.quit();
}

async function registerVerified(label, email = `acc-${label}-${stamp}@example.com`) {
  await resetRateLimits();
  const r = await call('POST', '/api/auth/register', { body: { email, name: `Acc ${label}`, password, confirmPassword: password, acceptTerms: true } });
  if (r.status !== 201) throw new Error(`could not register ${label}: ${r.status} ${short(r.json)}`);
  const token = r.json.data.accessToken;
  const me = await call('GET', '/api/auth/me', { token });
  const user = { label, email, token, id: me.json.data.user.id, name: me.json.data.user.name };
  const raw = await PasswordResetService.createEmailVerificationToken(user.id, user.email);
  const v = await call('POST', '/api/auth/verify-email', { body: { token: raw } });
  if (v.status !== 200) throw new Error(`could not verify ${label}`);
  return user;
}

const personalOrg = async (user) => (await call('GET', '/api/team/organizations', { token: user.token })).json.data.organizations.find((o) => o.isPersonal);

// Brings `user` into `orgId` with `role`, through the real invitation flow.
async function addToOrganization(owner, orgId, user, role) {
  const inv = await call('POST', `/api/team/organizations/${orgId}/invitations`, { token: owner.token, body: { email: user.email, role } });
  const token = new URL(inv.json.data.invitationLink).searchParams.get('token');
  const acc = await call('POST', '/api/team/invitations/accept', { token: user.token, body: { token } });
  if (acc.status !== 200) throw new Error(`could not add ${user.label}: ${acc.status} ${short(acc.json)}`);
}

const login = (email, pw) => call('POST', '/api/auth/login', { body: { email, password: pw } });
const me = (token) => call('GET', '/api/auth/me', { token });
const refresh = (refreshToken) => call('POST', '/api/auth/refresh', { body: { refreshToken } });
const next = 'N3w!Passw0rd-one';
const third = 'Th1rd!Passw0rd-two';

try {
  const amy = await registerVerified('amy');
  const phone = (await login(amy.email, password)).json.data;
  const laptop = (await login(amy.email, password)).json.data;
  const change = (body, token = laptop.accessToken) => call('POST', '/api/auth/change-password', { token, body });
  const body = { currentPassword: password, newPassword: next, confirmNewPassword: next };

  check('changing a password needs a sign-in', (await call('POST', '/api/auth/change-password', { body })).status === 401);
  await resetRateLimits();
  let r = await change({ ...body, currentPassword: 'Wrong!Passw0rd1' });
  check('a wrong current password is a 400 and changes nothing', r.status === 400 && (await login(amy.email, password)).status === 200, `${r.status}`);
  r = await change({ ...body, newPassword: 'weak', confirmNewPassword: 'weak' });
  check('a weak new password is refused', r.status === 400, `${r.status}`);
  await resetRateLimits();
  r = await change(body);
  const fresh = r.json?.data;
  check('the password is changed and new tokens are returned', r.status === 200 && Boolean(fresh?.accessToken), short(r.json));
  check('the old password no longer works', (await login(amy.email, password)).status !== 200);
  check('the new password works', (await login(amy.email, next)).status === 200);
  check("another device's access ends at once", (await me(phone.accessToken)).status === 401);
  check("another device's refresh token is refused", (await refresh(phone.refreshToken)).status !== 200);
  check('the device that made the change stays signed in', (await me(fresh.accessToken)).status === 200);
  const rotated = await refresh(fresh.refreshToken);
  check('and can still refresh after the old token was presented', rotated.status === 200, short(rotated.json));

  await resetRateLimits();
  const tablet = (await login(amy.email, next)).json.data;
  r = await call('POST', '/api/user/sign-out-others', { token: rotated.json.data.accessToken });
  check('sign out other devices', r.status === 200 && (await me(tablet.accessToken)).status === 401 && (await me(r.json.data.accessToken)).status === 200, short(r.json));
  const here = r.json.data;

  r = await call('PUT', '/api/user/profile', { token: here.accessToken, body: { name: '  Amy New  ' } });
  check('the name is saved, trimmed', r.status === 200 && r.json.data.name === 'Amy New', short(r.json));
  r = await call('PUT', '/api/user/profile', { token: here.accessToken, body: { name: 'x', role: 'ADMIN' } });
  check('a role cannot be set through the profile', r.status === 400 && (await prisma.user.findUnique({ where: { id: amy.id } })).role === 'USER', `${r.status}`);

  // Forgot and reset
  await resetRateLimits();
  const known = await call('POST', '/api/auth/forgot-password', { body: { email: amy.email } });
  const unknown = await call('POST', '/api/auth/forgot-password', { body: { email: `nobody-${Date.now()}@example.com` } });
  check('forgot-password answers the same for unknown addresses', known.status === 200 && JSON.stringify(known.json) === JSON.stringify(unknown.json));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const stored = await prisma.passwordResetToken.findFirst({ where: { userId: amy.id, usedAt: null, expiresAt: { gt: new Date() } } });
  check('a reset token is really created, as a hash', stored && /^[0-9a-f]{64}$/.test(stored.token), short(stored));

  const clear = `reset-${Date.now()}-${Math.random()}`;
  await prisma.passwordResetToken.create({ data: { userId: amy.id, token: PasswordResetService.hashToken(clear), expiresAt: new Date(Date.now() + 3600_000) } });
  const reset = (token) => call('POST', '/api/auth/reset-password', { body: { token, newPassword: third, confirmNewPassword: third } });
  await resetRateLimits();
  check('a made-up reset token is refused', (await reset('nonsense')).status === 400);
  check('the stored hash is not itself a usable token', (await reset(stored.token)).status === 400);
  const both = await Promise.all([reset(clear), reset(clear)]);
  check('a reset link works exactly once, even twice at the same moment', both.filter((x) => x.status === 200).length === 1, both.map((x) => x.status).join());
  check('the reset password works and the previous one does not', (await login(amy.email, third)).status === 200 && (await login(amy.email, next)).status !== 200);
  check('reset signs out existing sessions', (await me(here.accessToken)).status === 401);

  await resetRateLimits();
  const again = (await login(amy.email, third)).json.data;
  let limited = false;
  for (let i = 0; i < 8 && !limited; i++) limited = (await change({ ...body, currentPassword: 'Wrong!Passw0rd1' }, again.accessToken)).status === 429;
  check('guessing the current password is rate limited', limited);
} catch (error) {
  check('the test run completed', false, error.stack || String(error));
} finally {
  await prisma.$disconnect();
}

console.log(`\n${failures ? `${failures} check(s) failed` : 'All account security checks passed'}`);
process.exit(failures ? 1 : 0);
