import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, Mail } from 'lucide-react';
import { useTeamStore } from '../../store/team.store';
import type { Invitation } from '../../types/team.types';

// Opened from the link in the invitation email: /invitations/accept?token=...
// The token only works for a signed-in account whose verified email is the invited address.
const AcceptInvitationPage: React.FC = () => {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const { lookupInvitation, acceptInvitation, declineInvitation, resendVerification, emailVerificationRequired, error } = useTeamStore();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const found = token ? await lookupInvitation(token) : null;
      if (!cancelled) {
        setInvitation(found);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleAccept = async () => {
    setBusy(true);
    const ok = await acceptInvitation(token);
    setBusy(false);
    if (ok) navigate('/team', { replace: true });
  };

  const handleDecline = async () => {
    if (!invitation) return;
    setBusy(true);
    await declineInvitation(invitation.id);
    setBusy(false);
    navigate('/dashboard', { replace: true });
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-secondary-900 p-6 text-white">
      <div className="w-full max-w-md rounded-2xl border border-surface-border bg-surface-card p-6 space-y-4">
        <h1 className="text-xl font-semibold">Workspace invitation</h1>

        {loading && <p role="status" className="text-secondary-300">Checking your invitation…</p>}

        {!loading && emailVerificationRequired && (
          <div role="status" className="space-y-3 text-sm text-amber-200">
            <p className="flex items-center gap-2"><Mail className="h-4 w-4" /> Verify your email address first, then open this link again.</p>
            <button onClick={async () => setResent(await resendVerification())} className="underline hover:no-underline">
              {resent ? 'Email sent' : 'Resend verification email'}
            </button>
          </div>
        )}

        {!loading && !emailVerificationRequired && !invitation && (
          <p role="alert" className="flex items-center gap-2 text-sm text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error || 'This invitation is invalid or has expired. Sign in with the email address that was invited, or ask for a new invitation.'}
          </p>
        )}

        {!loading && invitation && (
          <>
            <p className="text-secondary-200">
              You have been invited to join <strong className="text-white">{invitation.organization.name}</strong> as{' '}
              <span className="capitalize">{invitation.role}</span>.
            </p>
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <div className="flex gap-3">
              <button
                onClick={handleAccept}
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-brand-gradient text-white text-sm font-medium disabled:opacity-40 hover:opacity-90"
              >
                Accept invitation
              </button>
              <button
                onClick={handleDecline}
                disabled={busy}
                className="py-2.5 px-4 rounded-xl border border-surface-border text-sm text-secondary-300 hover:text-white disabled:opacity-40"
              >
                Decline
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
};

export default AcceptInvitationPage;
