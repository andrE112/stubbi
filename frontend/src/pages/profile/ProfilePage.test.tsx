import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { requesterUser, resetApiStub, stubApiAs } from '../../test/stubApi.ts';
import { ProfilePage, profileLoader } from './ProfilePage.tsx';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

describe('ProfilePage', () => {
  it('shows the name, email and role, and links to the change-password page', async () => {
    await stubApiAs(requesterUser, {});
    const router = createMemoryRouter(
      [{ path: '/profile', element: <ProfilePage />, loader: profileLoader }],
      { initialEntries: ['/profile'] },
    );
    render(<RouterProvider router={router} />);

    expect(await screen.findByText('Rita Requester')).toBeTruthy();
    expect(screen.getByText('rita@example.com')).toBeTruthy();
    expect(screen.getByText('Requester')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Change your password' });
    expect(link.getAttribute('href')).toBe('/change-password');
  });
});
