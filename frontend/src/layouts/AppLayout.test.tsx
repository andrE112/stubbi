import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { NotificationList, PublicUser } from '@stubbi/shared';
import { AppLayout } from './AppLayout.tsx';

afterEach(cleanup);

const admin: PublicUser = {
  id: 1,
  email: 'admin@example.com',
  fullName: 'Ada Admin',
  role: 'ADMIN',
  mustChangePassword: false,
};

const support: PublicUser = { ...admin, id: 2, fullName: 'Sam Support', role: 'SUPPORT' };

// The layout with a stubbed root loader standing in for rootLoader, which asks the API.
async function renderLayout(
  user: PublicUser | null,
  notifications: NotificationList | null = null,
) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        id: 'root',
        element: <AppLayout />,
        loader: () => ({ user, notifications }),
        children: [{ index: true, element: <p>Home content</p> }],
      },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  await screen.findByText('Home content');
  return within(screen.getByRole('navigation', { name: 'Main' }));
}

describe('AppLayout navigation', () => {
  it('offers the admin screens to an admin', async () => {
    const nav = await renderLayout(admin);

    expect(nav.getByRole('link', { name: 'Users' }).getAttribute('href')).toBe('/admin/users');
    expect(nav.getByRole('link', { name: 'Categories' }).getAttribute('href')).toBe(
      '/admin/categories',
    );
    expect(nav.getByRole('link', { name: 'Profile' }).getAttribute('href')).toBe('/profile');
  });

  it('hides the admin screens from everybody else, but shows the profile', async () => {
    const nav = await renderLayout(support);

    expect(nav.queryByRole('link', { name: 'Users' })).toBeNull();
    expect(nav.queryByRole('link', { name: 'Categories' })).toBeNull();
    expect(nav.getByRole('link', { name: 'Profile' })).toBeTruthy();
  });

  it('offers the tickets to staff, with the list called "Tickets"', async () => {
    const nav = await renderLayout(support);

    expect(nav.getByRole('link', { name: 'Tickets' }).getAttribute('href')).toBe('/tickets');
    expect(nav.getByRole('link', { name: 'New ticket' }).getAttribute('href')).toBe('/tickets/new');
    expect(nav.queryByRole('link', { name: 'My tickets' })).toBeNull();
  });

  it('offers the groups to Support and Admin, but not to a requester', async () => {
    let nav = await renderLayout(support);
    expect(nav.getByRole('link', { name: 'Groups' }).getAttribute('href')).toBe('/groups');
    cleanup();

    nav = await renderLayout(admin);
    expect(nav.getByRole('link', { name: 'Groups' }).getAttribute('href')).toBe('/groups');
    cleanup();

    nav = await renderLayout({ ...admin, id: 3, role: 'REQUESTER' });
    expect(nav.queryByRole('link', { name: 'Groups' })).toBeNull();
  });

  it('calls the ticket list "My tickets" for a requester', async () => {
    const nav = await renderLayout({ ...admin, id: 3, role: 'REQUESTER' });

    expect(nav.getByRole('link', { name: 'My tickets' }).getAttribute('href')).toBe('/tickets');
    expect(nav.getByRole('link', { name: 'New ticket' })).toBeTruthy();
    expect(nav.queryByRole('link', { name: 'Tickets' })).toBeNull();
  });

  it('shows no profile link when nobody is logged in', async () => {
    const nav = await renderLayout(null);

    expect(nav.getByRole('link', { name: 'Home' })).toBeTruthy();
    expect(nav.queryByRole('link', { name: 'New ticket' })).toBeNull();
    expect(nav.queryByRole('link', { name: 'Profile' })).toBeNull();
  });

  it('offers the theme switch to everyone, also before logging in', async () => {
    await renderLayout(null);
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeTruthy();
    cleanup();

    await renderLayout(admin);
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeTruthy();
  });

  it('shows the notification bell to whoever is logged in, with the unread count', async () => {
    await renderLayout(null);
    expect(screen.queryByRole('button', { name: /^Notifications/ })).toBeNull();
    cleanup();

    // Someone who must first replace a temporary password can't use anything else yet.
    await renderLayout({ ...admin, mustChangePassword: true });
    expect(screen.queryByRole('button', { name: /^Notifications/ })).toBeNull();
    cleanup();

    await renderLayout(admin, { items: [], page: 1, pageSize: 8, total: 3, unreadCount: 3 });
    expect(screen.getByRole('button', { name: 'Notifications, 3 unread' })).toBeTruthy();
  });

  it('shows the app icon next to the name, hidden from screen readers', async () => {
    await renderLayout(null);
    const brand = screen.getByText('Stubbi');
    expect(brand.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('keeps the skip link, the user display and Log out', async () => {
    await renderLayout(admin);

    expect(screen.getByRole('link', { name: 'Skip to main content' })).toBeTruthy();
    expect(screen.getByText('Ada Admin')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeTruthy();
  });
});
