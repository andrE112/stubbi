import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Notification, NotificationList } from '@stubbi/shared';
import { apiError, callsTo, requesterUser, resetApiStub, stubApiAs } from '../../test/stubApi.ts';
import {
  NotificationsPage,
  notificationsAction,
  notificationsLoader,
} from './NotificationsPage.tsx';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

function notification(id: number, isRead: boolean): Notification {
  return {
    id,
    type: 'COMMENT',
    message: `Sam Support replied on #${40 + id} Printer ${id}`,
    ticketId: 40 + id,
    isRead,
    createdAt: new Date(Date.now() - id * 60 * 1000).toISOString(),
  };
}

function list(overrides: Partial<NotificationList> = {}): NotificationList {
  return {
    items: [notification(1, false), notification(2, true)],
    page: 1,
    pageSize: 20,
    total: 2,
    unreadCount: 1,
    ...overrides,
  };
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/notifications',
        element: <NotificationsPage />,
        loader: notificationsLoader,
        action: notificationsAction,
      },
      { path: '/tickets/:id', element: <p>Ticket page</p> },
      { path: '/login', element: <p>Login page</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
}

describe('NotificationsPage', () => {
  it('lists the notifications as links to their tickets, with the unread count', async () => {
    await stubApiAs(requesterUser, { 'GET /api/notifications': () => Response.json(list()) });
    renderAt('/notifications');

    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeTruthy();
    expect(screen.getByText('1 unread')).toBeTruthy();
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/tickets/41', '/tickets/42']);
    expect(links[0]!.textContent).toMatch(/^Unread: Sam Support replied on #41 Printer 1/);
  });

  it('shows as many pages as the address says, and loads more at the end', async () => {
    const fetchStub = await stubApiAs(requesterUser, {
      'GET /api/notifications': () => Response.json(list({ total: 45 })),
    });
    renderAt('/notifications?pages=2');

    expect(await screen.findByText('Showing 2 of 45 notifications')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(callsTo(fetchStub, 'GET', '/api/notifications')).toHaveLength(2));

    // Two pages of 20, then three, each asked for at once from the start.
    const asked = callsTo(fetchStub, 'GET', '/api/notifications').map(([input]) => {
      const params = new URL(input, 'http://localhost').searchParams;
      return `${params.get('page')}/${params.get('pageSize')}`;
    });
    expect(asked).toEqual(['1/40', '1/60']);
  });

  it('"Mark all as read" tells the API and shows the list again', async () => {
    let unreadCount = 1;
    const fetchStub = await stubApiAs(requesterUser, {
      'GET /api/notifications': () =>
        Response.json(
          list({ unreadCount, items: [notification(1, unreadCount === 0), notification(2, true)] }),
        ),
      'POST /api/notifications/read-all': () => {
        unreadCount = 0;
        return new Response(null, { status: 204 });
      },
    });
    renderAt('/notifications');

    fireEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }));

    expect(await screen.findByText('You have read everything.')).toBeTruthy();
    expect(callsTo(fetchStub, 'POST', '/api/notifications/read-all')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Mark all as read' })).toBeNull();
  });

  it('says so when marking as read failed', async () => {
    await stubApiAs(requesterUser, {
      'GET /api/notifications': () => Response.json(list()),
      'POST /api/notifications/read-all': () => apiError(500, 'INTERNAL_ERROR', 'Boom.'),
    });
    renderAt('/notifications');

    fireEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be marked/);
  });

  it('opening an unread notification marks that one as read', async () => {
    const fetchStub = await stubApiAs(requesterUser, {
      'GET /api/notifications': () => Response.json(list()),
      'POST /api/notifications/1/read': () => new Response(null, { status: 204 }),
    });
    renderAt('/notifications');

    fireEvent.click(await screen.findByRole('link', { name: /Printer 1/ }));

    expect(await screen.findByText('Ticket page')).toBeTruthy();
    await waitFor(() =>
      expect(callsTo(fetchStub, 'POST', '/api/notifications/1/read')).toHaveLength(1),
    );
  });

  it('explains an empty list', async () => {
    await stubApiAs(requesterUser, {
      'GET /api/notifications': () => Response.json(list({ items: [], total: 0, unreadCount: 0 })),
    });
    renderAt('/notifications');

    expect(await screen.findByText(/You have no notifications yet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });
});
