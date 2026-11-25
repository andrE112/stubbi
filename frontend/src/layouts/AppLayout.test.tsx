import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { NotificationList, PublicUser } from '@stubbi/shared';
import { AppLayout } from './AppLayout.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const admin: PublicUser = {
  id: 1,
  email: 'admin@example.com',
  fullName: 'Ada Admin',
  role: 'ADMIN',
  mustChangePassword: false,
  twoFactorEnabled: true,
  mustSetUpTwoFactor: false,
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
    expect(nav.getByRole('link', { name: 'Reports' }).getAttribute('href')).toBe('/admin/reports');
    expect(nav.getByRole('link', { name: 'Help' }).getAttribute('href')).toBe('/help');
    expect(nav.getByRole('link', { name: 'Profile' }).getAttribute('href')).toBe('/profile');
  });

  it('hides the admin screens from everybody else, but shows the profile', async () => {
    const nav = await renderLayout(support);

    expect(nav.queryByRole('link', { name: 'Users' })).toBeNull();
    expect(nav.queryByRole('link', { name: 'Categories' })).toBeNull();
    expect(nav.queryByRole('link', { name: 'Reports' })).toBeNull();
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

    expect(nav.getByRole('link', { name: 'Dashboard' })).toBeTruthy();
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

  it('lets the skip link move the focus to the main content', async () => {
    await renderLayout(admin);

    const main = screen.getByRole('main');
    expect(screen.getByRole('link', { name: 'Skip to main content' }).getAttribute('href')).toBe(
      `#${main.id}`,
    );
    // -1: focusable by the skip link, but no stop of its own for Tab.
    expect(main.getAttribute('tabindex')).toBe('-1');
  });
});

describe('AppLayout page title', () => {
  it("names the browser tab after the page, from the route's handle", async () => {
    const router = createMemoryRouter(
      [
        {
          path: '/',
          id: 'root',
          element: <AppLayout />,
          loader: () => ({ user: admin, notifications: null }),
          children: [
            { index: true, element: <p>Home content</p>, handle: { title: 'Dashboard' } },
            { path: 'tickets', element: <p>Ticket list</p>, handle: { title: 'Tickets' } },
            { path: 'plain', element: <p>No title</p> },
            {
              // A title built from the page's loader data, like a ticket's.
              path: 'thing',
              element: <p>One thing</p>,
              loader: () => ({ name: 'Printer jams' }),
              handle: { title: (data: unknown) => `#7 ${(data as { name: string }).name}` },
            },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );
    render(<RouterProvider router={router} />);
    await screen.findByText('Home content');
    // The layout sets the title in an effect, which can run a moment after the page shows.
    await waitFor(() => expect(document.title).toBe('Dashboard · Stubbi'));

    await router.navigate('/tickets');
    await screen.findByText('Ticket list');
    await waitFor(() => expect(document.title).toBe('Tickets · Stubbi'));

    await router.navigate('/plain');
    await screen.findByText('No title');
    await waitFor(() => expect(document.title).toBe('Stubbi'));

    await router.navigate('/thing');
    await screen.findByText('One thing');
    await waitFor(() => expect(document.title).toBe('#7 Printer jams · Stubbi'));
  });
});

describe('AppLayout live updates', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** A live stream that delivers this text and then stays open, as the real one does. */
  function stubStream(text: string) {
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start: (controller) => controller.enqueue(new TextEncoder().encode(text)),
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  /** The layout around a ticket page whose loader counts how often it ran. */
  async function renderCounting(user: PublicUser | null, path = '/tickets/42') {
    const pageLoader = vi.fn(() => null);
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <AppLayout />,
          loader: () => ({ user, notifications: null }),
          children: [{ path: 'tickets/:id', element: <p>Ticket content</p>, loader: pageLoader }],
        },
      ],
      { initialEntries: [path] },
    );
    render(<RouterProvider router={router} />);
    await screen.findByText('Ticket content');
    return pageLoader;
  }

  const changed = (ticketId: number) =>
    `: connected\n\nevent: ticket.changed\ndata: {"ticketId":${ticketId}}\n\n`;

  /** Lets a reload that is on its way happen (events are collected for 300 ms first). */
  const afterTheWait = () => new Promise((resolve) => setTimeout(resolve, 500));

  it('loads the page again when the server says its ticket changed', async () => {
    const fetchMock = stubStream(changed(42));
    const pageLoader = await renderCounting(support);

    // Once for showing the page, once more for the event.
    await waitFor(() => expect(pageLoader).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls.map(([input]) => input)).toEqual(['/api/notifications/stream']);
  });

  it('loads it once for several events that arrive together', async () => {
    stubStream(`${changed(42)}event: notification\ndata: {"ticketId":42}\n\n`);
    const pageLoader = await renderCounting(support);

    await afterTheWait();
    expect(pageLoader).toHaveBeenCalledTimes(2);
  });

  it('leaves the page alone when another ticket changed, but not for a notification', async () => {
    stubStream(changed(7));
    const pageLoader = await renderCounting(support);
    await afterTheWait();
    expect(pageLoader).toHaveBeenCalledTimes(1);
    cleanup();

    // A notification concerns every page: the bell is in the header.
    stubStream(': connected\n\nevent: notification\ndata: {"ticketId":7}\n\n');
    const again = await renderCounting(support);
    await waitFor(() => expect(again).toHaveBeenCalledTimes(2));
  });

  it('does not listen when nobody is logged in, or a password must still be replaced', async () => {
    const fetchMock = stubStream(': connected\n\n');

    await renderCounting(null);
    cleanup();
    await renderCounting({ ...support, mustChangePassword: true });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('only listens while the tab is visible, and catches up when it is shown again', async () => {
    // jsdom has no real tabs: `document.hidden` is told what to answer.
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const fetchMock = stubStream(': connected\n\n');
    const pageLoader = await renderCounting(support);
    expect(fetchMock).not.toHaveBeenCalled();

    // The person switches to this tab: it connects and loads its data once.
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(pageLoader).toHaveBeenCalledTimes(2));

    // And away again: the stream is hung up (its request is aborted).
    const signal = fetchMock.mock.calls[0]![1]!.signal!;
    expect(signal.aborted).toBe(false);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(signal.aborted).toBe(true);
  });
});
