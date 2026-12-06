import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from './App';

describe('App shell', () => {
  it('replaces the page loader with the landing page at the root route', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));

    const { container } = render(<App />);

    // The landing page is lazy-loaded, so the loader shows first and must go away.
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading page' })).toBeNull(), {
      timeout: 12000,
    });
    // Real landing content has many links, not an empty shell.
    expect(container.querySelectorAll('a').length).toBeGreaterThan(3);
  }, 20000);
});
