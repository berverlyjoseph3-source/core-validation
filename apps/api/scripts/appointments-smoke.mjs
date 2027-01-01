// Tests Appointments: the normal flow, validation, and that one organization can never reach another's data.
//   BASE_URL=http://localhost:3000 REDIS_URL=redis://localhost:6379 node scripts/appointments-smoke.mjs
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

async function registerVerified(label, email = `apt-${label}-${stamp}@example.com`) {
  await resetRateLimits();
  const r = await call('POST', '/api/auth/register', { body: { email, name: `Apt ${label}`, password, confirmPassword: password, acceptTerms: true } });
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

const diary = (orgId, rest = '') => `/api/organizations/${orgId}/appointments${rest}`;
const at = (hours) => new Date(Date.UTC(2030, 0, 1, hours)).toISOString();

try {
  const alice = await registerVerified('alice');
  const bob = await registerVerified('bob');
  const carol = await registerVerified('carol');
  const a = (await personalOrg(alice)).id;
  const b = (await personalOrg(bob)).id;
  const as = (user) => ({ token: user.token });
  const valid = { title: 'Call', startTime: at(9), endTime: at(10) };

  let r = await call('GET', diary(a), as(alice));
  check('a new workspace has no appointments (no demo data)', r.status === 200 && r.json.data.length === 0, short(r.json));
  r = await call('GET', diary(a));
  check('needs a sign-in', r.status === 401, `${r.status}`);

  r = await call('POST', diary(a), { ...as(alice), body: { ...valid, title: '  Call  ', contactEmail: '', location: '   ', organizationId: b, userId: bob.id, status: 'COMPLETED' } });
  const appt = r.json?.data;
  check('creates, trimming and dropping blank fields', r.status === 201 && appt.title === 'Call' && appt.contactEmail === null && appt.location === null, short(r.json));
  check('ignores organization, creator and status sent in the body', appt?.organizationId === a && appt.userId === alice.id && appt.status === 'SCHEDULED', short(appt));
  r = await call('POST', diary(a), { ...as(alice), body: { ...valid, startTime: '2030-01-01T10:00:00+03:00', endTime: '2030-01-01T11:00:00+03:00' } });
  check('accepts a time with an offset and stores the same instant', r.status === 201 && r.json.data.startTime === at(7), short(r.json));

  for (const [name, patch] of [['blank title', { title: '  ' }], ['end before start', { endTime: at(8) }], ['end equal to start', { endTime: at(9) }], ['bad time', { startTime: 'tomorrow' }], ['bad email', { contactEmail: 'nope' }]]) {
    r = await call('POST', diary(a), { ...as(alice), body: { ...valid, ...patch } });
    check(`rejects ${name}`, r.status === 400, `${r.status}`);
  }
  r = await call('PATCH', diary(a, `/${appt.id}`), { ...as(alice), body: { endTime: at(8) } });
  check('rejects moving only the end before the start', r.status === 409, `${r.status}`);
  r = await call('PATCH', diary(a, `/${appt.id}`), { ...as(alice), body: {} });
  check('rejects an empty update', r.status === 400, `${r.status}`);
  r = await call('PATCH', diary(a, '/not-a-uuid'), { ...as(alice), body: { status: 'CONFIRMED' } });
  check('a malformed id is a 400', r.status === 400, `${r.status}`);
  r = await call('GET', diary(a, '?from=nonsense'), as(alice));
  check('a bad date range is a 400', r.status === 400, `${r.status}`);

  r = await call('GET', diary(a, `?from=${at(10)}&to=${at(9)}`), as(alice));
  check('"from" after "to" is a 400', r.status === 400, `${r.status}`);

  const own = await prisma.crmContact.create({ data: { organizationId: a, userId: alice.id, name: 'Linked', email: 'l@example.com' } });
  await call('POST', diary(a), { ...as(alice), body: { ...valid, title: 'linked', contactId: own.id } });
  let moved = true;
  try { await prisma.crmContact.update({ where: { id: own.id }, data: { organizationId: b } }); } catch { moved = false; }
  check('a contact with appointments cannot be moved to another organization', !moved);
  await prisma.appointment.deleteMany({ where: { contactId: own.id } });

  for (const orgId of [a, b]) {
    const via = orgId === a ? "Alice's organization" : 'his own organization';
    r = await call('PATCH', diary(orgId, `/${appt.id}`), { ...as(bob), body: { status: 'CANCELLED' } });
    check(`Bob via ${via}: update is 404`, r.status === 404, `${r.status}`);
    r = await call('DELETE', diary(orgId, `/${appt.id}`), as(bob));
    check(`Bob via ${via}: delete is 404`, r.status === 404, `${r.status}`);
  }
  r = await call('GET', diary(b), as(bob));
  check("Bob's list does not include Alice's appointments", r.json.data.length === 0, short(r.json));

  const contact = await prisma.crmContact.create({ data: { organizationId: b, userId: bob.id, name: 'Bob contact', email: 'c@example.com' } });
  r = await call('POST', diary(a), { ...as(alice), body: { ...valid, contactId: contact.id } });
  check("cannot attach another organization's CRM contact", r.status === 404, `${r.status} ${short(r.json)}`);
  let blocked = false;
  try { await prisma.appointment.update({ where: { id: appt.id }, data: { contactId: contact.id } }); } catch { blocked = true; }
  check('the database itself rejects that link', blocked);
  r = await call('POST', diary(b), { ...as(bob), body: { ...valid, contactId: contact.id } });
  await prisma.crmContact.delete({ where: { id: contact.id } });
  const unlinked = await prisma.appointment.findUnique({ where: { id: r.json.data.id } });
  check('deleting a contact keeps the appointment and clears the link', unlinked && unlinked.contactId === null);

  await addToOrganization(alice, a, carol, 'MEMBER');
  r = await call('PATCH', diary(a, `/${appt.id}`), { ...as(carol), body: { status: 'CANCELLED' } });
  check('a member can cancel, and the record is kept', r.status === 200 && r.json.data.status === 'CANCELLED', short(r.json));
  r = await call('GET', diary(a), as(alice));
  check('the cancelled appointment is still listed, earliest first', r.json.data.length === 2 && r.json.data[0].startTime === at(7), short(r.json));
  r = await call('DELETE', diary(a, `/${appt.id}`), as(carol));
  check('a member can delete', r.status === 200, `${r.status}`);
} catch (error) {
  check('the test run completed', false, error.stack || String(error));
} finally {
  await prisma.$disconnect();
}

console.log(`\n${failures ? `${failures} check(s) failed` : 'All Appointments checks passed'}`);
process.exit(failures ? 1 : 0);
