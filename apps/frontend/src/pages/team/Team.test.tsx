import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TeamPage from './Team';
import { useTeamStore } from '../../store/team.store';
import type { Member, MembershipRole } from '../../types/team.types';

const person = (id: string, name: string, role: MembershipRole, status: Member['status'] = 'active'): Member => ({
  id,
  userId: status === 'active' ? `u-${id}` : undefined,
  name,
  email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
  role,
  status,
  invitedAt: new Date(),
  joinedAt: new Date(),
});

const owner = person('m1', 'Olivia Owner', 'owner');
const admin = person('m2', 'Adam Admin', 'admin');
const member = person('m3', 'Mark Member', 'member');
const pending = { ...person('m4', 'Pending Person', 'member', 'invited'), name: undefined, email: 'pending@example.com' };

const fetchWorkspace = vi.fn(async () => undefined);
const fetchInvitations = vi.fn(async () => undefined);
const selectOrganization = vi.fn(async () => undefined);
const updateRole = vi.fn(async () => undefined);
const removeMember = vi.fn(async () => undefined);
const inviteMember = vi.fn(async () => 'https://app.example.com/invitations/accept?token=abc');
const declineInvitation = vi.fn(async () => undefined);
const resendVerification = vi.fn(async () => true);

function setStore(overrides: Partial<ReturnType<typeof useTeamStore.getState>> = {}) {
  useTeamStore.setState({
    organizations: [{ id: 'o1', name: "Olivia's Workspace", slug: 'olivia', role: 'owner', isPersonal: true }],
    currentOrganizationId: 'o1',
    organization: { id: 'o1', name: "Olivia's Workspace", slug: 'olivia' },
    myRole: 'owner',
    members: [owner, admin, member, pending],
    invitations: [],
    emailVerificationRequired: false,
    isLoading: false,
    error: null,
    fetchWorkspace,
    fetchInvitations,
    selectOrganization,
    updateRole,
    removeMember,
    inviteMember,
    declineInvitation,
    resendVerification,
    ...overrides,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  setStore();
});

describe('Team page', () => {
  it('loads the workspace and the invitations, and lists members and pending invites', () => {
    render(<TeamPage />);
    expect(fetchWorkspace).toHaveBeenCalledTimes(1);
    expect(fetchInvitations).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Olivia Owner')).toBeTruthy();
    expect(screen.getByText('Mark Member')).toBeTruthy();
    expect(screen.getByText('pending@example.com')).toBeTruthy();
  });

  describe('as the owner', () => {
    it('can change roles and remove members, but not touch the owner row', () => {
      render(<TeamPage />);
      expect(screen.queryByLabelText('Remove Olivia Owner')).toBeNull();
      expect(screen.queryByLabelText('Role for Olivia Owner')).toBeNull();
      fireEvent.change(screen.getByLabelText('Role for Mark Member'), { target: { value: 'admin' } });
      expect(updateRole).toHaveBeenCalledWith('m3', 'admin');
      fireEvent.click(screen.getByLabelText('Remove Adam Admin'));
      expect(removeMember).toHaveBeenCalledWith('m2');
    });

    it('can invite admins as well as members', () => {
      render(<TeamPage />);
      fireEvent.click(screen.getAllByText('Invite Teammate')[0]);
      const options = Array.from(screen.getByLabelText('Role for the new member').querySelectorAll('option')).map((o) => o.textContent);
      expect(options).toEqual(['Member', 'Admin']);
    });
  });

  describe('as an admin', () => {
    beforeEach(() => setStore({ myRole: 'admin' }));

    it('can remove members but not other admins, and cannot change roles', () => {
      render(<TeamPage />);
      expect(screen.getByLabelText('Remove Mark Member')).toBeTruthy();
      expect(screen.queryByLabelText('Remove Adam Admin')).toBeNull();
      expect(screen.queryByLabelText('Role for Mark Member')).toBeNull();
    });

    it('can only invite members', () => {
      render(<TeamPage />);
      fireEvent.click(screen.getAllByText('Invite Teammate')[0]);
      const options = Array.from(screen.getByLabelText('Role for the new member').querySelectorAll('option')).map((o) => o.textContent);
      expect(options).toEqual(['Member']);
    });
  });

  describe('as a plain member', () => {
    beforeEach(() => setStore({ myRole: 'member', members: [owner, admin, member] }));

    it('has no way to invite, change roles or remove anyone', () => {
      render(<TeamPage />);
      expect(screen.queryByText('Invite Teammate')).toBeNull();
      expect(screen.queryByLabelText(/^Remove /)).toBeNull();
      expect(screen.queryByLabelText(/^Role for /)).toBeNull();
    });
  });

  describe('workspace switcher', () => {
    it('appears only when the user belongs to several workspaces and switches the context', () => {
      setStore({
        organizations: [
          { id: 'o1', name: "Olivia's Workspace", slug: 'olivia', role: 'owner', isPersonal: true },
          { id: 'o2', name: 'Acme', slug: 'acme', role: 'admin', isPersonal: false },
        ],
      });
      render(<TeamPage />);
      fireEvent.change(screen.getByLabelText('Workspace'), { target: { value: 'o2' } });
      expect(selectOrganization).toHaveBeenCalledWith('o2');
    });

    it('is hidden with a single workspace', () => {
      render(<TeamPage />);
      expect(screen.queryByLabelText('Workspace')).toBeNull();
    });
  });

  describe('inviting', () => {
    const openAndSend = (address: string) => {
      fireEvent.click(screen.getAllByText('Invite Teammate')[0]);
      fireEvent.change(screen.getByPlaceholderText('teammate@company.com'), { target: { value: address } });
      fireEvent.click(screen.getByText('Send Invite'));
    };

    it('sends the invite and then shows the one-time link to share', async () => {
      render(<TeamPage />);
      openAndSend('new@example.com');
      await waitFor(() => expect(inviteMember).toHaveBeenCalledWith('new@example.com', 'member'));
      expect((await screen.findByLabelText('Invitation link') as HTMLInputElement).value).toContain('/invitations/accept?token=abc');
    });

    it('tells the inviter when the email could not be sent, so the link must be shared by hand', async () => {
      inviteMember.mockImplementationOnce(async () => {
        useTeamStore.setState({ lastInviteEmailDelivered: false } as never);
        return 'https://app.example.com/invitations/accept?token=abc';
      });
      render(<TeamPage />);
      openAndSend('new@example.com');
      expect(await screen.findByText(/We could not send the email to new@example.com/)).toBeTruthy();
      expect((await screen.findByLabelText('Invitation link') as HTMLInputElement).value).toContain('token=abc');
    });

    it('shows the reason when an invite is rejected', async () => {
      inviteMember.mockImplementationOnce(async () => {
        useTeamStore.setState({ error: 'Cannot invite: this person is already a member of the workspace' });
        return null as never;
      });
      render(<TeamPage />);
      openAndSend('mark@example.com');
      expect(await screen.findAllByText(/already a member/)).not.toHaveLength(0);
    });
  });

  describe('invitations for the signed-in user', () => {
    it('lists them and lets the user decline, pointing to the email link for accepting', () => {
      setStore({ invitations: [{ id: 'i1', role: 'member', organization: { id: 'o9', name: 'Globex' } }] });
      render(<TeamPage />);
      expect(screen.getByText('Globex')).toBeTruthy();
      expect(screen.getByText(/Open the link in your invitation email/)).toBeTruthy();
      fireEvent.click(screen.getByLabelText('Decline invitation to Globex'));
      expect(declineInvitation).toHaveBeenCalledWith('i1');
    });

    it('asks an unverified user to verify their email and can resend the message', async () => {
      setStore({ emailVerificationRequired: true });
      render(<TeamPage />);
      expect(screen.getByText(/Verify your email address to see and accept/)).toBeTruthy();
      fireEvent.click(screen.getByText('Resend verification email'));
      await waitFor(() => expect(resendVerification).toHaveBeenCalled());
      expect(await screen.findByText('Email sent')).toBeTruthy();
    });
  });
});
