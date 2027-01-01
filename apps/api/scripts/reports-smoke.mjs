// Tests Reports: the normal flow, validation, and that one organization can never reach another's data.
//   BASE_URL=http://localhost:3000 REDIS_URL=redis://localhost:6379 node scripts/reports-smoke.mjs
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

async function registerVerified(label, email = `rep-${label}-${stamp}@example.com`) {
  await resetRateLimits();
  const r = await call('POST', '/api/auth/register', { body: { email, name: `Rep ${label}`, password, confirmPassword: password, acceptTerms: true } });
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

const report = (orgId, query = '') => `/api/organizations/${orgId}/reports${query}`;
try {
  const alice = await registerVerified('alice');
  const bob = await registerVerified('bob');
  const a = (await personalOrg(alice)).id;
  const b = (await personalOrg(bob)).id;
  const as = (user) => ({ token: user.token });

  let r = await call('GET', report(a), as(alice));
  check('a new workspace reports zeros, with one row per day', r.status === 200 && r.json.data.current.leads === 0 && r.json.data.daily.length === 30, short(r.json));

  const own = { organizationId: a, userId: alice.id };
  await prisma.lead.create({ data: { ...own, name: 'Secret Name', email: 'secret@example.com', source: 'REFERRAL' } });
  await prisma.lead.create({ data: { ...own, name: 'Old', email: 'old@example.com', createdAt: new Date(Date.now() - 10 * 86_400_000) } });
  await prisma.lead.create({ data: { organizationId: b, userId: bob.id, name: 'Bobs', email: 'b@example.com' } });
  const contact = await prisma.crmContact.create({ data: { ...own, name: 'C', email: 'c@example.com' } });
  for (const [currency, valueCents] of [['USD', 1000], ['USD', 500], ['UGX', 70000]]) {
    await prisma.crmDeal.create({ data: { ...own, contactId: contact.id, title: 't', stage: 'WON', currency, valueCents } });
  }
  const day = (n) => new Date(Date.now() + n * 86_400_000);
  await prisma.appointment.create({ data: { ...own, title: 'next', startTime: day(2), endTime: day(2.1) } });

  await resetRateLimits();
  r = await call('GET', report(a, '?days=7&timeZone=Africa/Kampala'), as(alice));
  const data = r.json.data;
  check('counts only this workspace and this period', data.current.leads === 1 && data.previous.leads === 1, short(data.current));
  check('groups leads by source', data.leadsBySource.find((s) => s.label === 'REFERRAL')?.count === 1, short(data.leadsBySource));
  const usd = data.pipeline.find((p) => p.currency === 'USD');
  check('adds money per currency only', usd.valueCents === 1500 && data.pipeline.find((p) => p.currency === 'UGX').valueCents === 70000, short(data.pipeline));
  check('counts upcoming appointments and members', data.snapshot.upcomingAppointments === 1 && data.snapshot.teamMembers === 1, short(data.snapshot));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(new Date());
  check("today's activity falls on the viewer's own date", data.daily.at(-1).date === today && data.daily.at(-1).leads === 1, short(data.daily.at(-1)));
  check('no names or addresses are returned', !JSON.stringify(data).includes('Secret') && !JSON.stringify(data).includes('@'));

  for (const query of ['?days=5000', '?timeZone=Mars/Base', "?timeZone=UTC'%3BDROP"]) {
    r = await call('GET', report(a, query), as(alice));
    check(`rejects ${query}`, r.status === 400, `${r.status}`);
  }
  check('needs a sign-in', (await call('GET', report(a))).status === 401);
  check("another account cannot read the workspace's report", (await call('GET', report(a), as(bob))).status === 404);
} catch (error) {
  check('the test run completed', false, error.stack || String(error));
} finally {
  await prisma.$disconnect();
}

console.log(`\n${failures ? `${failures} check(s) failed` : 'All Reports checks passed'}`);
process.exit(failures ? 1 : 0);
