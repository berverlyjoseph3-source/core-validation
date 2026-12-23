// Calls the running API like a real client and checks the Team / workspace behaviour.
// Usage: BASE_URL=http://localhost:3000 REDIS_URL=redis://localhost:6379 node scripts/team-smoke.mjs
import Redis from 'ioredis';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const stamp = Date.now();
const password = 'Str0ng!Passw0rd';
let failures = 0;

async function call(method, path, { body, token } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -> ${detail}`}`);
  if (!ok) failures += 1;
}

// Registration is limited to a few per hour per IP, so clear the counters first.
async function resetRateLimits() {
  if (!process.env.REDIS_URL) return;
  const redis = new Redis(process.env.REDIS_URL);
  await redis.flushall();
  await redis.quit();
}

async function register(label) {
  await resetRateLimits();
  const email = `team-${label}-${stamp}@example.com`;
  const r = await call('POST', '/api/auth/register', {
    body: { email, name: `Team ${label}`, password, confirmPassword: password, acceptTerms: true },
  });
  if (r.status !== 201) throw new Error(`could not register ${label}: ${r.status} ${JSON.stringify(r.json)}`);
  return { email, token: r.json.data.accessToken, id: r.json.data.user?.id };
}

const owner = await register('owner');
const outsider = await register('outsider');
const existing = await register('existing');

let r = await call('GET', '/api/team');
check('GET /team without a token returns 401', r.status === 401, `${r.status}`);

r = await call('GET', '/api/team', { token: owner.token });
const ownerRow = r.json?.data?.members?.[0];
check('the owner gets a workspace with themselves as OWNER', r.status === 200 && r.json?.data?.members?.length === 1 && ownerRow?.role === 'OWNER' && ownerRow?.status === 'ACTIVE', `${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`);

r = await call('POST', '/api/team/invite', { token: owner.token, body: { email: 'not-an-email' } });
check('an invalid email is rejected with 400', r.status === 400, `${r.status}`);

r = await call('POST', '/api/team/invite', { token: owner.token, body: { email: `x-${stamp}@example.com`, role: 'OWNER' } });
check('inviting someone as OWNER is rejected with 400', r.status === 400, `${r.status}`);

const newcomerEmail = `Team-Newcomer-${stamp}@Example.com`;
r = await call('POST', '/api/team/invite', { token: owner.token, body: { email: newcomerEmail, role: 'MEMBER' } });
check('inviting an unregistered email returns 201 with status INVITED', r.status === 201 && r.json?.data?.status === 'INVITED', `${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`);

r = await call('POST', '/api/team/invite', { token: owner.token, body: { email: newcomerEmail.toUpperCase().replace('@EXAMPLE.COM', '@example.com'), role: 'ADMIN' } });
r = await call('GET', '/api/team', { token: owner.token });
const invitedRows = r.json?.data?.members?.filter((m) => m.invitedEmail?.includes(`newcomer-${stamp}`)) ?? [];
check('inviting the same email in another letter case does not create a second row', invitedRows.length === 1 && invitedRows[0].role === 'ADMIN', `${invitedRows.length} rows ${JSON.stringify(invitedRows)?.slice(0, 200)}`);

// The invited person signs up later and must be linked to the workspace.
await resetRateLimits();
const signup = await call('POST', '/api/auth/register', {
  body: { email: newcomerEmail.toLowerCase(), name: 'Newcomer', password, confirmPassword: password, acceptTerms: true },
});
check('the invited person can register', signup.status === 201, `${signup.status} ${JSON.stringify(signup.json)?.slice(0, 160)}`);
r = await call('GET', '/api/team', { token: owner.token });
const newcomerRow = r.json?.data?.members?.find((m) => m.invitedEmail?.includes(`newcomer-${stamp}`));
check('after registering, the invited person is an ACTIVE member', newcomerRow?.status === 'ACTIVE' && !!newcomerRow?.userId, JSON.stringify(newcomerRow));

r = await call('POST', '/api/team/invite', { token: owner.token, body: { email: existing.email, role: 'MEMBER' } });
check('inviting an already registered user makes them ACTIVE straight away', r.status === 201 && r.json?.data?.status === 'ACTIVE', `${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`);
const existingMembershipId = r.json?.data?.id;

r = await call('POST', '/api/team/invite', { token: owner.token, body: { email: owner.email } });
check('inviting yourself is rejected with 409', r.status === 409, `${r.status}`);

r = await call('POST', '/api/team/invite', { token: owner.token, body: { email: existing.email } });
check('inviting someone who is already a member is rejected with 409', r.status === 409, `${r.status}`);

r = await call('PATCH', `/api/team/members/${existingMembershipId}/role`, { token: owner.token, body: { role: 'ADMIN' } });
check('changing a member role to ADMIN works', r.status === 200 && r.json?.data?.role === 'ADMIN', `${r.status} ${JSON.stringify(r.json)?.slice(0, 160)}`);

r = await call('PATCH', `/api/team/members/${existingMembershipId}/role`, { token: owner.token, body: { role: 'OWNER' } });
check('promoting someone to OWNER is rejected with 400', r.status === 400, `${r.status}`);

r = await call('PATCH', `/api/team/members/${ownerRow?.id}/role`, { token: owner.token, body: { role: 'MEMBER' } });
check("changing the owner's role is rejected with 409", r.status === 409, `${r.status}`);

r = await call('DELETE', `/api/team/members/${ownerRow?.id}`, { token: owner.token });
check('removing the owner is rejected with 409', r.status === 409, `${r.status}`);

r = await call('DELETE', '/api/team/members/00000000-0000-4000-8000-000000000000', { token: owner.token });
check('removing an unknown member returns 404', r.status === 404, `${r.status}`);

r = await call('DELETE', '/api/team/members/not-a-uuid', { token: owner.token });
check('a malformed member id returns 400, not a server error', r.status === 400, `${r.status}`);

r = await call('DELETE', `/api/team/members/${existingMembershipId}`, { token: owner.token });
check('removing a member works', r.status === 200, `${r.status}`);
r = await call('GET', '/api/team', { token: owner.token });
check('a removed member no longer appears in the list', !r.json?.data?.members?.some((m) => m.id === existingMembershipId), JSON.stringify(r.json?.data?.members?.map((m) => m.id)));

r = await call('POST', '/api/team/invite', { token: owner.token, body: { email: existing.email, role: 'MEMBER' } });
check('re-inviting a removed member brings them back as ACTIVE', r.status === 201 && r.json?.data?.status === 'ACTIVE', `${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`);

r = await call('GET', '/api/team', { token: outsider.token });
const leaked = r.json?.data?.members?.some((m) => m.userId === owner.id || m.invitedEmail?.includes(String(stamp)) && m.userId !== undefined && m.invitedEmail !== null);
check("another user's workspace shows only their own members", r.status === 200 && r.json?.data?.members?.length === 1 && !leaked, JSON.stringify(r.json?.data?.members));

console.log(failures === 0 ? '\nAll team checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
