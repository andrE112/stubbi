import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from './router.tsx';
import { apiError, requesterUser, resetApiStub, stubApiAs } from './test/stubApi.ts';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

describe('errors on a page', () => {
  it('show inside the layout, so the navigation and the account menu stay on screen', async () => {
    await stubApiAs(requesterUser, {
      'GET /api/tickets/999': () => apiError(404, 'NOT_FOUND', 'Ticket not found.'),
    });
    const router = createMemoryRouter(routes, { initialEntries: ['/tickets/999'] });
    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeTruthy();
    expect(screen.getByText('Ticket not found.')).toBeTruthy();
    // The account menu holds "Log out".
    expect(screen.getByRole('button', { name: /^Account:/ })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
  });
});
