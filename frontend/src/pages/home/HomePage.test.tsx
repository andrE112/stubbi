import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { HealthResponse } from '@stubbi/shared';
import { HomePage } from './HomePage.tsx';

afterEach(cleanup);

// Renders HomePage behind a memory router (no real browser history) with a
// stubbed loader standing in for homeLoader, which calls the network. This
// is how a page that reads useLoaderData() is tested without a server.
function renderHomePage(stubbedHealth: HealthResponse | null) {
  const router = createMemoryRouter([
    {
      path: '/',
      element: <HomePage />,
      loader: () => stubbedHealth,
    },
  ]);

  return render(<RouterProvider router={router} />);
}

describe('HomePage', () => {
  it('shows "API healthy" when the API and database are both ok', async () => {
    renderHomePage({ status: 'ok', database: 'ok' });

    expect(await screen.findByText('API healthy')).toBeTruthy();
  });

  it('links to the tickets and to creating one', async () => {
    renderHomePage({ status: 'ok', database: 'ok' });

    expect(
      (await screen.findByRole('link', { name: 'Go to the tickets' })).getAttribute('href'),
    ).toBe('/tickets');
    expect(screen.getByRole('link', { name: 'Create a ticket' }).getAttribute('href')).toBe(
      '/tickets/new',
    );
  });

  it('shows "Database unreachable" when the API responds but the database is down', async () => {
    renderHomePage({ status: 'error', database: 'unreachable' });

    expect(await screen.findByText('Database unreachable')).toBeTruthy();
  });

  it('shows "API unreachable" when the health check could not reach the API', async () => {
    renderHomePage(null);

    expect(await screen.findByText('API unreachable')).toBeTruthy();
  });
});
