// Tests Billing: the normal flow, validation, and that one organization can never reach another's data.
//   BASE_URL=http://localhost:3000 REDIS_URL=redis://localhost:6379 node scripts/billing-smoke.mjs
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

async function registerVerified(label, email = `bil-${label}-${stamp}@example.com`) {
  await resetRateLimits();
  const r = await call('POST', '/api/auth/register', { body: { email, name: `Bil ${label}`, password, confirmPassword: password, acceptTerms: true } });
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

// Stands in for Flutterwave and Stripe. The API must have been started pointing at it (see ci.yml).
const http = await import('node:http');
const crypto = await import('node:crypto');
const flw = new Map(); // reference -> what "Flutterwave" reports
const sessions = new Map(); // id -> Stripe checkout session
const requests = [];
let down = false;
const fake = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const url = new URL(req.url, 'http://fake');
  const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
  if (down) return send(500, {});
  requests.push({ path: url.pathname, auth: req.headers.authorization, body });
  if (url.pathname === '/flw/payments') return send(200, { status: 'success', data: { link: 'https://checkout.example/flw' } });
  if (url.pathname === '/flw/transactions/verify_by_reference') {
    const data = flw.get(url.searchParams.get('tx_ref'));
    return data ? send(200, { status: 'success', data }) : send(400, { status: 'error' });
  }
  if (url.pathname === '/stripe/checkout/sessions') {
    const form = new URLSearchParams(body);
    const id = `cs_${Date.now()}_${sessions.size + 1}`;
    sessions.set(id, { id, url: 'https://checkout.example/stripe', client_reference_id: form.get('client_reference_id'), amount_total: Number(form.get('line_items[0][price_data][unit_amount]')), currency: form.get('line_items[0][price_data][currency]'), payment_status: 'unpaid' });
    return send(200, sessions.get(id));
  }
  const id = url.pathname.split('/').pop();
  return sessions.has(id) ? send(200, sessions.get(id)) : send(404, {});
});
await new Promise((resolve) => fake.listen(4010, resolve));

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const bill = (orgId, rest = '') => `/api/organizations/${orgId}/billing${rest}`;
const hook = async (name, headers, body) => (await fetch(`${BASE_URL}/api/webhooks/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body })).status;
const flwHook = (reference, hash = 'ci-webhook-hash') => hook('flutterwave', { 'verif-hash': hash }, JSON.stringify({ event: 'charge.completed', data: { tx_ref: reference, status: 'successful', amount: 999999 } }));
let txn = Date.now();
const paid = (reference, amount, currency = 'USD') => flw.set(reference, { id: ++txn, tx_ref: reference, status: 'successful', amount, currency });
const days = (date) => (new Date(date).getTime() - Date.now()) / 86_400_000;

try {
  const alice = await registerVerified('alice');
  const bob = await registerVerified('bob');
  const carol = await registerVerified('carol');
  const a = (await personalOrg(alice)).id;
  const b = (await personalOrg(bob)).id;
  const as = (user) => ({ token: user.token });
  const view = async () => (await call('GET', bill(a), as(alice))).json.data;
  const buy = async (body, user = alice, org = a) => call('POST', bill(org, '/checkout'), { ...as(user), body: { provider: 'FLUTTERWAVE', plan: 'STARTER', interval: 'MONTH', currency: 'USD', ...body } });

  let data = await view();
  check('a new workspace is on the free plan with no payments', data.plan === 'FREE' && data.payments.length === 0, short(data));
  let r = await call('GET', bill(a));
  check('needs a sign-in', r.status === 401, `${r.status}`);
  for (const [name, body] of [['an amount', { amount: 1 }], ['an unknown plan', { plan: 'GOLD' }], ['an unknown provider', { provider: 'PAYPAL' }], ['another redirect address', { returnUrl: 'https://evil.example' }]]) {
    r = await buy(body);
    check(`checkout refuses ${name} in the request`, r.status === 400, `${r.status}`);
  }

  r = await buy({});
  const first = r.json?.data?.reference;
  const sent = JSON.parse(requests.at(-1).body);
  check('checkout asks the provider for the server-side price', r.status === 201 && sent.amount === 39 && sent.currency === 'USD', short(sent));
  check('the secret key goes to the provider only', requests.at(-1).auth === 'Bearer ci-flw-secret' && !JSON.stringify(r.json).includes('ci-flw-secret'));
  check('the return address comes from the server', sent.redirect_url.startsWith(`${process.env.APP_URL}/billing?reference=`), sent.redirect_url);

  r = await call('POST', bill(a, `/payments/${first}/confirm`), as(alice));
  check('returning without paying activates nothing', r.status === 200 && r.json.data.status === 'PENDING' && (await view()).plan === 'FREE', short(r.json));
  check('a callback with no signature is refused', (await hook('flutterwave', {}, '{}')) === 401);
  check('a callback with the wrong signature is refused', (await flwHook(first, 'guess')) === 401);
  check('a genuine-looking callback is not believed without the provider', (await flwHook(first)) === 200 && (await view()).plan === 'FREE');
  flw.set(first, { id: ++txn, tx_ref: first, status: 'failed', amount: 39, currency: 'USD' });
  await flwHook(first);
  check('a failed attempt activates nothing', (await view()).plan === 'FREE');

  down = true;
  check('when the provider is down a callback is asked to retry', (await flwHook(first)) === 503);
  r = await buy({});
  check('and checkout says so without details', r.status === 502, `${r.status} ${short(r.json)}`);
  down = false;

  paid(first, 39);
  const statuses = await Promise.all(Array.from({ length: 6 }, () => flwHook(first)));
  data = await view();
  check('six callbacks at once add exactly one month', statuses.every((s) => s === 200) && data.plan === 'STARTER' && days(data.periodEnd) > 27 && days(data.periodEnd) < 32, `${days(data.periodEnd)}`);
  const end = data.periodEnd;
  await flwHook(first);
  await call('POST', bill(a, `/payments/${first}/confirm`), as(alice));
  check('a replay adds nothing', (await view()).periodEnd === end);

  for (const [name, amount, currency] of [['too little', 1, 'USD'], ['the wrong currency', 39, 'NGN']]) {
    const ref = (await buy({})).json.data.reference;
    paid(ref, amount, currency);
    await flwHook(ref);
    data = await view();
    check(`paying ${name} is held for review and gives nothing`, data.payments.find((p) => p.reference === ref).status === 'REVIEW' && data.periodEnd === end);
  }
  const reused = (await buy({})).json.data.reference;
  flw.set(reused, { ...flw.get(first), tx_ref: reused });
  await flwHook(reused);
  check('one provider transaction cannot pay twice', (await view()).periodEnd === end);
  const swapped = (await buy({})).json.data.reference;
  flw.set(swapped, { ...flw.get(first) });
  await flwHook(swapped);
  check('an answer about a different reference is ignored', (await view()).periodEnd === end);

  let limited = false;
  for (let i = 0; i < 12 && !limited; i++) limited = (await buy({})).status === 429;
  check('repeated checkout attempts are rate limited', limited);
  const Redis = createRequire(import.meta.url)('ioredis');
  const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
  await redis.flushall();
  await redis.quit();
  const renew = (await buy({})).json.data.reference;
  paid(renew, 39);
  await flwHook(renew);
  data = await view();
  check('renewing the same plan extends from the old end', days(data.periodEnd) > 56, `${days(data.periodEnd)}`);
  const up = (await buy({ plan: 'PROFESSIONAL' })).json.data.reference;
  paid(up, 129);
  await flwHook(up);
  data = await view();
  check('upgrading applies now and keeps the unused value as extra days', data.plan === 'PROFESSIONAL' && days(data.periodEnd) > 44 && days(data.periodEnd) < 56, `${days(data.periodEnd)}`);

  const ugx = await buy({ currency: 'UGX' });
  check('shillings are charged at the configured rate', ugx.status === 201 && JSON.parse(requests.at(-1).body).amount === 39 * 3700, requests.at(-1).body);

  const over = (await buy({})).json.data.reference;
  const untouched = (await view()).periodEnd;
  paid(over, 40);
  await flwHook(over);
  data = await view();
  check('paying too much is held for review and gives nothing', data.payments.find((p) => p.reference === over).status === 'REVIEW' && data.periodEnd === untouched);

  down = true;
  await buy({});
  down = false;
  data = await view();
  check('a checkout the provider never accepted is marked failed', data.payments[0].status === 'FAILED', short(data.payments[0]));

  const { nextTerm, PLANS } = require('../dist/billing/plans.js');
  const now = new Date('2027-01-01T00:00:00Z');
  const value = (t) => ((t.periodEnd - now) / 86_400_000) * t.dailyValue;
  for (const [x, y] of [['MONTH', 'YEAR'], ['YEAR', 'MONTH']]) {
    const mixed = nextTerm(nextTerm(null, 'STARTER', x, now), 'STARTER', y, now);
    const upgraded = nextTerm(mixed, 'PROFESSIONAL', 'MONTH', now);
    const total = PLANS.STARTER[x] + PLANS.STARTER[y] + PLANS.PROFESSIONAL.MONTH;
    check(`${x} then ${y} then an upgrade keeps exactly what was paid`, Math.abs(value(upgraded) - total) < 0.01, `${value(upgraded)} vs ${total}`);
  }

  // Team seats, with limits off (as the API runs) and then on, in this process.
  const { TeamService } = require('../dist/services/team.service.js');
  const dave = await registerVerified('dave');
  const free = (await personalOrg(dave)).id;
  const invite = (org, user) => TeamService.invite({ organizationId: org, userId: user.id, role: 'OWNER' }, `seat-${Math.random()}@example.com`, 'MEMBER');
  await invite(free, dave);
  check('with limits off a free workspace can still invite', true);
  process.env.BILLING_ENFORCE_LIMITS = 'true';
  const refused = async (work) => work.then(() => false, (e) => /team seat/.test(e.message));
  check('with limits on a free workspace cannot add a second seat', await refused(invite(free, dave)));
  await prisma.organizationSubscription.create({ data: { organizationId: free, plan: 'STARTER', billingInterval: 'MONTH', dailyValue: 128, periodEnd: new Date(Date.now() + 86_400_000) } });
  await invite(free, dave);
  check('a Starter workspace can have three seats and no more', await refused(invite(free, dave)));
  check("another workspace's subscription does not count", await refused(invite(b, bob)));
  await prisma.organizationSubscription.update({ where: { organizationId: free }, data: { periodEnd: new Date(Date.now() - 1000) } });
  check('an expired subscription gives no extra seats', await refused(invite(free, dave)));
  delete process.env.BILLING_ENFORCE_LIMITS;

  // Payment history outlives the workspace.
  const gone = (await buy({}, dave, free)).json.data.reference;
  await prisma.organization.delete({ where: { id: free } });
  const kept = await prisma.billingPaymentArchive.findMany({ where: { organizationId: free } });
  check('deleting a workspace keeps its payment records', kept.some((k) => k.record.reference === gone), short(kept));

  // Bob cannot see or confirm Alice's payments, through either organization.
  r = await call('GET', bill(a), as(bob));
  check("another account cannot read the workspace's billing", r.status === 404, `${r.status}`);
  r = await call('POST', bill(b, `/payments/${first}/confirm`), as(bob));
  check("another account cannot confirm the workspace's payment", r.status === 404, `${r.status}`);
  await addToOrganization(alice, a, carol, 'MEMBER');
  r = await call('GET', bill(a), as(carol));
  check('a member sees the plan but cannot pay', r.json.data.canPay === false && (await buy({}, carol)).status === 403);

  // Stripe
  r = await buy({ provider: 'STRIPE', plan: 'PROFESSIONAL' });
  const sref = r.json?.data?.reference;
  check('Stripe checkout is created for the server-side price', r.status === 201 && [...sessions.values()].at(-1).amount_total === 12900, short(r.json));
  check('Stripe in shillings is refused', (await buy({ provider: 'STRIPE', currency: 'UGX' })).status === 409);
  const event = JSON.stringify({ type: 'checkout.session.completed', data: { object: { client_reference_id: sref } } });
  const sign = (secret, t = Math.floor(Date.now() / 1000)) => ({ 'stripe-signature': `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${event}`).digest('hex')}` });
  check('a forged Stripe signature is refused', (await hook('stripe', sign('wrong'), event)) === 401);
  check('an old Stripe signature is refused', (await hook('stripe', sign('ci-stripe-hook', 1000), event)) === 401);
  [...sessions.values()].at(-1).payment_status = 'paid';
  const before = (await view()).periodEnd;
  check('a genuine Stripe callback is accepted', (await hook('stripe', sign('ci-stripe-hook'), event)) === 200);
  data = await view();
  check('and extends the plan', new Date(data.periodEnd) > new Date(before));
} catch (error) {
  check('the test run completed', false, error.stack || String(error));
} finally {
  fake.close();
  await prisma.$disconnect();
}

console.log(`\n${failures ? `${failures} check(s) failed` : 'All Billing checks passed'}`);
process.exit(failures ? 1 : 0);
