import { afterEach, describe, expect, it } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import type { Notification, NotificationList } from '@stubbi/shared';
import { NotificationBell } from './NotificationBell.tsx';

afterEach(cleanup);

function notification(id: number, isRead: boolean, message: string): Notification {
  return {
    id,
    type: 'COMMENT',
    message,
    ticketId: 40 + id,
    isRead,
    createdAt: new Date(Date.now() - id * 60 * 60 * 1000).toISOString(),
  };
}

const two: NotificationList = {
  items: [
    notification(1, false, 'Sam Support replied on #41 Printer broken'),
    notification(2, true, 'Sam Support resolved #42 No sound'),
  ],
  page: 1,
  pageSize: 8,
  total: 2,
  unreadCount: 1,
};

/**
 * The bell above a few stand-in pages. What the bell sends to the /notifications action
 * is collected in the returned list.
 */
function renderBell(notifications: NotificationList | null) {
  const sent: Record<string, string>[] = [];
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <>
            <NotificationBell notifications={notifications} />
            <p>Somewhere else on the page</p>
            <Outlet />
          </>
        ),
        children: [
          { index: true, element: <p>Home page</p> },
          {
            path: 'notifications',
            element: <p>All notifications page</p>,
            action: async ({ request }) => {
              const form = await request.formData();
              sent.push(Object.fromEntries(form) as Record<string, string>);
              return { ok: true };
            },
          },
          { path: 'tickets/:id', element: <p>Ticket page</p> },
        ],
      },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  return sent;
}

function bell() {
  return screen.getByRole('button', { name: /^Notifications/ });
}

describe('NotificationBell', () => {
  it('shows the unread count on the button and in its name', () => {
    renderBell(two);
    expect(bell().getAttribute('aria-label')).toBe('Notifications, 1 unread');
    expect(bell().textContent).toBe('1');
    expect(bell().getAttribute('aria-expanded')).toBe('false');
  });

  it('shows no number when everything is read, and "99+" for a great many', () => {
    renderBell({ ...two, unreadCount: 0 });
    expect(bell().getAttribute('aria-label')).toBe('Notifications');
    expect(bell().textContent).toBe('');
    cleanup();

    renderBell({ ...two, unreadCount: 250 });
    expect(bell().textContent).toBe('99+');
  });

  it('opens a panel with the newest notifications, each a link to its ticket', () => {
    renderBell(two);
    fireEvent.click(bell());

    expect(bell().getAttribute('aria-expanded')).toBe('true');
    const panel = within(screen.getByRole('region', { name: 'Notifications' }));
    const links = panel.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/tickets/41',
      '/tickets/42',
      '/notifications',
    ]);
    // The unread one says so for screen readers; the read one doesn't.
    expect(links[0]!.textContent).toMatch(/^Unread: Sam Support replied on #41 Printer broken/);
    expect(links[1]!.textContent).toMatch(/^Sam Support resolved #42 No sound/);
  });

  it('opening an unread notification marks it as read, goes to the ticket and closes the panel', async () => {
    const sent = renderBell(two);
    fireEvent.click(bell());
    fireEvent.click(screen.getByRole('link', { name: /Printer broken/ }));

    expect(await screen.findByText('Ticket page')).toBeTruthy();
    await waitFor(() => expect(sent).toEqual([{ intent: 'read', id: '1' }]));
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
  });

  it('opening one that is already read sends nothing', async () => {
    const sent = renderBell(two);
    fireEvent.click(bell());
    fireEvent.click(screen.getByRole('link', { name: /No sound/ }));

    expect(await screen.findByText('Ticket page')).toBeTruthy();
    expect(sent).toEqual([]);
  });

  it('"Mark all as read" asks for exactly that, and is only offered while something is unread', async () => {
    const sent = renderBell(two);
    fireEvent.click(bell());
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(sent).toEqual([{ intent: 'read-all' }]));
    cleanup();

    renderBell({ ...two, unreadCount: 0 });
    fireEvent.click(bell());
    expect(screen.queryByRole('button', { name: 'Mark all as read' })).toBeNull();
  });

  it('closes with Escape (focus back on the bell) and with a click elsewhere', () => {
    renderBell(two);
    fireEvent.click(bell());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
    expect(document.activeElement).toBe(bell());

    fireEvent.click(bell());
    // A click inside the panel keeps it open...
    fireEvent.pointerDown(screen.getByRole('heading', { name: 'Notifications' }));
    expect(screen.getByRole('region', { name: 'Notifications' })).toBeTruthy();
    // ...one anywhere else closes it.
    fireEvent.pointerDown(screen.getByText('Somewhere else on the page'));
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
  });

  it('says so when there is nothing yet, or when loading failed', () => {
    renderBell({ items: [], page: 1, pageSize: 8, total: 0, unreadCount: 0 });
    fireEvent.click(bell());
    expect(screen.getByText('No notifications yet.')).toBeTruthy();
    cleanup();

    renderBell(null);
    fireEvent.click(bell());
    expect(screen.getByText('Your notifications could not be loaded.')).toBeTruthy();
  });
  it('announces a new notification politely, from a live region that is always there', () => {
    // A stand-in for the layout: the unread count changes as live updates arrive.
    function Host() {
      const [unread, setUnread] = useState(1);
      return (
        <>
          <button type="button" onClick={() => setUnread((count) => count + 1)}>
            One more
          </button>
          <button type="button" onClick={() => setUnread(0)}>
            All read
          </button>
          <NotificationBell notifications={{ ...two, unreadCount: unread }} />
        </>
      );
    }
    const router = createMemoryRouter([{ path: '/', element: <Host /> }]);
    render(<RouterProvider router={router} />);

    // Present, but quiet, from the start: nothing new has arrived yet.
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'One more' }));
    expect(status.textContent).toBe('New notification. You have 2 unread notifications.');

    // Reading them empties it, so the next one is announced again.
    fireEvent.click(screen.getByRole('button', { name: 'All read' }));
    expect(status.textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'One more' }));
    expect(status.textContent).toBe('New notification. You have 1 unread notification.');
  });
});
