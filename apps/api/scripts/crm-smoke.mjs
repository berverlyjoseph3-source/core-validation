// Tests CRM and Leads: the normal flows, the roles inside an organization, and above all that
// one organization can never see or change another organization's data.
// Run after the API is built and started, from apps/api:
//   BASE_URL=http://localhost:3000 REDIS_URL=redis://localhost:6379 node scripts/crm-smoke.mjs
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

async function registerVerified(label, email = `crm-${label}-${stamp}@example.com`) {
  await resetRateLimits();
  const r = await call('POST', '/api/auth/register', { body: { email, name: `Crm ${label}`, password, confirmPassword: password, acceptTerms: true } });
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

const crm = (orgId, rest = '') => `/api/organizations/${orgId}/crm${rest}`;
const leads = (orgId, rest = '') => `/api/organizations/${orgId}/leads${rest}`;

try {
  const alice = await registerVerified('alice'); // owns organization A
  const bob = await registerVerified('bob');     // owns organization B (a different company)
  const mia = await registerVerified('mia');     // member of A
  const adam = await registerVerified('adam');   // admin of A
  const orgA = await personalOrg(alice);
  const orgB = await personalOrg(bob);
  await addToOrganization(alice, orgA.id, mia, 'MEMBER');
  await addToOrganization(alice, orgA.id, adam, 'ADMIN');
  const A = orgA.id;
  const B = orgB.id;
  let r;

  console.log('\n# Access');
  r = await call('GET', crm(A, '/overview'));
  check('CRM without a token returns 401', r.status === 401, `${r.status}`);
  r = await call('GET', '/api/organizations/not-a-uuid/crm/overview', { token: alice.token });
  check('a malformed organization id returns 400', r.status === 400, `${r.status}`);
  r = await call('GET', '/api/crm/overview', { token: alice.token });
  check('the old unscoped path /api/crm no longer exists (404)', r.status === 404, `${r.status}`);

  console.log('\n# Companies and contacts');
  r = await call('POST', crm(A, '/companies'), { token: alice.token, body: { name: 'Acme Corp', industry: 'Manufacturing', size: 'MEDIUM' } });
  check('creating a company returns 201', r.status === 201 && r.json?.data?.name === 'Acme Corp', `${r.status} ${short(r.json)}`);
  const acme = r.json?.data;
  r = await call('POST', crm(A, '/contacts'), { token: alice.token, body: { name: 'Ann Alvarez', email: '  Ann@Acme.COM ', companyId: acme.id, tags: ['vip'] } });
  check('creating a contact returns 201 with a normalized email and the company', r.status === 201 && r.json?.data?.email === 'ann@acme.com' && r.json?.data?.companyId === acme.id, `${r.status} ${short(r.json)}`);
  const ann = r.json?.data;
  check('the contact records who created it', ann?.userId === alice.id, short(ann));
  r = await call('POST', crm(A, '/contacts'), { token: alice.token, body: { name: 'Bad', email: 'nope' } });
  check('an invalid email is rejected with 400', r.status === 400, `${r.status}`);
  r = await call('POST', crm(A, '/contacts'), { token: alice.token, body: { name: 'Bad', email: 'b@x.co', tags: Array.from({ length: 21 }, (_, i) => `t${i}`) } });
  check('more than 20 tags is rejected with 400', r.status === 400, `${r.status}`);
  r = await call('POST', crm(A, '/contacts'), { token: alice.token, body: { name: 'Ghost', email: 'g@x.co', companyId: '00000000-0000-4000-8000-000000000000' } });
  check('a contact pointing at a company that does not exist is rejected (404)', r.status === 404, `${r.status}`);
  r = await call('GET', crm(A, `/contacts/${ann.id}`), { token: alice.token });
  check('a contact can be read with its (empty) timeline', r.status === 200 && Array.isArray(r.json?.data?.activities) && r.json.data.activities.length === 0, `${r.status} ${short(r.json)}`);
  r = await call('PATCH', crm(A, `/contacts/${ann.id}`), { token: alice.token, body: { title: 'CTO', status: 'CUSTOMER' } });
  check('updating a contact works', r.status === 200 && r.json?.data?.title === 'CTO' && r.json?.data?.status === 'CUSTOMER', `${r.status} ${short(r.json)}`);
  r = await call('PATCH', crm(A, `/contacts/${ann.id}`), { token: alice.token, body: { companyId: null } });
  check('a contact can be detached from its company', r.status === 200 && r.json?.data?.companyId === null, `${r.status} ${short(r.json)}`);
  r = await call('PATCH', crm(A, `/contacts/${ann.id}`), { token: alice.token, body: { companyId: acme.id } });
  r = await call('PATCH', crm(A, '/contacts/00000000-0000-4000-8000-000000000000'), { token: alice.token, body: { title: 'x' } });
  check('updating an unknown contact returns 404', r.status === 404, `${r.status}`);
  r = await call('GET', crm(A, '/contacts/not-a-uuid'), { token: alice.token });
  check('a malformed contact id returns 400', r.status === 400, `${r.status}`);

  console.log('\n# Notes and deals');
  r = await call('POST', crm(A, `/contacts/${ann.id}/activities`), { token: alice.token, body: { content: 'Called, wants a quote' } });
  check('adding a note returns 201, signed with the author\'s name', r.status === 201 && r.json?.data?.authorName === alice.name, `${r.status} ${short(r.json)}`);
  r = await call('POST', crm(A, `/contacts/${ann.id}/activities`), { token: alice.token, body: { content: '' } });
  check('an empty note is rejected with 400', r.status === 400, `${r.status}`);
  r = await call('POST', crm(A, '/deals'), { token: alice.token, body: { contactId: ann.id, companyId: acme.id, title: 'Annual contract', valueCents: 5_000_000 } });
  check('creating a deal returns 201 starting at stage LEAD', r.status === 201 && r.json?.data?.stage === 'LEAD', `${r.status} ${short(r.json)}`);
  const deal = r.json?.data;
  r = await call('POST', crm(A, '/deals'), { token: alice.token, body: { contactId: ann.id, title: 'Too big', valueCents: 3_000_000_000 } });
  check('a deal value beyond the database limit is rejected with 400, not a server error', r.status === 400, `${r.status}`);
  r = await call('PATCH', crm(A, `/deals/${deal.id}/stage`), { token: alice.token, body: { stage: 'NOPE' } });
  check('an invalid stage is rejected with 400', r.status === 400, `${r.status}`);
  r = await call('PATCH', crm(A, `/deals/${deal.id}/stage`), { token: alice.token, body: { stage: 'QUALIFIED' } });
  check('moving a deal works', r.status === 200 && r.json?.data?.stage === 'QUALIFIED', `${r.status} ${short(r.json)}`);
  r = await call('PATCH', crm(A, `/deals/${deal.id}/stage`), { token: alice.token, body: { stage: 'QUALIFIED' } });
  check('moving a deal to the stage it is already in is harmless', r.status === 200, `${r.status}`);
  r = await call('GET', crm(A, `/contacts/${ann.id}`), { token: alice.token });
  const stageEvents = r.json?.data?.activities?.filter((a) => a.type === 'STAGE_CHANGE') ?? [];
  check('exactly one stage change was recorded on the timeline, with from and to', stageEvents.length === 1 && /from LEAD to QUALIFIED/.test(stageEvents[0].content), short(stageEvents));
  check('the timeline holds the note too, newest first', r.json?.data?.activities?.length === 2 && r.json.data.activities[0].type === 'STAGE_CHANGE', short(r.json?.data?.activities?.map((a) => a.type)));
  const moves = await Promise.all(['PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'].map((stage) => call('PATCH', crm(A, `/deals/${deal.id}/stage`), { token: alice.token, body: { stage } })));
  check('four people moving the same deal at once: no server errors, at least one succeeds, losers get 409', moves.every((m) => [200, 409].includes(m.status)) && moves.some((m) => m.status === 200), moves.map((m) => m.status).join(','));
  r = await call('GET', crm(A, '/overview'), { token: alice.token });
  check('the overview lists contacts, deals and companies', r.status === 200 && r.json?.data?.contacts?.length === 1 && r.json?.data?.deals?.length === 1 && r.json?.data?.companies?.length === 1, short(Object.keys(r.json?.data ?? {})));

  console.log('\n# Leads');
  r = await call('POST', leads(A), { token: alice.token, body: { name: 'Lee Lead', email: 'LEE@globex.io', company: 'Acme Corp', score: 80, source: 'REFERRAL' } });
  check('creating a lead returns 201 with a normalized email', r.status === 201 && r.json?.data?.email === 'lee@globex.io', `${r.status} ${short(r.json)}`);
  const lee = r.json?.data;
  r = await call('POST', leads(A), { token: alice.token, body: { name: 'X', email: 'x@y.co', status: 'CONVERTED' } });
  check('creating a lead that is already CONVERTED is rejected with 400', r.status === 400, `${r.status}`);
  r = await call('POST', leads(A), { token: alice.token, body: { name: 'Low', email: 'low@y.co', score: 10 } });
  const low = r.json?.data;
  r = await call('GET', leads(A), { token: alice.token });
  check('leads are listed highest score first', r.status === 200 && r.json?.data?.[0]?.id === lee.id && r.json.data.length === 2, short(r.json?.data?.map((l) => l.score)));
  r = await call('PATCH', leads(A, `/${lee.id}/status`), { token: alice.token, body: { status: 'CONVERTED' } });
  check('setting CONVERTED by hand is rejected with 400 (only the convert action may do that)', r.status === 400, `${r.status}`);
  r = await call('PATCH', leads(A, `/${lee.id}/status`), { token: alice.token, body: { status: 'QUALIFIED' } });
  check('updating a lead status works', r.status === 200 && r.json?.data?.status === 'QUALIFIED', `${r.status} ${short(r.json)}`);
  r = await call('PATCH', leads(A, '/bulk/status'), { token: alice.token, body: { ids: Array.from({ length: 201 }, () => '00000000-0000-4000-8000-000000000000'), status: 'CONTACTED' } });
  check('a bulk request with more than 200 ids is rejected with 400', r.status === 400, `${r.status}`);
  r = await call('PATCH', leads(A, '/bulk/status'), { token: alice.token, body: { ids: [low.id] } });
  check('a bulk status change without a status is rejected with 400', r.status === 400, `${r.status}`);
  r = await call('PATCH', leads(A, '/bulk/status'), { token: alice.token, body: { ids: [low.id], status: 'CONTACTED' } });
  check('a bulk status change works', r.status === 200 && r.json?.data?.updated === 1, `${r.status} ${short(r.json)}`);

  r = await call('POST', leads(A, `/${lee.id}/convert`), { token: alice.token });
  check('converting a lead returns 201 with a CUSTOMER contact', r.status === 201 && r.json?.data?.status === 'CUSTOMER' && r.json?.data?.email === 'lee@globex.io', `${r.status} ${short(r.json)}`);
  const converted = r.json?.data;
  check('the contact is linked to the existing company of the same name (no duplicate company)', converted?.companyId === acme.id, short(converted));
  r = await call('POST', leads(A, `/${lee.id}/convert`), { token: alice.token });
  check('converting the same lead again is rejected with 409 (no duplicate contact)', r.status === 409, `${r.status} ${short(r.json)}`);
  r = await call('PATCH', leads(A, `/${lee.id}/status`), { token: alice.token, body: { status: 'NEW' } });
  check('a converted lead cannot be edited (409)', r.status === 409, `${r.status}`);
  r = await call('PATCH', leads(A, '/bulk/status'), { token: alice.token, body: { ids: [lee.id], status: 'NEW' } });
  check('a bulk change skips converted leads', r.status === 200 && r.json?.data?.updated === 0, `${r.status} ${short(r.json)}`);

  r = await call('POST', leads(A), { token: alice.token, body: { name: 'Race Lead', email: 'race@newco.io', company: 'Brand New Co' } });
  const raceLead = r.json?.data;
  const converts = await Promise.all(Array.from({ length: 10 }, () => call('POST', leads(A, `/${raceLead.id}/convert`), { token: alice.token })));
  check('10 simultaneous conversions of one lead: exactly one succeeds, nine get 409', converts.filter((c) => c.status === 201).length === 1 && converts.filter((c) => c.status === 409).length === 9, converts.map((c) => c.status).join(','));
  const raceContacts = await prisma.crmContact.count({ where: { organizationId: A, email: 'race@newco.io' } });
  const raceCompanies = await prisma.crmCompany.count({ where: { organizationId: A, name: 'Brand New Co' } });
  check('which left exactly one contact and one new company', raceContacts === 1 && raceCompanies === 1, `${raceContacts} contacts, ${raceCompanies} companies`);

  console.log('\n# Another organization cannot see or touch this data');
  const bobCompany = (await call('POST', crm(B, '/companies'), { token: bob.token, body: { name: 'Bobco' } })).json.data;
  const bobContact = (await call('POST', crm(B, '/contacts'), { token: bob.token, body: { name: 'Bea B', email: 'bea@bobco.com' } })).json.data;
  await call('POST', leads(B), { token: bob.token, body: { name: 'Bob Lead', email: 'bl@bobco.com' } });
  r = await call('GET', crm(B, '/overview'), { token: bob.token });
  check("Bob's overview contains only Bob's own records", r.json?.data?.contacts?.length === 1 && r.json.data.contacts[0].id === bobContact.id && r.json.data.deals.length === 0 && r.json.data.companies.length === 1, short(r.json?.data?.contacts?.map((c) => c.name)));
  r = await call('GET', leads(B), { token: bob.token });
  check("Bob's leads contain only Bob's own", r.json?.data?.length === 1 && r.json.data[0].email === 'bl@bobco.com', short(r.json?.data?.map((l) => l.email)));

  for (const [label, method, path, body] of [
    ['reading the overview', 'GET', crm(A, '/overview'), undefined],
    ['listing contacts', 'GET', crm(A, '/contacts'), undefined],
    ['creating a contact', 'POST', crm(A, '/contacts'), { name: 'Intruder', email: 'i@x.co' }],
    ['listing leads', 'GET', leads(A), undefined],
    ['creating a lead', 'POST', leads(A), { name: 'Intruder', email: 'i@x.co' }],
  ]) {
    r = await call(method, path, { token: bob.token, body });
    check(`Bob cannot do "${label}" in Alice's organization (404)`, r.status === 404, `${r.status}`);
  }

  // Using Bob's OWN organization path, but Alice's record ids.
  const attempts = [
    ['reading her contact', 'GET', crm(B, `/contacts/${ann.id}`)],
    ['editing her contact', 'PATCH', crm(B, `/contacts/${ann.id}`), { title: 'pwned' }],
    ['deleting her contact', 'DELETE', crm(B, `/contacts/${ann.id}`)],
    ['writing a note on her contact', 'POST', crm(B, `/contacts/${ann.id}/activities`), { content: 'pwned' }],
    ['moving her deal', 'PATCH', crm(B, `/deals/${deal.id}/stage`), { stage: 'LOST' }],
    ['changing her lead', 'PATCH', leads(B, `/${low.id}/status`), { status: 'UNQUALIFIED' }],
    ['converting her lead', 'POST', leads(B, `/${low.id}/convert`)],
    ['deleting her lead', 'DELETE', leads(B, `/${low.id}`)],
  ];
  for (const [label, method, path, body] of attempts) {
    r = await call(method, path, { token: bob.token, body });
    check(`Bob cannot do "${label}" through his own organization (404)`, r.status === 404, `${r.status} ${short(r.json)}`);
  }
  r = await call('PATCH', leads(B, '/bulk/status'), { token: bob.token, body: { ids: [low.id], status: 'UNQUALIFIED' } });
  check("a bulk status change with Alice's lead ids changes nothing", r.status === 200 && r.json?.data?.updated === 0, `${r.status} ${short(r.json)}`);
  r = await call('POST', leads(B, '/bulk/delete'), { token: bob.token, body: { ids: [low.id] } });
  check("a bulk delete with Alice's lead ids deletes nothing", r.status === 200 && r.json?.data?.deleted === 0, `${r.status} ${short(r.json)}`);

  // References across organizations.
  r = await call('POST', crm(B, '/contacts'), { token: bob.token, body: { name: 'X', email: 'x@bobco.com', companyId: acme.id } });
  check("a contact cannot be attached to another organization's company (404)", r.status === 404, `${r.status}`);
  r = await call('POST', crm(B, '/deals'), { token: bob.token, body: { contactId: ann.id, title: 'Steal' } });
  check("a deal cannot be created for another organization's contact (404)", r.status === 404, `${r.status}`);
  r = await call('POST', crm(B, '/deals'), { token: bob.token, body: { contactId: bobContact.id, companyId: acme.id, title: 'Steal' } });
  check("a deal cannot reference another organization's company (404)", r.status === 404, `${r.status}`);
  r = await call('PATCH', crm(B, `/contacts/${bobContact.id}`), { token: bob.token, body: { companyId: acme.id } });
  check("a contact cannot be moved onto another organization's company (404)", r.status === 404, `${r.status}`);

  // The database refuses it too, even if application code were bypassed.
  const refused = async (fn) => { try { await fn(); return false; } catch (e) { return /another organization/.test(String(e.message)); } };
  check('the database itself rejects a deal that points at another organization\'s contact', await refused(() => prisma.crmDeal.create({ data: { organizationId: B, userId: bob.id, contactId: ann.id, title: 'bypass' } })));
  check('the database itself rejects a note on another organization\'s contact', await refused(() => prisma.crmActivity.create({ data: { organizationId: B, userId: bob.id, contactId: ann.id, content: 'bypass' } })));
  check('the database itself rejects a contact with another organization\'s company', await refused(() => prisma.crmContact.create({ data: { organizationId: B, userId: bob.id, companyId: acme.id, name: 'bypass', email: 'b@x.co' } })));

  const aliceAfter = {
    contacts: await prisma.crmContact.findUnique({ where: { id: ann.id } }),
    deal: await prisma.crmDeal.findUnique({ where: { id: deal.id } }),
    lead: await prisma.lead.findUnique({ where: { id: low.id } }),
  };
  check("after all of that Alice's records are exactly as she left them", aliceAfter.contacts?.title === 'CTO' && aliceAfter.deal?.title === 'Annual contract' && aliceAfter.lead?.status === 'CONTACTED', short(aliceAfter));

  console.log('\n# Fields the client must not be able to set');
  const mine = await call('POST', crm(A, '/contacts'), { token: alice.token, body: { name: 'Mass Assign', email: 'mass@acme.com', organizationId: B, userId: bob.id, id: '11111111-1111-4111-8111-111111111111', avatarColor: 'red', createdAt: '2000-01-01T00:00:00Z' } });
  check('a contact created with another organization\'s id in the body lands in the organization of the URL', mine.status === 201 && mine.json?.data?.organizationId === A && mine.json?.data?.userId === alice.id && mine.json?.data?.id !== '11111111-1111-4111-8111-111111111111', short(mine.json?.data));
  r = await call('PATCH', crm(A, `/contacts/${mine.json.data.id}`), { token: alice.token, body: { organizationId: B, userId: bob.id, title: 'Edited' } });
  const afterPatch = await prisma.crmContact.findUnique({ where: { id: mine.json.data.id } });
  check('an update cannot move a contact to another organization or change who created it', r.status === 200 && afterPatch.organizationId === A && afterPatch.userId === alice.id && afterPatch.title === 'Edited', short(afterPatch));
  r = await call('POST', crm(A, '/deals'), { token: alice.token, body: { contactId: mine.json.data.id, title: 'Mass deal', organizationId: B, userId: bob.id } });
  const massDeal = await prisma.crmDeal.findUnique({ where: { id: r.json?.data?.id ?? '00000000-0000-4000-8000-000000000000' } });
  check('a deal cannot be placed in another organization through the body', r.status === 201 && massDeal?.organizationId === A && massDeal?.userId === alice.id, `${r.status} ${short(massDeal)}`);
  r = await call('POST', crm(A, '/companies'), { token: alice.token, body: { name: 'Mass Co', organizationId: B, userId: bob.id } });
  const massCompany = await prisma.crmCompany.findUnique({ where: { id: r.json?.data?.id ?? '00000000-0000-4000-8000-000000000000' } });
  check('a company cannot be placed in another organization through the body', r.status === 201 && massCompany?.organizationId === A && massCompany?.userId === alice.id, `${r.status}`);
  r = await call('POST', leads(A), { token: alice.token, body: { name: 'Mass Lead', email: 'ml@x.co', organizationId: B, userId: bob.id } });
  const massLead = await prisma.lead.findUnique({ where: { id: r.json?.data?.id ?? '00000000-0000-4000-8000-000000000000' } });
  check('a lead cannot be placed in another organization through the body', r.status === 201 && massLead?.organizationId === A && massLead?.userId === alice.id, `${r.status}`);
  r = await call('GET', crm(B, '/overview'), { token: bob.token });
  check('none of those records appeared in Bob\'s organization', r.json?.data?.contacts?.length === 1 && r.json.data.deals.length === 0 && r.json.data.companies.length === 1, short(r.json?.data?.contacts?.map((c) => c.name)));

  console.log('\n# Roles inside one organization');
  r = await call('POST', crm(A, '/contacts'), { token: mia.token, body: { name: 'Made By Mia', email: 'mia-made@acme.com' } });
  check('a member can create contacts in the organization', r.status === 201, `${r.status} ${short(r.json)}`);
  const miasContact = r.json?.data;
  r = await call('GET', crm(A, '/overview'), { token: alice.token });
  check("the owner sees the member's contact: the data is shared by the organization", r.json?.data?.contacts?.some((c) => c.id === miasContact?.id), short(r.json?.data?.contacts?.map((c) => c.name)));
  r = await call('GET', crm(A, '/overview'), { token: adam.token });
  check('and so does the admin', r.json?.data?.contacts?.some((c) => c.id === miasContact?.id), `${r.status}`);
  r = await call('POST', crm(A, `/contacts/${ann.id}/activities`), { token: mia.token, body: { content: 'Note from Mia' } });
  check('a member can add notes, signed with their own name', r.status === 201 && r.json?.data?.authorName === mia.name, short(r.json));
  r = await call('POST', leads(A), { token: mia.token, body: { name: 'Mia Lead', email: 'mia-lead@x.co' } });
  check('a member can create leads', r.status === 201, `${r.status}`);
  const miaLead = r.json?.data;
  r = await call('POST', leads(A, `/${miaLead.id}/convert`), { token: mia.token });
  check('a member can convert leads', r.status === 201, `${r.status}`);
  r = await call('DELETE', crm(A, `/contacts/${miasContact.id}`), { token: mia.token });
  check('a member cannot delete contacts (403)', r.status === 403, `${r.status}`);
  r = await call('DELETE', leads(A, `/${low.id}`), { token: mia.token });
  check('a member cannot delete leads (403)', r.status === 403, `${r.status}`);
  r = await call('POST', leads(A, '/bulk/delete'), { token: mia.token, body: { ids: [low.id] } });
  check('a member cannot bulk delete leads (403)', r.status === 403, `${r.status}`);
  r = await call('DELETE', crm(A, `/contacts/${miasContact.id}`), { token: adam.token });
  check('an admin can delete contacts', r.status === 200, `${r.status}`);
  r = await call('POST', leads(A, '/bulk/delete'), { token: adam.token, body: { ids: [low.id] } });
  check('an admin can bulk delete leads', r.status === 200 && r.json?.data?.deleted === 1, `${r.status} ${short(r.json)}`);

  r = await call('GET', crm(await personalOrg(mia).then((o) => o.id), '/overview'), { token: mia.token });
  check("a member's own personal workspace is separate and empty", r.status === 200 && r.json?.data?.contacts?.length === 0, short(r.json?.data?.contacts?.length));

  const miaRow = (await call('GET', `/api/team/organizations/${A}`, { token: alice.token })).json.data.members.find((m) => m.userId === mia.id);
  await call('DELETE', `/api/team/organizations/${A}/members/${miaRow.id}`, { token: alice.token });
  r = await call('GET', crm(A, '/overview'), { token: mia.token });
  check('a removed member immediately loses access to the data (404)', r.status === 404, `${r.status}`);
} catch (error) {
  console.log(`FAIL  the test run stopped early: ${error.stack || error.message}`);
  failures += 1;
}

console.log(failures === 0 ? '\nAll CRM checks passed.' : `\n${failures} check(s) failed.`);
await prisma.$disconnect();
process.exit(failures === 0 ? 0 : 1);
