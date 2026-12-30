// Tests email verification and "resend verification": valid, expired, reused, invalid and
// mismatched tokens, concurrent use, rollback, and what happens when sending fails.
// Run after the API is built and started, from apps/api:
//   BASE_URL=http://localhost:3000 REDIS_URL=redis://localhost:6379 node scripts/verification-smoke.mjs
import { createHash } from 'crypto';
import { createRequire } from 'module';
import Redis from 'ioredis';

const require = createRequire(import.meta.url);
const { PasswordResetService, GENERIC_RESEND_MESSAGE } = require('../dist/auth/services/password-reset.service.js');
const { EmailService } = require('../dist/services/email.service.js');
const { prisma } = require('../dist/db/client.js');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const stamp = Date.now();
const password = 'Str0ng!Passw0rd';
let failures = 0;
let counter = 0;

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
  try { json = await res.json(); } catch { /* redirects have no body */ }
  return { status: res.status, json, location: res.headers.get('location') || '' };
}

async function resetRateLimits() {
  if (!process.env.REDIS_URL) return;
  const redis = new Redis(process.env.REDIS_URL);
  await redis.flushall();
  await redis.quit();
}

async function newUser(label) {
  await resetRateLimits();
  const email = `verify-${label}-${stamp}-${++counter}@example.com`;
  const r = await call('POST', '/api/auth/register', {
    body: { email, name: `Verify ${label}`, password, confirmPassword: password, acceptTerms: true },
  });
  if (r.status !== 201) throw new Error(`could not register ${label}: ${r.status} ${short(r.json)}`);
  const token = r.json.data.accessToken;
  const me = await call('GET', '/api/auth/me', { token });
  return { email, token, id: me.json.data.user.id };
}

// What the person does on the confirmation page: press the button, which POSTs the token.
const click = (rawToken) => call('POST', '/api/auth/verify-email', { body: { token: rawToken } });
const succeeded = (r) => r.status === 200 && r.json?.success === true;
const rejected = (r) => r.status === 400 && r.json?.success === false;
// What a mail scanner does: open the emailed link with a plain GET, without following the redirect.
const scan = (rawToken) => call('GET', `/api/auth/verify-email?token=${encodeURIComponent(rawToken)}`);
const isVerified = async (id) => (await prisma.user.findUnique({ where: { id } })).isEmailVerified;
const rowFor = (raw) => prisma.emailVerificationToken.findFirst({ where: { token: createHash('sha256').update(raw).digest('hex') } });

try {
  console.log('\n# Registration starts verification');
  const first = await newUser('first');
  const sentOnRegister = await prisma.emailQueue.findMany({ where: { to: first.email, template: 'email_verification' } });
  check('registering records a verification email for the new account', sentOnRegister.length === 1, `${sentOnRegister.length} rows`);
  check('the email log does not keep the one-time link', !JSON.stringify(sentOnRegister).includes('token='), 'link found in email_queue');
  check('a new account starts unverified', (await isVerified(first.id)) === false);

  console.log('\n# Verifying with a token');
  let raw = await PasswordResetService.createEmailVerificationToken(first.id, first.email);
  const stored = await rowFor(raw);
  check('only a hash of the token is stored', !!stored && stored.token !== raw && stored.token === createHash('sha256').update(raw).digest('hex'), short(stored?.token));
  let r = await click(raw);
  check('a valid token verifies the account when the confirmation button is pressed', succeeded(r), `${r.status} ${short(r.json)}`);
  check('the account is now verified and the token is marked used', (await isVerified(first.id)) === true && !!(await rowFor(raw)).usedAt);
  r = await click(raw);
  check('the same token cannot be used twice', rejected(r), `${r.status} ${r.location}`);
  check('a rejected reuse leaves the account verified', (await isVerified(first.id)) === true);

  console.log('\n# Invalid, expired and mismatched tokens');
  const invalidResponses = [];
  r = await click('x'.repeat(64));
  invalidResponses.push(short(r.json));
  check('an unknown token is rejected', rejected(r), `${r.status} ${r.location}`);
  r = await call('POST', '/api/auth/verify-email', { body: {} });
  invalidResponses.push(short(r.json));
  check('a request with no token is rejected without a server error', rejected(r), `${r.status} ${short(r.json)}`);
  r = await call('POST', '/api/auth/verify-email', { body: { token: 'short' } });
  check('a token of the wrong length is rejected', rejected(r), `${r.status} ${short(r.json)}`);
  r = await call('POST', '/api/auth/verify-email', { body: { token: ['a', 'b'] } });
  check('a token sent as a list is rejected without a server error', rejected(r), `${r.status} ${short(r.json)}`);

  const expiredUser = await newUser('expired');
  raw = await PasswordResetService.createEmailVerificationToken(expiredUser.id, expiredUser.email);
  await prisma.emailVerificationToken.update({ where: { id: (await rowFor(raw)).id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  r = await click(raw);
  invalidResponses.push(short(r.json));
  check('an expired token is rejected', rejected(r), `${r.status} ${r.location}`);
  check('an expired token does not verify the account or get consumed', (await isVerified(expiredUser.id)) === false && !(await rowFor(raw)).usedAt);

  const movedUser = await newUser('moved');
  raw = await PasswordResetService.createEmailVerificationToken(movedUser.id, movedUser.email);
  await prisma.user.update({ where: { id: movedUser.id }, data: { email: `moved-${stamp}@example.com` } });
  r = await click(raw);
  invalidResponses.push(short(r.json));
  check("a token issued for a different email address than the account's current one is rejected", rejected(r), `${r.status} ${r.location}`);
  check('a mismatched token neither verifies the account nor is consumed (rolled back)', (await isVerified(movedUser.id)) === false && !(await rowFor(raw)).usedAt);
  check('every kind of failure gets the identical response (no hint which part was wrong)', new Set(invalidResponses).size === 1, short(invalidResponses));

  console.log('\n# Mail scanners open links automatically');
  const scanned = await newUser('scanned');
  raw = await PasswordResetService.createEmailVerificationToken(scanned.id, scanned.email);
  r = await scan(raw);
  check('opening the emailed link forwards to the website confirmation page, carrying the token', r.status === 302 && r.location.includes('/verify-email?token=') && r.location.includes(encodeURIComponent(raw)), `${r.status} ${r.location}`);
  for (let i = 0; i < 4; i++) await scan(raw);
  await fetch(`${BASE}/api/auth/verify-email?token=${encodeURIComponent(raw)}`, { method: 'HEAD', redirect: 'manual' });
  check('five scans and a HEAD request do not verify the account', (await isVerified(scanned.id)) === false);
  check('and do not use the token up', !(await rowFor(raw)).usedAt);
  r = await scan('x'.repeat(64));
  check('a scan of an unknown token never reveals that it is unknown (same forward)', r.status === 302 && r.location.includes('/verify-email?token='), `${r.status} ${r.location}`);
  r = await call('GET', '/api/auth/verify-email');
  check('a link without a token goes to the login page with an error flag', r.status === 302 && r.location.includes('error=email_verification_failed'), `${r.status} ${r.location}`);
  check('the person can still confirm after all the scans', succeeded(await click(raw)) && (await isVerified(scanned.id)) === true);

  console.log('\n# Races: the claim re-checks everything inside its transaction');
  const raceUser = await newUser('race-expiry');
  raw = await PasswordResetService.createEmailVerificationToken(raceUser.id, raceUser.email);
  let record = await rowFor(raw); // the lookup sees a valid token ...
  await prisma.emailVerificationToken.update({ where: { id: record.id }, data: { expiresAt: new Date(Date.now() - 1000) } }); // ... which then expires
  check('a token that expires between lookup and claim is refused', (await PasswordResetService.claimVerificationToken(record.id, raceUser.id, raceUser.email)) === false);
  check('and nothing was changed', (await isVerified(raceUser.id)) === false && !(await rowFor(raw)).usedAt);

  const raceEmail = await newUser('race-email');
  raw = await PasswordResetService.createEmailVerificationToken(raceEmail.id, raceEmail.email);
  record = await rowFor(raw);
  await prisma.user.update({ where: { id: raceEmail.id }, data: { email: `race-moved-${stamp}@example.com` } }); // address changes after lookup
  check('an address change between lookup and claim is refused', (await PasswordResetService.claimVerificationToken(record.id, raceEmail.id, raceEmail.email)) === false);
  check('the failed user update rolled back the token claim', (await isVerified(raceEmail.id)) === false && !(await rowFor(raw)).usedAt);

  const crowd = await newUser('crowd');
  raw = await PasswordResetService.createEmailVerificationToken(crowd.id, crowd.email);
  record = await rowFor(raw);
  const claims = await Promise.all(Array.from({ length: 12 }, () => PasswordResetService.claimVerificationToken(record.id, crowd.id, crowd.email)));
  check('12 simultaneous claims of one token: exactly one wins', claims.filter(Boolean).length === 1, short(claims));

  const crowd2 = await newUser('crowd-http');
  raw = await PasswordResetService.createEmailVerificationToken(crowd2.id, crowd2.email);
  const clicks = await Promise.all(Array.from({ length: 20 }, () => click(raw)));
  check('20 simultaneous clicks on one emailed link: exactly one succeeds, the rest are rejected', clicks.filter(succeeded).length === 1 && clicks.filter(rejected).length === 19, clicks.map((c) => c.location.split('?')[1]).join(' | ').slice(0, 300));
  check('and the account ends up verified', (await isVerified(crowd2.id)) === true);

  console.log('\n# Resend: over HTTP');
  const resender = await newUser('resend');
  r = await call('POST', '/api/auth/resend-verification');
  check('resending without signing in returns 401', r.status === 401, `${r.status}`);
  const oldRaw = await PasswordResetService.createEmailVerificationToken(resender.id, resender.email);
  r = await call('POST', '/api/auth/resend-verification', { token: resender.token });
  check('resending returns 200 and says a link was sent', r.status === 200 && r.json?.success === true && /sent/i.test(r.json?.message), `${r.status} ${short(r.json)}`);
  const valid = await prisma.emailVerificationToken.count({ where: { userId: resender.id, usedAt: null, expiresAt: { gt: new Date() } } });
  check('after a resend exactly one link is valid', valid === 1, `${valid}`);
  r = await click(oldRaw);
  check('the previous link stops working after a resend', rejected(r), `${r.status} ${r.location}`);
  const resendLog = await prisma.emailQueue.findMany({ where: { to: resender.email, template: 'email_verification' } });
  check('each resend is recorded in the email log without its link', resendLog.length >= 2 && !JSON.stringify(resendLog).includes('token='), `${resendLog.length} rows`);
  r = await call('POST', '/api/auth/resend-verification', { token: first.token });
  check('resending for an already verified account says so, and sends nothing', r.status === 200 && /already verified/i.test(r.json?.message ?? ''), `${r.status} ${short(r.json)}`);

  await resetRateLimits();
  const limited = await newUser('limited');
  const statuses = [];
  for (let i = 0; i < 7; i++) statuses.push((await call('POST', '/api/auth/resend-verification', { token: limited.token })).status);
  check('resending is rate limited (5 per hour, then 429)', statuses.slice(0, 5).every((s) => s === 200) && statuses[5] === 429, statuses.join(','));

  console.log('\n# Resend: when sending fails');
  const real = { sendEmail: EmailService.sendEmail };
  const retry = await newUser('retry');
  const original = await PasswordResetService.createEmailVerificationToken(retry.id, retry.email);

  EmailService.sendEmail = async () => ({ success: false, error: 'smtp down' });
  let outcome = await PasswordResetService.resendVerification(retry.email);
  check('a delivery that reports failure is NOT reported as sent', outcome.outcome === 'failed' && outcome.reason === 'delivery_failed', short(outcome));
  let shown = PasswordResetService.describeResendOutcome(outcome, 'own_account');
  check('the signed-in user is told to try again (503 VERIFICATION_EMAIL_FAILED), not that it was sent', shown.status === 503 && shown.body.code === 'VERIFICATION_EMAIL_FAILED' && shown.body.success === false, short(shown));

  EmailService.sendEmail = async () => { throw new Error('connection reset'); };
  outcome = await PasswordResetService.resendVerification(retry.email);
  check('a delivery that throws is also reported as failed', outcome.outcome === 'failed' && outcome.reason === 'delivery_failed', short(outcome));

  EmailService.sendEmail = real.sendEmail;
  outcome = await PasswordResetService.resendVerification(retry.email);
  check('retrying after the outage succeeds', outcome.outcome === 'sent', short(outcome));
  const validAfterRetry = await prisma.emailVerificationToken.count({ where: { userId: retry.id, usedAt: null, expiresAt: { gt: new Date() } } });
  check('and leaves exactly one valid link (the ones from failed attempts are replaced)', validAfterRetry === 1, `${validAfterRetry}`);
  check('the link from before the outage was replaced', rejected(await click(original)));

  const keepsOld = await newUser('keeps-old');
  const alreadyDelivered = await PasswordResetService.createEmailVerificationToken(keepsOld.id, keepsOld.email);
  EmailService.sendEmail = async () => ({ success: false, error: 'smtp down' });
  outcome = await PasswordResetService.resendVerification(keepsOld.email);
  EmailService.sendEmail = real.sendEmail;
  check('a resend whose email fails reports the failure', outcome.outcome === 'failed', short(outcome));
  const stillValid = await prisma.emailVerificationToken.count({ where: { userId: keepsOld.id, usedAt: null, expiresAt: { gt: new Date() } } });
  check('the failed attempt leaves no valid link behind that nobody received', stillValid === 1, `${stillValid} valid links`);
  check('and the link the person already received still works', succeeded(await click(alreadyDelivered)), 'the delivered link was killed by a failed resend');

  const twice = await newUser('twice');
  const firstLink = await PasswordResetService.createEmailVerificationToken(twice.id, twice.email);
  const [one, two] = await Promise.all([PasswordResetService.issueEmailVerification(twice.id, twice.email), PasswordResetService.issueEmailVerification(twice.id, twice.email)]);
  check('two resends at the same moment both succeed', one.delivered && two.delivered, short([one.reason, two.reason]));
  const validNow = await prisma.emailVerificationToken.findMany({ where: { userId: twice.id, usedAt: null, expiresAt: { gt: new Date() } } });
  check('exactly one link is valid afterwards (they cannot cancel each other out, or both stay valid)', validNow.length === 1, `${validNow.length} valid links`);
  const survivors = [one.token, two.token].filter((t) => validNow.some((v) => v.token === createHash('sha256').update(t).digest('hex')));
  check('and it is one of the two just sent, not the original', survivors.length === 1 && rejected(await click(firstLink)), `${survivors.length}`);
  check('the surviving link verifies the account', succeeded(await click(survivors[0])), 'the surviving link did not work');

  const inactive = await newUser('inactive');
  const sendPromise = (async () => {
    // While an email is still being sent, its link must not work yet.
    const real2 = EmailService.sendEmail;
    let tokenWhileSending = null;
    EmailService.sendEmail = async (opts) => {
      tokenWhileSending = new URL(opts.data.verificationLink).searchParams.get('token');
      const during = await click(tokenWhileSending);
      EmailService.sendEmail = real2;
      return { success: true, _during: during };
    };
    await PasswordResetService.issueEmailVerification(inactive.id, inactive.email);
    return tokenWhileSending;
  })();
  const duringToken = await sendPromise;
  check('a link does not work until the email carrying it has been sent', duringToken !== null && (await isVerified(inactive.id)) === false, short(duringToken));

  const atomic = await newUser('atomic');
  const keep = await PasswordResetService.createEmailVerificationToken(atomic.id, atomic.email);
  const tooLong = `${'a'.repeat(300)}@example.com`; // the database refuses this value, after the old links were touched
  const failedIssue = await PasswordResetService.issueEmailVerification(atomic.id, tooLong);
  check('when the new link cannot be saved, the failure is reported', failedIssue.tokenCreated === false && failedIssue.reason === 'token_creation_failed', short(failedIssue));
  check('the existing link is NOT invalidated by that failed attempt (atomic replacement)', succeeded(await click(keep)), 'the old link was lost');

  console.log('\n# Account-enumeration protection');
  const outcomes = [
    { outcome: 'sent' },
    { outcome: 'already_verified' },
    { outcome: 'no_account' },
    { outcome: 'failed', reason: 'delivery_failed' },
    { outcome: 'failed', reason: 'token_creation_failed' },
  ];
  const anonymous = outcomes.map((o) => JSON.stringify(PasswordResetService.describeResendOutcome(o, 'anonymous')));
  check('for anything reachable without signing in, every outcome produces the identical response', new Set(anonymous).size === 1, anonymous.join(' | '));
  check('that response is a generic success', JSON.parse(anonymous[0]).status === 200 && JSON.parse(anonymous[0]).body.message === GENERIC_RESEND_MESSAGE);
  outcome = await PasswordResetService.resendVerification(`nobody-${stamp}@example.com`);
  check('asking about an unknown address sends nothing and creates nothing', outcome.outcome === 'no_account' && (await prisma.emailQueue.count({ where: { to: `nobody-${stamp}@example.com` } })) === 0, short(outcome));
} catch (error) {
  console.log(`FAIL  the test run stopped early: ${error.stack || error.message}`);
  failures += 1;
}

console.log(failures === 0 ? '\nAll verification checks passed.' : `\n${failures} check(s) failed.`);
await prisma.$disconnect();
process.exit(failures === 0 ? 0 : 1);
