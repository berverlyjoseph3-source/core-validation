import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../api/client', () => ({ apiClient: api }));

import VerifyEmailPage from './VerifyEmail';
import { useAuthStore } from '../../store/auth.store';

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/login" element={<p>login page</p>} />
        <Route path="/dashboard" element={<p>dashboard page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ user: null, isAuthenticated: false });
});

describe('Verify email page', () => {
  it('verifies nothing just by being opened (a mail scanner opening the link changes nothing)', async () => {
    renderAt('/verify-email?token=abcdefghijklmnopqrstuvwxyz0123456789');
    expect(await screen.findByRole('button', { name: 'Confirm my email' })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(api.post).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('sends the token to the API only when the person presses the button', async () => {
    api.post.mockResolvedValue({ success: true });
    renderAt('/verify-email?token=abcdefghijklmnopqrstuvwxyz0123456789');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm my email' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/auth/verify-email', { token: 'abcdefghijklmnopqrstuvwxyz0123456789' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/verified/);
    expect(screen.getByText('Sign in')).toBeTruthy();
  });

  it('offers to continue to the account when the person is already signed in', async () => {
    useAuthStore.setState({ user: { id: 'u1' } as never, isAuthenticated: true });
    api.post.mockResolvedValue({ success: true });
    renderAt('/verify-email?token=abcdefghijklmnopqrstuvwxyz0123456789');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm my email' }));
    expect(await screen.findByText('Continue to your account')).toBeTruthy();
  });

  it('shows the reason and a way forward when the link is invalid, used or expired', async () => {
    api.post.mockRejectedValue({ message: 'Invalid or expired verification link. Please request a new one.', status: 400 });
    renderAt('/verify-email?token=abcdefghijklmnopqrstuvwxyz0123456789');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm my email' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Invalid or expired/);
    expect(screen.getByText('Go to sign in')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm my email' })).toBeNull();
  });

  it('explains a link without a token, with no button and no request', () => {
    renderAt('/verify-email');
    expect(screen.getByRole('alert').textContent).toMatch(/incomplete/);
    expect(screen.queryByRole('button')).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });
});
