// Calls the running API like real clients and checks Teams: invitations, roles, organization
// isolation and concurrency. Run after the API is built and started, from apps/api:
//   BASE_URL=http://localhost:3000 REDIS_URL=redis://localhost:6379 node scripts/team-smoke.mjs
import { createHash } from 'crypto';
import { createRequire } from 'module';
import Redis from 'ioredis';

const require = createRequire(import.meta.url);
// Built code is used to do the two things a real person does outside the API: click the
// emailed verification link, and (in one test) let an invitation expire.
const { PasswordResetService } = require('../dist/auth/services/password-reset.service.js');
const { prisma } = require('../dist/db/client.js');
const { TeamRepository } = require('../dist/db/repositories/team.repository.js');
const { TeamService } = require('../dist/services/team.service.js');
const { EmailService } = require('../dist/services/email.service.js');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const stamp = Date.now();
const password = 'Str0ng!Passw0rd';
let failures = 0;

async function call(method, path, { body, token } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json, location: res.headers.get('location') };
}

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -> ${detail}`}`);
  if (!ok) failures += 1;
}
const short = (v) => JSON.stringify(v)?.slice(0, 220);

// Registration is limited per IP, so clear the counters before creating users.
async function resetRateLimits() {
  if (!process.env.REDIS_URL) return;
  const redis = new Redis(process.env.REDIS_URL);
  await redis.flushall();
  await redis.quit();
}

async function register(label, email = `team-${label}-${stamp}@example.com`) {
  await resetRateLimits();
  const r = await call('POST', '/api/auth/register', {
    body: { email, name: `Team ${label}`, password, confirmPassword: password, acceptTerms: true },
  });
  if (r.status !== 201) throw new Error(`could not register ${label}: ${r.status} ${short(r.json)}`);
  const token = r.json.data.accessToken;
  const me = await call('GET', '/api/auth/me', { token });
  return { label, email, token, id: me.json.data.user.id };
}

// Does what clicking the link in the verification email does.
async function verifyEmail(user) {
  const rawToken = await PasswordResetService.createEmailVerificationToken(user.id, user.email);
  const r = await call('POST', '/api/auth/verify-email', { body: { token: rawToken } });
  return r.status === 200 && r.json?.success === true;
}

async function registerVerified(label, email) {
  const user = await register(label, email);
  if (!(await verifyEmail(user))) throw new Error(`could not verify ${label}`);
  return user;
}

const personalOrgOf = async (user) => (await call('GET', '/api/team/organizations', { token: user.token })).json?.data?.organizations?.find((o) => o.isPersonal);
const orgPath = (orgId, rest = '') => `/api/team/organizations/${orgId}${rest}`;
const tokenFromLink = (link) => new URL(link).searchParams.get('token');

async function invite(owner, orgId, email, role = 'MEMBER') {
  const r = await call('POST', orgPath(orgId, '/invitations'), { token: owner.token, body: { email, role } });
  return { ...r, link: r.json?.data?.invitationLink, inviteToken: r.json?.data?.invitationLink ? tokenFromLink(r.json.data.invitationLink) : null, membershipId: r.json?.data?.id };
}

try {
  // ------------------------------------------------------------------ setup
  const owner = await registerVerified('owner');
  const ownerOrg = await personalOrgOf(owner);

  console.log('\n# Workspace basics');
  let r = await call('GET', '/api/team/organizations');
  check('listing organizations without a token returns 401', r.status === 401, `${r.status}`);
  check('a new user gets exactly one organization: their personal workspace, as OWNER', !!ownerOrg && ownerOrg.role === 'OWNER', short(ownerOrg));
  r = await call('GET', orgPath(ownerOrg.id), { token: owner.token });
  check('the owner sees the workspace with themselves as its only member', r.status === 200 && r.json?.data?.members?.length === 1 && r.json?.data?.myRole === 'OWNER', `${r.status} ${short(r.json)}`);

  console.log('\n# Concurrency');
  const racer = await register('racer');
  const parallel = await Promise.all(Array.from({ length: 15 }, () => call('GET', '/api/team/organizations', { token: racer.token })));
  const racerOrgIds = new Set(parallel.map((p) => p.json?.data?.organizations?.map((o) => o.id).join(',')));
  check('15 simultaneous first requests all succeed', parallel.every((p) => p.status === 200), parallel.map((p) => p.status).join(','));
  check('15 simultaneous first requests create exactly one workspace', racerOrgIds.size === 1 && [...racerOrgIds][0]?.split(',').length === 1, [...racerOrgIds].join(' | '));
  const racerOrgCount = await prisma.organization.count({ where: { ownerId: racer.id } });
  check('the database holds exactly one organization for that user', racerOrgCount === 1, `${racerOrgCount}`);

  const burstEmail = `burst-${stamp}@example.com`;
  const burst = await Promise.all(Array.from({ length: 12 }, () => call('POST', orgPath(ownerOrg.id, '/invitations'), { token: owner.token, body: { email: burstEmail, role: 'MEMBER' } })));
  check('12 simultaneous identical invitations never cause a server error', burst.every((b) => b.status === 201), burst.map((b) => b.status).join(','));
  const burstRows = await prisma.membership.count({ where: { organizationId: ownerOrg.id, invitedEmail: burstEmail } });
  check('they leave exactly one invitation row', burstRows === 1, `${burstRows}`);

  console.log('\n# Invitation security');
  const victimEmail = `victim-${stamp}@example.com`;
  const inv = await invite(owner, ownerOrg.id, victimEmail, 'MEMBER');
  check('inviting an unregistered email returns 201 with a one-time link', inv.status === 201 && inv.json?.data?.status === 'INVITED' && !!inv.inviteToken, `${inv.status} ${short(inv.json)}`);
  const tokenHash = createHash('sha256').update(inv.inviteToken ?? '').digest('hex');
  check('the response never contains the stored token hash', !JSON.stringify(inv.json).includes('inviteTokenHash') && !JSON.stringify(inv.json).includes(tokenHash), 'token hash leaked');

  // The email log records the invitation but must not keep the one-time link.
  const logged = await prisma.emailQueue.findMany({ where: { to: victimEmail, template: 'team_invitation' } });
  check('the invitation email is recorded in the email log', logged.length >= 1 && logged[0].status === 'PENDING', `${logged.length} rows ${short(logged[0]?.status)}`);
  check('the email log does not keep the one-time invitation link', logged.length >= 1 && !JSON.stringify(logged).includes(inv.inviteToken), 'raw invitation token found in email_queue');

  // An attacker registers with the victim's address (and their own password) and does NOT own the mailbox.
  const attacker = await register('attacker', victimEmail);
  r = await call('GET', '/api/team/invitations', { token: attacker.token });
  check('an unverified account cannot list invitations (403 EMAIL_NOT_VERIFIED)', r.status === 403 && r.json?.code === 'EMAIL_NOT_VERIFIED', `${r.status} ${short(r.json)}`);
  r = await call('POST', '/api/team/invitations/accept', { token: attacker.token, body: { token: inv.inviteToken } });
  check('an unverified account cannot accept, even holding the real token', r.status === 403, `${r.status}`);
  r = await call('GET', orgPath(ownerOrg.id), { token: attacker.token });
  check('the unverified account has no access to the organization (404)', r.status === 404, `${r.status}`);

  // The mailbox owner never saw the invitation link, but the verification email did reach them and was clicked.
  const verifyLogged = await prisma.emailQueue.findMany({ where: { to: victimEmail, template: 'email_verification' } });
  check('the verification email is recorded without its one-time link', verifyLogged.length >= 1 && !JSON.stringify(verifyLogged).includes('token='), `${verifyLogged.length} rows`);
  check('the attacker account becomes verified (simulating the victim clicking the verify link)', await verifyEmail(attacker));
  r = await call('POST', '/api/team/invitations/accept', { token: attacker.token, body: { token: 'x'.repeat(43) } });
  check('a verified account without the invitation token cannot accept (guessed token -> 404)', r.status === 404, `${r.status}`);
  r = await call('POST', '/api/team/invitations/accept', { token: attacker.token, body: {} });
  check('accepting without a token is rejected with 400', r.status === 400, `${r.status}`);
  r = await call('GET', orgPath(ownerOrg.id), { token: attacker.token });
  check('the attacker still has no access to the organization', r.status === 404, `${r.status}`);

  const bystander = await registerVerified('bystander');
  r = await call('POST', '/api/team/invitations/accept', { token: bystander.token, body: { token: inv.inviteToken } });
  check('a different verified account cannot use someone else\'s invitation token (404)', r.status === 404, `${r.status}`);
  r = await call('GET', `/api/team/invitations/lookup?token=${encodeURIComponent(inv.inviteToken)}`, { token: bystander.token });
  check('and cannot even look the invitation up (404)', r.status === 404, `${r.status}`);

  // A legitimate invitee, from invitation to membership.
  const memberEmail = `member-${stamp}@example.com`;
  const memberInv = await invite(owner, ownerOrg.id, memberEmail, 'MEMBER');
  const member = await registerVerified('member', memberEmail);
  r = await call('GET', '/api/team/invitations', { token: member.token });
  check('the verified invitee sees the pending invitation', r.status === 200 && r.json?.data?.invitations?.some((i) => i.id === memberInv.membershipId), `${r.status} ${short(r.json)}`);
  r = await call('GET', `/api/team/invitations/lookup?token=${encodeURIComponent(memberInv.inviteToken)}`, { token: member.token });
  check('the invitee can look the invitation up with the link token', r.status === 200 && r.json?.data?.organization?.id === ownerOrg.id, `${r.status} ${short(r.json)}`);
  r = await call('POST', '/api/team/invitations/accept', { token: member.token, body: { token: memberInv.inviteToken } });
  check('the invitee accepts and becomes a member', r.status === 200 && r.json?.data?.organization?.id === ownerOrg.id, `${r.status} ${short(r.json)}`);
  r = await call('POST', '/api/team/invitations/accept', { token: member.token, body: { token: memberInv.inviteToken } });
  check('the same invitation link cannot be used twice (404)', r.status === 404, `${r.status}`);
  r = await call('GET', orgPath(ownerOrg.id), { token: member.token });
  check('the new member can open the organization', r.status === 200 && r.json?.data?.myRole === 'MEMBER', `${r.status} ${short(r.json)}`);

  // Declining, and renewing after a decline.
  const declinerEmail = `decliner-${stamp}@example.com`;
  const declineInv = await invite(owner, ownerOrg.id, declinerEmail, 'MEMBER');
  const decliner = await registerVerified('decliner', declinerEmail);
  r = await call('POST', `/api/team/invitations/${declineInv.membershipId}/decline`, { token: decliner.token });
  check('an invitee can decline', r.status === 200, `${r.status} ${short(r.json)}`);
  r = await call('POST', '/api/team/invitations/accept', { token: decliner.token, body: { token: declineInv.inviteToken } });
  check('a declined invitation cannot be accepted afterwards (404)', r.status === 404, `${r.status}`);
  r = await call('POST', `/api/team/invitations/${declineInv.membershipId}/decline`, { token: bystander.token });
  check('another account cannot decline someone else\'s invitation (404)', r.status === 404, `${r.status}`);
  const renewed = await invite(owner, ownerOrg.id, declinerEmail, 'MEMBER');
  r = await call('POST', '/api/team/invitations/accept', { token: decliner.token, body: { token: declineInv.inviteToken } });
  check('after a new invitation the old link stays dead (404)', r.status === 404, `${r.status}`);
  r = await call('POST', '/api/team/invitations/accept', { token: decliner.token, body: { token: renewed.inviteToken } });
  check('the renewed invitation can be accepted', r.status === 200, `${r.status} ${short(r.json)}`);

  // Expiry.
  const lateEmail = `late-${stamp}@example.com`;
  const lateInv = await invite(owner, ownerOrg.id, lateEmail, 'MEMBER');
  const late = await registerVerified('late', lateEmail);
  await prisma.membership.update({ where: { id: lateInv.membershipId }, data: { expiresAt: new Date(Date.now() - 60_000) } });
  r = await call('POST', '/api/team/invitations/accept', { token: late.token, body: { token: lateInv.inviteToken } });
  check('an expired invitation cannot be accepted (404)', r.status === 404, `${r.status}`);

  // Invite validation.
  r = await call('POST', orgPath(ownerOrg.id, '/invitations'), { token: owner.token, body: { email: 'not-an-email' } });
  check('an invalid email is rejected with 400', r.status === 400, `${r.status}`);
  r = await call('POST', orgPath(ownerOrg.id, '/invitations'), { token: owner.token, body: { email: `x-${stamp}@example.com`, role: 'OWNER' } });
  check('inviting someone as OWNER is rejected with 400', r.status === 400, `${r.status}`);
  r = await call('POST', orgPath(ownerOrg.id, '/invitations'), { token: owner.token, body: { email: owner.email } });
  check('inviting yourself is rejected with 409', r.status === 409, `${r.status}`);
  r = await call('POST', orgPath(ownerOrg.id, '/invitations'), { token: owner.token, body: { email: memberEmail } });
  check('inviting someone who is already a member is rejected with 409', r.status === 409, `${r.status}`);

  console.log('\n# Organization context and authorization');
  const outsider = await registerVerified('outsider');
  const outsiderOrg = await personalOrgOf(outsider);
  for (const [label, method, path, body] of [
    ['reading it', 'GET', orgPath(ownerOrg.id), undefined],
    ['inviting into it', 'POST', orgPath(ownerOrg.id, '/invitations'), { email: `o-${stamp}@example.com` }],
    ['changing a role in it', 'PATCH', orgPath(ownerOrg.id, `/members/${memberInv.membershipId}/role`), { role: 'ADMIN' }],
    ['removing a member from it', 'DELETE', orgPath(ownerOrg.id, `/members/${memberInv.membershipId}`), undefined],
  ]) {
    r = await call(method, path, { token: outsider.token, body });
    check(`a non-member cannot do "${label}" (404, same as a missing organization)`, r.status === 404, `${r.status}`);
  }
  r = await call('GET', orgPath('00000000-0000-4000-8000-000000000000'), { token: outsider.token });
  check('a non-existent organization gives the same 404', r.status === 404, `${r.status}`);
  r = await call('GET', '/api/team/organizations/not-a-uuid', { token: outsider.token });
  check('a malformed organization id returns 400', r.status === 400, `${r.status}`);
  r = await call('DELETE', orgPath(outsiderOrg.id, `/members/${memberInv.membershipId}`), { token: outsider.token });
  check("using your own organization's path with another organization's membership id fails (404)", r.status === 404, `${r.status}`);
  r = await call('GET', orgPath(outsiderOrg.id), { token: outsider.token });
  check("another user's workspace shows only their own members", r.status === 200 && r.json?.data?.members?.length === 1, `${r.status} ${short(r.json?.data?.members)}`);

  // Members: read only.
  r = await call('GET', orgPath(ownerOrg.id), { token: member.token });
  check('a plain member does not see pending invitations', !r.json?.data?.members?.some((m) => m.status === 'INVITED'), short(r.json?.data?.members?.map((m) => m.status)));
  r = await call('POST', orgPath(ownerOrg.id, '/invitations'), { token: member.token, body: { email: `m-${stamp}@example.com` } });
  check('a plain member cannot invite (403)', r.status === 403, `${r.status}`);
  r = await call('DELETE', orgPath(ownerOrg.id, `/members/${lateInv.membershipId}`), { token: member.token });
  check('a plain member cannot remove anyone (403)', r.status === 403, `${r.status}`);

  // Admins: invited, accepted, then managing an organization they do not own.
  const adminEmail = `admin-${stamp}@example.com`;
  const adminInv = await invite(owner, ownerOrg.id, adminEmail, 'ADMIN');
  const admin = await registerVerified('admin', adminEmail);
  r = await call('POST', '/api/team/invitations/accept', { token: admin.token, body: { token: adminInv.inviteToken } });
  check('an invited admin accepts', r.status === 200, `${r.status} ${short(r.json)}`);
  r = await call('GET', '/api/team/organizations', { token: admin.token });
  check('the admin now sees both their own workspace and the one they were invited to', r.json?.data?.organizations?.length === 2 && r.json.data.organizations.some((o) => o.id === ownerOrg.id && o.role === 'ADMIN'), short(r.json?.data?.organizations));
  r = await call('GET', orgPath(ownerOrg.id), { token: admin.token });
  check('the admin sees pending invitations of the organization they belong to', r.status === 200 && r.json?.data?.members?.some((m) => m.status === 'INVITED'), `${r.status}`);
  const adminInvite = await invite(admin, ownerOrg.id, `by-admin-${stamp}@example.com`, 'MEMBER');
  check('an admin can invite a MEMBER into the organization they belong to', adminInvite.status === 201, `${adminInvite.status} ${short(adminInvite.json)}`);
  r = await call('POST', orgPath(ownerOrg.id, '/invitations'), { token: admin.token, body: { email: `adm2-${stamp}@example.com`, role: 'ADMIN' } });
  check('an admin cannot invite another ADMIN (403)', r.status === 403, `${r.status}`);
  r = await call('PATCH', orgPath(ownerOrg.id, `/members/${memberInv.membershipId}/role`), { token: admin.token, body: { role: 'ADMIN' } });
  check('an admin cannot promote anyone (403)', r.status === 403, `${r.status}`);
  const ownerRow = (await call('GET', orgPath(ownerOrg.id), { token: owner.token })).json?.data?.members?.find((m) => m.role === 'OWNER');
  r = await call('DELETE', orgPath(ownerOrg.id, `/members/${ownerRow.id}`), { token: admin.token });
  check('an admin cannot remove the owner (409)', r.status === 409, `${r.status}`);
  r = await call('DELETE', orgPath(ownerOrg.id, `/members/${adminInv.membershipId}`), { token: admin.token });
  check('an admin cannot remove an admin, including themselves (403)', r.status === 403, `${r.status}`);
  r = await call('DELETE', orgPath(ownerOrg.id, `/members/${adminInvite.membershipId}`), { token: admin.token });
  check('an admin can revoke a pending MEMBER invitation', r.status === 200, `${r.status}`);

  // Owner powers and rules.
  r = await call('PATCH', orgPath(ownerOrg.id, `/members/${memberInv.membershipId}/role`), { token: owner.token, body: { role: 'ADMIN' } });
  check('the owner can promote a member to ADMIN', r.status === 200 && r.json?.data?.role === 'ADMIN' && !('inviteTokenHash' in r.json.data), `${r.status} ${short(r.json)}`);
  r = await call('PATCH', orgPath(ownerOrg.id, `/members/${memberInv.membershipId}/role`), { token: owner.token, body: { role: 'OWNER' } });
  check('promoting someone to OWNER is rejected with 400', r.status === 400, `${r.status}`);
  r = await call('PATCH', orgPath(ownerOrg.id, `/members/${ownerRow.id}/role`), { token: owner.token, body: { role: 'MEMBER' } });
  check("changing the owner's role is rejected with 409", r.status === 409, `${r.status}`);
  r = await call('DELETE', orgPath(ownerOrg.id, `/members/${ownerRow.id}`), { token: owner.token });
  check('removing the owner is rejected with 409', r.status === 409, `${r.status}`);
  r = await call('DELETE', orgPath(ownerOrg.id, '/members/00000000-0000-4000-8000-000000000000'), { token: owner.token });
  check('removing an unknown member returns 404', r.status === 404, `${r.status}`);
  r = await call('DELETE', orgPath(ownerOrg.id, '/members/not-a-uuid'), { token: owner.token });
  check('a malformed member id returns 400', r.status === 400, `${r.status}`);

  r = await call('DELETE', orgPath(ownerOrg.id, `/members/${adminInv.membershipId}`), { token: owner.token });
  check('the owner can remove an admin', r.status === 200, `${r.status}`);
  r = await call('GET', orgPath(ownerOrg.id), { token: admin.token });
  check('a removed admin immediately loses access (404)', r.status === 404, `${r.status}`);
  const reinvite = await invite(owner, ownerOrg.id, adminEmail, 'MEMBER');
  check('a removed person can be invited again', reinvite.status === 201 && reinvite.json?.data?.status === 'INVITED', `${reinvite.status} ${short(reinvite.json)}`);
  r = await call('POST', '/api/team/invitations/accept', { token: admin.token, body: { token: reinvite.inviteToken } });
  check('and rejoins by accepting, with the new role', r.status === 200 && r.json?.data?.role === 'MEMBER', `${r.status} ${short(r.json)}`);

  console.log('\n# Invitation claim races (the final claim re-checks everything)');
  const claimOf = (invitation, user, token = invitation.inviteToken) =>
    TeamRepository.claimPendingInvitation(prisma, { membershipId: invitation.membershipId, token, email: user.email, userId: user.id });
  const statusOf = async (invitation) => (await prisma.membership.findUnique({ where: { id: invitation.membershipId } })).status;

  const lateEmail2 = `claim-expiry-${stamp}@example.com`;
  const lateInvite = await invite(owner, ownerOrg.id, lateEmail2, 'MEMBER');
  const lateUser = await registerVerified('claim-expiry', lateEmail2);
  // The lookup sees a valid invitation, which then expires before the claim happens.
  await prisma.membership.update({ where: { id: lateInvite.membershipId }, data: { expiresAt: new Date(Date.now() - 1000) } });
  check('an invitation that expires between lookup and claim is refused', (await claimOf(lateInvite, lateUser)) === false);
  check('and stays pending, with nobody added', (await statusOf(lateInvite)) === 'INVITED');

  const renewEmail = `claim-renew-${stamp}@example.com`;
  const firstInvite = await invite(owner, ownerOrg.id, renewEmail, 'MEMBER');
  const renewUser = await registerVerified('claim-renew', renewEmail);
  const secondInvite = await invite(owner, ownerOrg.id, renewEmail, 'ADMIN'); // renewed: the first link is now dead
  check('a claim with the token of a renewed (replaced) invitation is refused', (await claimOf(firstInvite, renewUser, firstInvite.inviteToken)) === false);
  check('a claim with the wrong email is refused', (await claimOf(secondInvite, bystander)) === false);

  const crowdSize = 10;
  const results = await Promise.all(Array.from({ length: crowdSize }, () => claimOf(secondInvite, renewUser, secondInvite.inviteToken)));
  check(`${crowdSize} simultaneous claims of one invitation: exactly one wins`, results.filter(Boolean).length === 1, JSON.stringify(results));
  check('the winner joined with the role from the renewed invitation', (await prisma.membership.findUnique({ where: { id: secondInvite.membershipId } })).role === 'ADMIN');

  const declineEmail = `claim-decline-${stamp}@example.com`;
  const declinedInvite = await invite(owner, ownerOrg.id, declineEmail, 'MEMBER');
  const declineUser = await registerVerified('claim-decline', declineEmail);
  await call('POST', `/api/team/invitations/${declinedInvite.membershipId}/decline`, { token: declineUser.token });
  check('a claim on a declined invitation is refused', (await claimOf(declinedInvite, declineUser)) === false);

  console.log('\n# Invitation emails: delivery failure and link scanners');
  const mailedEmail = `mailed-${stamp}@example.com`;
  const mailed = await invite(owner, ownerOrg.id, mailedEmail, 'MEMBER');
  check('the invite response says whether the email went out', mailed.json?.data?.emailDelivered === true, short(mailed.json?.data));

  // Delivery fails (service called in this process with the mail sender stubbed).
  const realSendEmail = EmailService.sendEmail;
  EmailService.sendEmail = async () => ({ success: false, error: 'smtp down' });
  const ownerActor = { userId: owner.id, organizationId: ownerOrg.id, role: 'OWNER' };
  const failedEmail = `unmailed-${stamp}@example.com`;
  const unmailed = await TeamService.invite(ownerActor, failedEmail, 'MEMBER');
  EmailService.sendEmail = realSendEmail;
  check('a failed email is reported (emailDelivered: false) so the inviter knows to share the link', unmailed.emailDelivered === false && unmailed.membership.status === 'INVITED', short(unmailed.membership));
  const unmailedToken = tokenFromLink(unmailed.invitationLink);
  const unmailedUser = await registerVerified('unmailed', failedEmail);
  r = await call('POST', '/api/team/invitations/accept', { token: unmailedUser.token, body: { token: unmailedToken } });
  check('the invitation still works with the link that was handed to the inviter', r.status === 200, `${r.status} ${short(r.json)}`);

  // A scanner opening the link in the invitation email: the page only reads, and reading needs a login.
  const scanEmail = `scan-${stamp}@example.com`;
  const scanInv = await invite(owner, ownerOrg.id, scanEmail, 'MEMBER');
  const scanUser = await registerVerified('scanned', scanEmail);
  r = await call('GET', `/api/team/invitations/lookup?token=${encodeURIComponent(scanInv.inviteToken)}`);
  check('looking an invitation up without signing in is refused (401)', r.status === 401, `${r.status}`);
  for (let i = 0; i < 3; i++) await call('GET', `/api/team/invitations/lookup?token=${encodeURIComponent(scanInv.inviteToken)}`, { token: scanUser.token });
  check('looking the invitation up repeatedly changes nothing', (await statusOf(scanInv)) === 'INVITED');
  r = await call('POST', '/api/team/invitations/accept', { token: scanUser.token, body: { token: scanInv.inviteToken } });
  check('and the person can still accept it afterwards', r.status === 200, `${r.status} ${short(r.json)}`);
} catch (error) {
  console.log(`FAIL  the test run stopped early: ${error.message}`);
  failures += 1;
}

console.log(failures === 0 ? '\nAll team checks passed.' : `\n${failures} check(s) failed.`);
await prisma.$disconnect();
process.exit(failures === 0 ? 0 : 1);
