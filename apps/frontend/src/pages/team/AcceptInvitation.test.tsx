import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AcceptInvitationPage from './AcceptInvitation';
import { useTeamStore } from '../../store/team.store';

const lookupInvitation = vi.fn();
const acceptInvitation = vi.fn();
const declineInvitation = vi.fn(async () => undefined);
const resendVerification = vi.fn(async () => true);

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/invitations/accept" element={<AcceptInvitationPage />} />
        <Route path="/team" element={<p>team page</p>} />
        <Route path="/dashboard" element={<p>dashboard page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useTeamStore.setState({
    error: null,
    emailVerificationRequired: false,
    lookupInvitation,
    acceptInvitation,
    declineInvitation,
    resendVerification,
  } as never);
});

describe('Accept invitation page', () => {
  it('shows who invited the user and accepts with the link token, then opens the team page', async () => {
    lookupInvitation.mockResolvedValue({ id: 'i1', role: 'admin', organization: { id: 'o1', name: 'Acme' } });
    acceptInvitation.mockResolvedValue(true);
    renderAt('/invitations/accept?token=secret-token-value-1234567890');
    expect(await screen.findByText('Acme')).toBeTruthy();
    expect(lookupInvitation).toHaveBeenCalledWith('secret-token-value-1234567890');
    fireEvent.click(screen.getByText('Accept invitation'));
    await waitFor(() => expect(acceptInvitation).toHaveBeenCalledWith('secret-token-value-1234567890'));
    expect(await screen.findByText('team page')).toBeTruthy();
  });

  it('declines by invitation id and goes back to the dashboard', async () => {
    lookupInvitation.mockResolvedValue({ id: 'i1', role: 'member', organization: { id: 'o1', name: 'Acme' } });
    renderAt('/invitations/accept?token=secret-token-value-1234567890');
    fireEvent.click(await screen.findByText('Decline'));
    await waitFor(() => expect(declineInvitation).toHaveBeenCalledWith('i1'));
    expect(await screen.findByText('dashboard page')).toBeTruthy();
  });

  it('stays on the page and shows the error when accepting fails', async () => {
    lookupInvitation.mockResolvedValue({ id: 'i1', role: 'member', organization: { id: 'o1', name: 'Acme' } });
    acceptInvitation.mockImplementation(async () => {
      useTeamStore.setState({ error: 'Invitation not found or no longer valid' } as never);
      return false;
    });
    renderAt('/invitations/accept?token=secret-token-value-1234567890');
    fireEvent.click(await screen.findByText('Accept invitation'));
    expect(await screen.findByText('Invitation not found or no longer valid')).toBeTruthy();
    expect(screen.queryByText('team page')).toBeNull();
  });

  it('explains an invalid or expired link', async () => {
    lookupInvitation.mockResolvedValue(null);
    renderAt('/invitations/accept?token=bad-token-bad-token-bad-token-1');
    expect((await screen.findByRole('alert')).textContent).toMatch(/invalid or has expired/);
  });

  it('does not call the API when the link has no token', async () => {
    renderAt('/invitations/accept');
    expect((await screen.findByRole('alert')).textContent).toMatch(/invalid or has expired/);
    expect(lookupInvitation).not.toHaveBeenCalled();
  });

  it('asks an unverified user to verify first', async () => {
    lookupInvitation.mockImplementation(async () => {
      useTeamStore.setState({ emailVerificationRequired: true } as never);
      return null;
    });
    renderAt('/invitations/accept?token=secret-token-value-1234567890');
    expect(await screen.findByText(/Verify your email address first/)).toBeTruthy();
    fireEvent.click(screen.getByText('Resend verification email'));
    await waitFor(() => expect(resendVerification).toHaveBeenCalled());
  });
});
