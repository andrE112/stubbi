import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { PublicUser, ReportOverview } from '@stubbi/shared';
import { AuthProvider } from '../../auth/AuthContext.tsx';
import {
  adminUser,
  apiError,
  callsTo,
  requesterUser,
  resetApiStub,
  stubApiAs,
} from '../../test/stubApi.ts';
import type { StubbedEndpoints, StubbedRequest } from '../../test/stubApi.ts';
import { makeListItem, ticketPage } from '../../test/ticketFixtures.ts';
import { HomePage, homeLoader } from './HomePage.tsx';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

const supportUser: PublicUser = {
  id: 3,
  email: 'sam@example.com',
  fullName: 'Sam Support',
  role: 'SUPPORT',
  mustChangePassword: false,
  twoFactorEnabled: true,
  mustSetUpTwoFactor: false,
};

const healthy = () => Response.json({ status: 'ok', database: 'ok' });

const overview: ReportOverview = {
  byStatus: { NEW: 4, IN_PROGRESS: 3, WAITING_ON_REQUESTER: 1, RESOLVED: 2, CLOSED: 20 },
  activeByPriority: { LOW: 1, MEDIUM: 4, HIGH: 2, URGENT: 1 },
  activeByCategory: [
    { category: { id: 1, name: 'Hardware' }, count: 5 },
    { category: { id: 2, name: 'Software' }, count: 3 },
  ],
  workload: [
    { user: { id: 3, fullName: 'Sam Support' }, active: 6 },
    { user: { id: 4, fullName: 'Sue Support' }, active: 0 },
  ],
  unassigned: 2,
  withoutActivePerson: 0,
  overdue: { total: 3, response: 1, resolution: 2 },
};

/** The dashboard as `user` sees it. The page is given the user as the layout would. */
async function renderDashboard(user: PublicUser, endpoints: StubbedEndpoints) {
  const fetchStub = await stubApiAs(user, { 'GET /api/health': healthy, ...endpoints });
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <AuthProvider initialUser={user}>
            <HomePage />
          </AuthProvider>
        ),
        loader: homeLoader,
      },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  await screen.findByRole('heading', { name: 'Dashboard' });
  return fetchStub;
}

/** A stat tile's value, found by its label. */
function tile(label: string) {
  const term = screen.getAllByText(label).find((element) => element.tagName === 'DT');
  return term?.nextElementSibling?.textContent;
}

/** A short list's card, found by its heading ("Assigned to me (7)"). */
function card(name: RegExp) {
  return within(screen.getByRole('region', { name }));
}

describe('HomePage for a requester', () => {
  // Answers each of the page's three ticket lists by what it asks for.
  function ritasTickets({ url }: StubbedRequest) {
    const statuses = url.searchParams.getAll('status');
    if (statuses.length === 4) return ticketPage([makeListItem()], 3);
    if (statuses[0] === 'WAITING_ON_REQUESTER') {
      return ticketPage([
        makeListItem({ id: 7, title: 'Which printer is it?', status: 'WAITING_ON_REQUESTER' }),
      ]);
    }
    return ticketPage(
      [makeListItem({ id: 9, title: 'No sound' }), makeListItem({ id: 7, title: 'Which printer' })],
      6,
    );
  }

  it('shows what is open and what waits for them, each ticket a link', async () => {
    const fetchStub = await renderDashboard(requesterUser, { 'GET /api/tickets': ritasTickets });

    expect(tile('Open tickets')).toBe('3');
    expect(tile('Waiting on you')).toBe('1');

    const waiting = card(/^Waiting on you/);
    expect(
      waiting.getByRole('link', { name: '#7 Which printer is it?' }).getAttribute('href'),
    ).toBe('/tickets/7');
    // Everything fits: no "Show all".
    expect(waiting.queryByRole('link', { name: /Show all/ })).toBeNull();

    const recent = card(/^Recently updated/);
    expect(recent.getAllByRole('listitem')).toHaveLength(2);
    expect(recent.getByRole('link', { name: 'Show all 6' }).getAttribute('href')).toBe(
      '/tickets?sort=updatedAt&order=desc',
    );

    expect(screen.getByRole('link', { name: 'Create a ticket' }).getAttribute('href')).toBe(
      '/tickets/new',
    );
    // A requester's dashboard asks for no overview and shows none.
    expect(callsTo(fetchStub, 'GET', '/api/reports/overview')).toHaveLength(0);
    expect(screen.queryByRole('heading', { name: 'All tickets now' })).toBeNull();
  });

  it('says so when there is nothing', async () => {
    await renderDashboard(requesterUser, { 'GET /api/tickets': () => ticketPage([]) });

    expect(tile('Waiting on you')).toBe('0');
    expect(screen.getByText('Nothing is waiting for your answer.')).toBeTruthy();
    expect(screen.getByText('You have no tickets yet.')).toBeTruthy();
  });
});

describe('HomePage for Support', () => {
  function staffTickets({ url }: StubbedRequest) {
    if (url.searchParams.get('overdue') === 'true') return ticketPage([makeListItem()], 3);
    const assignee = url.searchParams.get('assignee');
    if (assignee === 'me') {
      return ticketPage([makeListItem({ id: 5, title: 'Server down', priority: 'URGENT' })], 7);
    }
    if (assignee === 'none') return ticketPage([makeListItem({ id: 8, title: 'New laptop' })], 2);
    if (assignee === 'queue') {
      return ticketPage([makeListItem({ id: 9, title: 'Wi-Fi drops', priority: 'HIGH' })], 4);
    }
    return ticketPage([makeListItem({ id: 1, title: 'Oldest one' })], 12);
  }

  it("shows their work: assigned, their teams' queue, unassigned and the oldest active tickets", async () => {
    const fetchStub = await renderDashboard(supportUser, { 'GET /api/tickets': staffTickets });

    expect(tile('Assigned to me')).toBe('7');
    expect(tile('Unassigned')).toBe('2');
    expect(tile("My teams' queue")).toBe('4');
    expect(tile('Active tickets')).toBe('12');
    // Past an SLA deadline: highlighted, and a link to exactly those tickets.
    expect(tile('Overdue')).toMatch(/^3/);
    expect(
      screen
        .getByRole('link', { name: 'past a response or resolution deadline' })
        .getAttribute('href'),
    ).toBe('/tickets?overdue=true');

    const assigned = card(/^Assigned to me/);
    expect(assigned.getByRole('link', { name: '#5 Server down' })).toBeTruthy();
    expect(assigned.getByText('Urgent')).toBeTruthy();
    // "Show all" opens the ticket list with the same filter the number was counted with.
    expect(assigned.getByRole('link', { name: 'Show all 7' }).getAttribute('href')).toBe(
      '/tickets?assignee=me&status=ACTIVE',
    );
    expect(
      card(/^Unassigned/)
        .getByRole('link', { name: 'Show all 2' })
        .getAttribute('href'),
    ).toBe('/tickets?assignee=none&status=ACTIVE');
    expect(
      card(/^Oldest active tickets/)
        .getByRole('link', { name: 'Show all 12' })
        .getAttribute('href'),
    ).toBe('/tickets?status=ACTIVE&sort=createdAt&order=asc');
    expect(card(/^Unassigned/).getByRole('link', { name: '#8 New laptop' })).toBeTruthy();
    // My teams' queue (F-24): the most urgent first, and "Show all" opens the queue view.
    const queue = card(/^My teams' queue/);
    expect(queue.getByRole('link', { name: '#9 Wi-Fi drops' })).toBeTruthy();
    expect(queue.getByRole('link', { name: 'Show all 4' }).getAttribute('href')).toBe(
      '/tickets?assignee=queue&sort=priority&order=desc',
    );
    expect(
      card(/^Oldest active tickets/).getByRole('link', { name: '#1 Oldest one' }),
    ).toBeTruthy();

    // Every short list asks for active tickets only, a handful at a time. (The overdue
    // count is active by its nature, and only needs the total.)
    const lists = callsTo(fetchStub, 'GET', '/api/tickets')
      .map(([input]) => new URL(input, 'http://localhost').searchParams)
      .filter((params) => params.get('overdue') !== 'true');
    expect(lists).toHaveLength(4);
    for (const params of lists) {
      expect(params.getAll('status')).toEqual(['NEW', 'IN_PROGRESS', 'WAITING_ON_REQUESTER']);
      expect(params.get('pageSize')).toBe('5');
    }
    // The overview of all tickets is for admins.
    expect(callsTo(fetchStub, 'GET', '/api/reports/overview')).toHaveLength(0);
    expect(screen.queryByRole('heading', { name: 'All tickets now' })).toBeNull();
  });
});

describe('HomePage for an admin', () => {
  it('adds the overview of all tickets, with every number printed', async () => {
    await renderDashboard(adminUser, {
      'GET /api/tickets': () => ticketPage([]),
      'GET /api/reports/overview': () => Response.json(overview),
    });

    expect(screen.getByRole('heading', { name: 'All tickets now' })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Reports over time and export' }).getAttribute('href'),
    ).toBe('/admin/reports');

    const rows = (title: string) =>
      within(screen.getByRole('figure', { name: title }))
        .getAllByRole('listitem')
        .map((row) => row.textContent);
    // The closed tickets are a growing total: a line of text, not a bar among the others.
    expect(rows('Open tickets by status')).toEqual([
      'New4',
      'In progress3',
      'Waiting on requester1',
      'Resolved2',
    ]);
    expect(screen.getByText('Closed so far: 20')).toBeTruthy();
    // The most urgent first.
    expect(rows('Active tickets by priority')).toEqual(['Urgent1', 'High2', 'Medium4', 'Low1']);
    expect(rows('Active tickets by category')).toEqual(['Hardware5', 'Software3']);
    expect(rows('Active tickets per person')).toEqual([
      'Sam Support6',
      'Sue Support0',
      'Not assigned to anyone2',
    ]);
    // For an admin a person's name opens their profile.
    expect(screen.getByRole('link', { name: 'Sam Support' }).getAttribute('href')).toBe('/users/3');
  });
});

describe('HomePage Overdue tile', () => {
  it('splits it by deadline for an admin, from the overview', async () => {
    await renderDashboard(adminUser, {
      'GET /api/tickets': ({ url }) =>
        url.searchParams.get('overdue') === 'true'
          ? ticketPage([makeListItem()], 3)
          : ticketPage([]),
      'GET /api/reports/overview': () => Response.json(overview),
    });

    expect(
      screen.getByRole('link', {
        name: '1 past the response deadline, 2 past the resolution deadline',
      }),
    ).toBeTruthy();
  });

  it('is left out when its count could not be loaded, and the rest still shows', async () => {
    await renderDashboard(supportUser, {
      'GET /api/tickets': ({ url }) =>
        url.searchParams.get('overdue') === 'true'
          ? apiError(500, 'INTERNAL_ERROR', 'Boom.')
          : ticketPage([makeListItem({ id: 5, title: 'Server down' })]),
    });

    expect(card(/^Assigned to me/).getByRole('link', { name: '#5 Server down' })).toBeTruthy();
    expect(screen.queryByText('Overdue', { selector: 'dt' })).toBeNull();
  });
});

describe('HomePage for an admin when something is off', () => {
  it('names the tickets that are assigned to nobody active, only when there are any', async () => {
    await renderDashboard(adminUser, {
      'GET /api/tickets': () => ticketPage([]),
      'GET /api/reports/overview': () => Response.json({ ...overview, withoutActivePerson: 3 }),
    });

    const perPerson = within(screen.getByRole('figure', { name: 'Active tickets per person' }));
    expect(perPerson.getAllByRole('listitem').at(-1)!.textContent).toBe(
      'Assigned, but to nobody active3',
    );
  });

  it('still shows the dashboard when the overview could not be loaded', async () => {
    await renderDashboard(adminUser, {
      'GET /api/tickets': () => ticketPage([makeListItem({ id: 5, title: 'Server down' })]),
      'GET /api/reports/overview': () => apiError(500, 'INTERNAL_ERROR', 'Boom.'),
    });

    expect(card(/^Assigned to me/).getByRole('link', { name: '#5 Server down' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/overview .* could not be loaded/);
    expect(screen.queryByRole('heading', { name: 'All tickets now' })).toBeNull();
  });
});

describe('HomePage system status', () => {
  const noTickets = { 'GET /api/tickets': () => ticketPage([]) };

  it('shows "API healthy" when the API and database are both ok', async () => {
    await renderDashboard(requesterUser, noTickets);
    expect(screen.getByText('API healthy')).toBeTruthy();
  });

  it('shows "Database unreachable" when the API responds but the database is down', async () => {
    await renderDashboard(requesterUser, {
      ...noTickets,
      'GET /api/health': () =>
        Response.json({ status: 'error', database: 'unreachable' }, { status: 503 }),
    });
    expect(screen.getByText('Database unreachable')).toBeTruthy();
  });

  it('shows "API unreachable" when the health check got no usable answer', async () => {
    await renderDashboard(requesterUser, {
      ...noTickets,
      'GET /api/health': () => apiError(502, 'INTERNAL_ERROR', 'Bad gateway.'),
    });
    expect(screen.getByText('API unreachable')).toBeTruthy();
  });
});
