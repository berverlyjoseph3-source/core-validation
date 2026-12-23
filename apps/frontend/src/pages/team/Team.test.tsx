import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TeamPage from './Team';
import { useTeamStore } from '../../store/team.store';

const owner = { id: 'm1', userId: 'u1', name: 'Olivia Owner', email: 'olivia@example.com', role: 'owner', status: 'active', invitedAt: new Date(), joinedAt: new Date() };
const member = { id: 'm2', userId: 'u2', name: 'Mark Member', email: 'mark@example.com', role: 'member', status: 'active', invitedAt: new Date(), joinedAt: new Date() };
const pending = { id: 'm3', email: 'pending@example.com', role: 'member', status: 'invited', invitedAt: new Date() };

const fetchWorkspace = vi.fn(async () => undefined);
const updateRole = vi.fn(async () => undefined);
const removeMember = vi.fn(async () => undefined);
const inviteMember = vi.fn(async () => true);

beforeEach(() => {
  vi.clearAllMocks();
  useTeamStore.setState({
    organization: { id: 'o1', name: "Olivia's Workspace", slug: 'olivia' },
    members: [owner, member, pending] as never,
    isLoading: false,
    error: null,
    fetchWorkspace,
    updateRole,
    removeMember,
    inviteMember,
  });
});

describe('Team page', () => {
  it('loads the workspace and lists members and pending invites', () => {
    render(<TeamPage />);
    expect(fetchWorkspace).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Olivia Owner')).toBeTruthy();
    expect(screen.getByText('Mark Member')).toBeTruthy();
    expect(screen.getByText('pending@example.com')).toBeTruthy();
  });

  it('does not offer role or remove controls for the owner', () => {
    render(<TeamPage />);
    expect(screen.queryByLabelText('Remove Olivia Owner')).toBeNull();
    expect(screen.queryByLabelText('Role for Olivia Owner')).toBeNull();
  });

  it('changes a member role and removes a member', () => {
    render(<TeamPage />);
    fireEvent.change(screen.getByLabelText('Role for Mark Member'), { target: { value: 'admin' } });
    expect(updateRole).toHaveBeenCalledWith('m2', 'admin');
    fireEvent.click(screen.getByLabelText('Remove Mark Member'));
    expect(removeMember).toHaveBeenCalledWith('m2');
  });

  it('sends an invite from the dialog and closes it on success', async () => {
    render(<TeamPage />);
    fireEvent.click(screen.getAllByText('Invite Teammate')[0]);
    fireEvent.change(screen.getByPlaceholderText('teammate@company.com'), { target: { value: 'new@example.com' } });
    fireEvent.click(screen.getByText('Send Invite'));
    await waitFor(() => expect(inviteMember).toHaveBeenCalledWith('new@example.com', 'member'));
    await waitFor(() => expect(screen.queryByText('Send Invite')).toBeNull());
  });

  it('shows the reason when an invite is rejected', async () => {
    inviteMember.mockImplementationOnce(async () => {
      useTeamStore.setState({ error: 'Cannot invite: this person is already a member of the workspace' });
      return false;
    });
    render(<TeamPage />);
    fireEvent.click(screen.getAllByText('Invite Teammate')[0]);
    fireEvent.change(screen.getByPlaceholderText('teammate@company.com'), { target: { value: 'mark@example.com' } });
    fireEvent.click(screen.getByText('Send Invite'));
    expect(await screen.findAllByText(/already a member/)).not.toHaveLength(0);
  });
});
