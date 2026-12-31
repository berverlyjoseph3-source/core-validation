// Tests Messages: the normal flow, validation, and that one organization can never reach another's data.
//   BASE_URL=http://localhost:3000 REDIS_URL=redis://localhost:6379 node scripts/messages-smoke.mjs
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

async function registerVerified(label, email = `msg-${label}-${stamp}@example.com`) {
  await resetRateLimits();
  const r = await call('POST', '/api/auth/register', { body: { email, name: `Msg ${label}`, password, confirmPassword: password, acceptTerms: true } });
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

const inbox = (orgId, rest = '') => `/api/organizations/${orgId}/messages/conversations${rest}`;

try {
  const alice = await registerVerified('alice');
  const bob = await registerVerified('bob');
  const carol = await registerVerified('carol');
  const a = (await personalOrg(alice)).id;
  const b = (await personalOrg(bob)).id;
  const as = (user) => ({ token: user.token });

  let r = await call('GET', inbox(a), as(alice));
  check('a new workspace has an empty inbox (no demo data)', r.status === 200 && r.json.data.length === 0, short(r.json));

  r = await call('POST', inbox(a), { ...as(alice), body: { contactName: '  Sam  ', contactEmail: 'SAM@Example.com', channel: 'EMAIL', organizationId: b, userId: bob.id, unreadCount: 9 } });
  const conv = r.json?.data;
  check('creates a conversation with normalised fields', r.status === 201 && conv.contactName === 'Sam' && conv.contactEmail === 'sam@example.com', short(r.json));
  check('ignores organization, creator and unread count sent in the body', conv?.organizationId === a && conv.userId === alice.id && conv.unreadCount === 0, short(conv));

  for (const [name, body] of [
    ['blank name', { contactName: '   ', channel: 'EMAIL' }],
    ['unknown channel', { contactName: 'x', channel: 'SMS' }],
    ['bad email', { contactName: 'x', channel: 'CHAT', contactEmail: 'nope' }],
    ['bad colour', { contactName: 'x', channel: 'CHAT', avatarColor: 'url(x)' }],
  ]) {
    r = await call('POST', inbox(a), { ...as(alice), body });
    check(`rejects a conversation with a ${name}`, r.status === 400, `${r.status}`);
  }

  r = await call('POST', inbox(a, `/${conv.id}/messages`), { ...as(alice), body: { content: ' first ', sender: 'CONTACT' } });
  check('saves a message as USER, trimmed', r.status === 201 && r.json.data.content === 'first' && r.json.data.sender === 'USER', short(r.json));
  await call('POST', inbox(a, `/${conv.id}/messages`), { ...as(alice), body: { content: 'second' } });
  r = await call('GET', inbox(a, `/${conv.id}/messages`), as(alice));
  check('lists messages oldest first', r.json.data.map((m) => m.content).join() === 'first,second', short(r.json));
  for (const content of ['   ', 'x'.repeat(5001)]) {
    r = await call('POST', inbox(a, `/${conv.id}/messages`), { ...as(alice), body: { content } });
    check(`rejects a message of ${content.length} characters that is blank or too long`, r.status === 400, `${r.status}`);
  }
  r = await call('GET', inbox(a, '/not-a-uuid/messages'), as(alice));
  check('a malformed id is a 400, not a 500', r.status === 400, `${r.status}`);

  r = await call('GET', inbox(a));
  check('needs a sign-in', r.status === 401, `${r.status}`);

  // Bob: through Alice's organization, and through his own with Alice's conversation id.
  for (const orgId of [a, b]) {
    const via = orgId === a ? "Alice's organization" : 'his own organization';
    for (const [method, rest, body] of [['GET', `/${conv.id}/messages`], ['POST', `/${conv.id}/messages`, { content: 'intruder' }], ['PATCH', `/${conv.id}/read`]]) {
      r = await call(method, inbox(orgId, rest), { ...as(bob), body });
      check(`Bob via ${via}: ${method} ${rest.split('/').pop()} is 404`, r.status === 404, `${r.status}`);
    }
  }
  r = await call('GET', inbox(b), as(bob));
  check("Bob's inbox does not list Alice's conversation", r.json.data.length === 0, short(r.json));
  r = await call('GET', inbox(a, `/${conv.id}/messages`), as(alice));
  check("Alice's thread is untouched", r.json.data.length === 2, short(r.json));

  let blocked = false;
  try {
    await prisma.conversationMessage.create({ data: { organizationId: b, userId: bob.id, conversationId: conv.id, content: 'bypass' } });
  } catch { blocked = true; }
  check('the database itself rejects a message filed under another organization', blocked);

  await addToOrganization(alice, a, carol, 'MEMBER');
  r = await call('GET', inbox(a, `/${conv.id}/messages`), as(carol));
  check('a member of the workspace reads the shared thread', r.status === 200 && r.json.data.length === 2, `${r.status}`);
  await prisma.conversation.update({ where: { id: conv.id }, data: { unreadCount: 3 } });
  r = await call('PATCH', inbox(a, `/${conv.id}/read`), as(carol));
  const after = await prisma.conversation.findUnique({ where: { id: conv.id } });
  check('marking read clears the unread count', r.status === 200 && after.unreadCount === 0, `${r.status} ${after.unreadCount}`);
} catch (error) {
  check('the test run completed', false, error.stack || String(error));
} finally {
  await prisma.$disconnect();
}

console.log(`\n${failures ? `${failures} check(s) failed` : 'All Messages checks passed'}`);
process.exit(failures ? 1 : 0);
