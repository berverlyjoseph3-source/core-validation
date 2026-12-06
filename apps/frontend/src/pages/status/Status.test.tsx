import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StatusPage from './Status';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('StatusPage', () => {
  it('shows the API details when /health answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 'healthy',
          timestamp: '2026-01-01T00:00:00Z',
          uptimeSeconds: 42,
          environment: 'test',
          services: { database: 'connected' },
        }),
      }),
    );

    render(<StatusPage />);

    await waitFor(() => expect(screen.getByText('healthy')).toBeTruthy());
    expect(screen.getByText('connected')).toBeTruthy();
  });

  it('shows an error when the API cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));

    render(<StatusPage />);

    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByRole('alert').textContent).toContain('Failed to fetch');
  });
});
