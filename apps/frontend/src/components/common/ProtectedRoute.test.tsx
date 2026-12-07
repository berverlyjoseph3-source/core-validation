import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { ProtectedRoute, PublicRoute } from './ProtectedRoute';
import { useAuthStore } from '../../store/auth.store';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<PublicRoute><p>login page</p></PublicRoute>} />
        <Route path="/dashboard" element={<ProtectedRoute><p>secret dashboard</p></ProtectedRoute>} />
        <Route path="/admin" element={<ProtectedRoute adminOnly><p>admin area</p></ProtectedRoute>} />
      </Routes>
    </MemoryRouter>,
  );
}

const signedIn = { id: '1', email: 'a@b.co', name: 'A', role: 'USER', planId: 'FREE' };

describe('route guards', () => {
  beforeEach(() => {
    // Start every test signed out and not loading, with loadUser doing nothing.
    useAuthStore.setState({ user: null, isAuthenticated: false, isLoading: false, loadUser: async () => undefined });
  });

  it('sends a signed-out visitor from a protected page to /login', async () => {
    renderAt('/dashboard');
    expect(await screen.findByText('login page')).toBeTruthy();
    expect(screen.queryByText('secret dashboard')).toBeNull();
  });

  it('lets a signed-in user see a protected page', () => {
    useAuthStore.setState({ user: signedIn as never, isAuthenticated: true });
    renderAt('/dashboard');
    expect(screen.getByText('secret dashboard')).toBeTruthy();
  });

  it('keeps a normal user out of admin-only pages', async () => {
    useAuthStore.setState({ user: signedIn as never, isAuthenticated: true });
    renderAt('/admin');
    // Redirected to /dashboard, which is not defined in this test router, so nothing renders.
    expect(screen.queryByText('admin area')).toBeNull();
  });

  it('shows the login page to signed-out visitors', () => {
    renderAt('/login');
    expect(screen.getByText('login page')).toBeTruthy();
  });
});
