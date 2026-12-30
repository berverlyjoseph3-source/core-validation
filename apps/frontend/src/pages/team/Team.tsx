import React, { useEffect, useMemo, useState } from 'react';
import { Plus, X, Trash2, Mail, AlertCircle, Shield, User, Copy, Check } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { GlassPanel } from '../../components/common/DataViz';
import { useTeamStore } from '../../store/team.store';
import type { Member, MembershipRole } from '../../types/team.types';

const ROLE_STYLES: Record<MembershipRole, string> = {
  owner: 'bg-purple-500/10 text-purple-400',
  admin: 'bg-blue-500/10 text-blue-400',
  member: 'bg-secondary-500/10 text-secondary-400',
};

const InviteModal: React.FC<{ onClose: () => void; canInviteAdmins: boolean }> = ({ onClose, canInviteAdmins }) => {
  const { inviteMember } = useTeamStore();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'member'>('member');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [emailDelivered, setEmailDelivered] = useState(true);

  const handleSubmit = async () => {
    if (!email.trim()) return;
    setSubmitting(true);
    setError(null);
    const invitationLink = await inviteMember(email.trim(), role);
    setSubmitting(false);
    if (invitationLink === null) {
      setError(useTeamStore.getState().error || 'Could not send the invite. Check the API connection and try again.');
    } else {
      setEmailDelivered(useTeamStore.getState().lastInviteEmailDelivered !== false);
      setLink(invitationLink);
    }
  };

  const copyLink = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-sm rounded-2xl border border-surface-border bg-surface-card p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">{link === null ? 'Invite Teammate' : 'Invitation created'}</h2>
          <button aria-label="Close" onClick={onClose} className="p-1 text-secondary-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        {link !== null ? (
          <div className="space-y-3">
            <p className="text-sm text-secondary-300">
              {emailDelivered
                ? `We emailed ${email.trim()} a link to accept. You can also share this link with them directly.`
                : `We could not send the email to ${email.trim()}. Share this link with them directly instead.`}{' '}
              It works once, and only for an account that has verified that email address.
            </p>
            {link && (
              <div className="flex items-center gap-2 rounded-lg border border-surface-border bg-surface-raised px-3 py-2">
                <input readOnly aria-label="Invitation link" value={link} className="min-w-0 flex-1 bg-transparent text-xs text-secondary-200 focus:outline-none" />
                <button aria-label="Copy invitation link" onClick={copyLink} className="p-1 text-secondary-400 hover:text-white">
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
            )}
            <button onClick={onClose} className="w-full py-2.5 rounded-xl bg-brand-gradient text-white text-sm font-medium hover:opacity-90">Done</button>
          </div>
        ) : (
          <>
            {error && (
              <div className="mb-3 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {error}
              </div>
            )}
            <div className="space-y-3">
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teammate@company.com"
                className="w-full rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
              />
              <select
                aria-label="Role for the new member"
                value={role}
                onChange={(e) => setRole(e.target.value as 'admin' | 'member')}
                className="w-full rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-primary-500"
              >
                <option value="member">Member</option>
                {canInviteAdmins && <option value="admin">Admin</option>}
              </select>
            </div>
            <button
              onClick={handleSubmit}
              disabled={!email.trim() || submitting}
              className="mt-4 w-full py-2.5 rounded-xl bg-brand-gradient text-white text-sm font-medium disabled:opacity-40 hover:opacity-90"
            >
              {submitting ? 'Sending…' : 'Send Invite'}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

// Invitations addressed to the signed-in user. Accepting needs the link from the email, so
// this list only lets them see what is waiting and decline.
const InvitationsPanel: React.FC = () => {
  const { invitations, emailVerificationRequired, declineInvitation, resendVerification } = useTeamStore();
  const [resent, setResent] = useState(false);

  if (emailVerificationRequired) {
    return (
      <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
        <Mail className="h-4 w-4 shrink-0" />
        <span>Verify your email address to see and accept workspace invitations.</span>
        <button
          onClick={async () => setResent(await resendVerification())}
          className="ml-auto text-xs font-medium underline hover:no-underline"
        >
          {resent ? 'Email sent' : 'Resend verification email'}
        </button>
      </div>
    );
  }

  if (invitations.length === 0) return null;

  return (
    <div className="rounded-2xl border border-surface-border bg-surface-card p-4 space-y-3">
      <h2 className="text-sm font-semibold text-white">Invitations for you</h2>
      {invitations.map((i) => (
        <div key={i.id} className="flex items-center justify-between gap-3 text-sm">
          <p className="text-secondary-200">
            <span className="font-medium text-white">{i.organization.name}</span> invited you as {i.role}.
            <span className="text-secondary-500"> Open the link in your invitation email to accept.</span>
          </p>
          <button
            aria-label={`Decline invitation to ${i.organization.name}`}
            onClick={() => declineInvitation(i.id)}
            className="shrink-0 text-xs text-secondary-400 underline hover:text-red-300"
          >
            Decline
          </button>
        </div>
      ))}
    </div>
  );
};

export const Team: React.FC = () => {
  const {
    organizations,
    currentOrganizationId,
    organization,
    myRole,
    members,
    isLoading,
    error,
    fetchWorkspace,
    fetchInvitations,
    selectOrganization,
    updateRole,
    removeMember,
  } = useTeamStore();
  const [showInvite, setShowInvite] = useState(false);

  useEffect(() => {
    fetchWorkspace();
    fetchInvitations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // What the signed-in user may do here; the server enforces the same rules.
  const isOwner = myRole === 'owner';
  const canInvite = myRole === 'owner' || myRole === 'admin';
  const canRemove = (target: Member) => target.role !== 'owner' && (isOwner || (myRole === 'admin' && target.role === 'member'));

  const stats = useMemo(() => {
    const active = members.filter((m) => m.status === 'active').length;
    const pending = members.filter((m) => m.status === 'invited').length;
    return { total: members.length, active, pending };
  }, [members]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Team</h1>
          <p className="text-secondary-400 text-sm mt-1">
            {organization ? organization.name : 'Manage who has access to your workspace.'}
            {myRole && <span className="ml-2 text-xs capitalize text-secondary-500">({myRole})</span>}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {organizations.length > 1 && (
            <select
              aria-label="Workspace"
              value={currentOrganizationId ?? ''}
              onChange={(e) => selectOrganization(e.target.value)}
              className="rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-primary-500"
            >
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          )}
          {canInvite && (
            <button
              onClick={() => setShowInvite(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-gradient text-white text-sm font-medium shadow-glow hover:opacity-90"
            >
              <Plus className="h-4 w-4" /> Invite Teammate
            </button>
          )}
        </div>
      </div>

      <InvitationsPanel />

      {error && !isLoading && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" /> {error}
          <button onClick={fetchWorkspace} className="ml-auto text-xs font-medium underline hover:no-underline">Retry</button>
        </div>
      )}

      <div className="grid grid-cols-3 gap-4">
        <GlassPanel glow>
          <p className="text-secondary-400 text-sm mb-2">Members</p>
          <p className="text-2xl font-bold text-white">{stats.total}</p>
        </GlassPanel>
        <GlassPanel glow>
          <p className="text-secondary-400 text-sm mb-2">Active</p>
          <p className="text-2xl font-bold text-white">{stats.active}</p>
        </GlassPanel>
        <GlassPanel glow>
          <p className="text-secondary-400 text-sm mb-2">Pending Invites</p>
          <p className="text-2xl font-bold text-white">{stats.pending}</p>
        </GlassPanel>
      </div>

      <div className="rounded-2xl border border-surface-border bg-surface-card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-surface-border text-left text-xs text-secondary-500 uppercase tracking-wide">
              <th className="px-4 py-3 font-medium">Member</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium hidden sm:table-cell">Status</th>
              <th className="px-4 py-3 font-medium hidden md:table-cell">Joined</th>
              <th className="px-4 py-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id} className="border-b border-surface-border/60 last:border-0">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <div className="h-8 w-8 rounded-full bg-surface-raised flex items-center justify-center text-secondary-400">
                      {m.role === 'owner' ? <Shield className="h-4 w-4" /> : <User className="h-4 w-4" />}
                    </div>
                    <div>
                      <p className="text-white font-medium">{m.name || m.email}</p>
                      {m.name && <p className="text-xs text-secondary-500">{m.email}</p>}
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  {m.role === 'owner' || !isOwner ? (
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${ROLE_STYLES[m.role]}`}>{m.role}</span>
                  ) : (
                    <select
                      aria-label={`Role for ${m.name || m.email}`}
                      value={m.role}
                      onChange={(e) => updateRole(m.id, e.target.value as 'admin' | 'member')}
                      className={`px-2 py-1 rounded-lg text-xs font-medium capitalize border-0 focus:outline-none focus:ring-1 focus:ring-primary-500 ${ROLE_STYLES[m.role]}`}
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                    </select>
                  )}
                </td>
                <td className="px-4 py-3 hidden sm:table-cell">
                  <span className="inline-flex items-center gap-1 text-xs text-secondary-400 capitalize">
                    {m.status === 'invited' && <Mail className="h-3 w-3" />}
                    {m.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-secondary-500 hidden md:table-cell">
                  {m.joinedAt ? formatDistanceToNow(m.joinedAt, { addSuffix: true }) : '—'}
                </td>
                <td className="px-4 py-3 text-right">
                  {canRemove(m) && (
                    <button aria-label={`Remove ${m.name || m.email}`} onClick={() => removeMember(m.id)} className="p-1.5 rounded-lg text-secondary-500 hover:text-red-400 hover:bg-red-500/10">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {members.length === 0 && !isLoading && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-secondary-500">
                  No team members yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {showInvite && <InviteModal canInviteAdmins={isOwner} onClose={() => setShowInvite(false)} />}
    </div>
  );
};

export default Team;
