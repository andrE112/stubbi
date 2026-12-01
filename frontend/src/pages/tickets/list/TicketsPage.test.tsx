import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import {
  adminUser,
  apiError,
  callsTo,
  requesterUser,
  resetApiStub,
  stubApiAs,
} from '../../../test/stubApi.ts';
import { makeDetail, makeListItem, makeSla, ticketPage } from '../../../test/ticketFixtures.ts';
import { TicketsPage, ticketsLoader } from './TicketsPage.tsx';
import { ticketsAction } from './ticketsAction.ts';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

const categories = () =>
  Response.json([
    { id: 1, name: 'Hardware', isActive: true, team: null },
    { id: 2, name: 'Software', isActive: true, team: null },
  ]);

const printer = makeListItem();
const login = makeListItem({
  id: 13,
  title: 'Cannot log in to the portal',
  status: 'IN_PROGRESS',
  priority: 'URGENT',
  category: { id: 2, name: 'Software' },
  assignees: [
    { id: 3, fullName: 'Sam Support' },
    { id: 1, fullName: 'Ada Admin' },
  ],
});
// Assigned to a whole group: its current members are shown with it.
const vpn = makeListItem({
  id: 14,
  title: 'VPN drops every hour',
  groups: [
    {
      id: 7,
      name: 'Network team',
      isActive: true,
      members: [
        { id: 1, fullName: 'Ada Admin' },
        { id: 4, fullName: 'Bo Builder' },
      ],
    },
  ],
});

// The page behind a memory router with the real loader, so a test follows the same
// path as the real app: loader -> render.
function renderTicketsPage(url = '/tickets') {
  const router = createMemoryRouter(
    [
      { path: '/tickets', element: <TicketsPage />, loader: ticketsLoader, action: ticketsAction },
      { path: '/tickets/:id', element: <p>Detail page</p> },
    ],
    { initialEntries: [url] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('TicketsPage', () => {
  it('lists the tickets with a link to each one', async () => {
    await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer, login, vpn]),
      'GET /api/categories': categories,
    });
    renderTicketsPage();

    const link = await screen.findByRole('link', { name: 'Printer on floor 2 is jammed' });
    expect(link.getAttribute('href')).toBe('/tickets/12');

    const table = within(screen.getByRole('table', { name: 'Tickets' }));
    expect(table.getByText('#13')).toBeTruthy();
    expect(table.getByText('In progress')).toBeTruthy();
    expect(table.getByText('Urgent')).toBeTruthy();
    // The category column (the fifth cell). The title's cell has the same words in its
    // grey line, which CSS shows only when the column is folded away on a narrow screen.
    const loginCells = within(table.getByRole('row', { name: /Cannot log in/ })).getAllByRole(
      'cell',
    );
    expect(loginCells[4]!.textContent).toBe('Software');
    expect(
      Array.from(loginCells[1]!.querySelectorAll(':scope > span > span')).map(
        (piece) => piece.textContent,
      ),
    ).toEqual([
      'Software',
      login.requester.fullName,
      expect.stringMatching(/^Created /),
      expect.stringMatching(/^Updated /),
    ]);
    // The people working on a ticket as avatars, named for screen readers in the order
    // they were assigned.
    expect(table.getByText('Sam Support, Ada Admin')).toBeTruthy();
    // A ticket nobody works on yet says so.
    expect(table.getByText('Unassigned')).toBeTruthy();
    // A group as a chip; its tooltip names the people in it right now.
    expect(table.getByText('Network team').getAttribute('title')).toBe(
      'Network team: Ada Admin, Bo Builder',
    );
    // When it happened, as "… ago" or a date, with the full date and time in `dateTime`.
    const created = table.getAllByRole('cell')[7]!.querySelector('time');
    expect(created?.getAttribute('dateTime')).toBe(printer.createdAt);
    // One heading row plus one row per ticket.
    expect(table.getAllByRole('row')).toHaveLength(4);
  });

  it('shows "My tickets" and no view tabs to a requester', async () => {
    const fetchStub = await stubApiAs(requesterUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    // Even a hand-typed ?assignee=none must not turn into a filter for a requester.
    renderTicketsPage('/tickets?assignee=none');

    expect(await screen.findByRole('heading', { name: 'My tickets' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Ticket views' })).toBeNull();
    expect(callsTo(fetchStub, 'GET', '/api/tickets')[0][0]).toBe('/api/tickets');
  });

  it('offers the view tabs to staff and puts the chosen one into the URL', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    const router = renderTicketsPage();

    const tabs = within(await screen.findByRole('navigation', { name: 'Ticket views' }));
    expect(tabs.getByRole('link', { name: 'All' }).getAttribute('aria-current')).toBe('page');

    fireEvent.click(tabs.getByRole('link', { name: 'Assigned to me' }));
    await waitFor(() => expect(router.state.location.search).toBe('?assignee=me'));
    await waitFor(() =>
      expect(callsTo(fetchStub, 'GET', '/api/tickets').at(-1)?.[0]).toContain('assignee=me'),
    );

    fireEvent.click(tabs.getByRole('link', { name: 'Unassigned' }));
    await waitFor(() => expect(router.state.location.search).toBe('?assignee=none'));
    expect(
      (await screen.findByRole('link', { name: 'Unassigned' })).getAttribute('aria-current'),
    ).toBe('page');
  });

  it("offers my teams' queue, the most urgent first, with Take it on each row", async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
      'POST /api/tickets/12/take': () => Response.json(makeDetail()),
    });
    const router = renderTicketsPage();

    const tabs = within(await screen.findByRole('navigation', { name: 'Ticket views' }));
    fireEvent.click(tabs.getByRole('link', { name: "My teams' queue" }));
    await waitFor(() =>
      expect(router.state.location.search).toBe('?assignee=queue&sort=priority&order=desc'),
    );
    expect(screen.getByText(/no one has taken yet/)).toBeTruthy();

    // Back on All, the queue's sort is gone again.
    fireEvent.click(tabs.getByRole('link', { name: 'All' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    fireEvent.click(tabs.getByRole('link', { name: "My teams' queue" }));
    await waitFor(() =>
      expect(router.state.location.search).toBe('?assignee=queue&sort=priority&order=desc'),
    );

    // Taking a ticket opens it.
    fireEvent.click(
      await screen.findByRole('button', { name: 'Take it: #12 Printer on floor 2 is jammed' }),
    );
    expect(await screen.findByText('Detail page')).toBeTruthy();
    expect(callsTo(fetchStub, 'POST', '/api/tickets/12/take')).toHaveLength(1);
  });

  it('says who was quicker when a ticket was taken already', async () => {
    await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
      'POST /api/tickets/12/take': () =>
        apiError(409, 'CONFLICT', 'This ticket has been taken already: Nina Network.'),
    });
    renderTicketsPage('/tickets?assignee=queue');

    fireEvent.click(
      await screen.findByRole('button', { name: 'Take it: #12 Printer on floor 2 is jammed' }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain('Nina Network');
  });

  it('puts a changed filter into the URL and loads the matching list', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    // Sorted by priority already: applying the filters keeps the sort.
    const router = renderTicketsPage('/tickets?assignee=me&sort=priority&order=asc');

    fireEvent.change(await screen.findByLabelText('Search'), { target: { value: 'printer' } });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'NEW' } });
    fireEvent.change(screen.getByLabelText('Priority'), { target: { value: 'HIGH' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Created from'), { target: { value: '2026-11-01' } });
    // No button to press: every change applies by itself (the search after a short pause).

    // The view tab stays; everything else is added.
    await waitFor(() =>
      expect(router.state.location.search).toBe(
        '?assignee=me&q=printer&status=NEW&priority=HIGH&categoryId=2&createdFrom=2026-11-01&sort=priority&order=asc',
      ),
    );
    await waitFor(() => {
      const url = String(callsTo(fetchStub, 'GET', '/api/tickets').at(-1)?.[0]);
      expect(url).toContain('status=NEW');
      expect(url).toContain('priority=HIGH');
      expect(url).toContain('categoryId=2');
      expect(url).toContain('createdFrom=2026-11-01');
      expect(url).toContain('q=printer');
      expect(url).toContain('sort=priority');
      expect(url).toContain('order=asc');
    });
  });

  it('sorts by a column when its heading is clicked, and turns the order around on a second click', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    // Two pages shown: a new sort starts from the top again.
    const router = renderTicketsPage('/tickets?status=NEW&pages=2');
    const table = await screen.findByRole('table');
    const heading = (name: string) => within(table).getByRole('columnheader', { name });

    // Newest first unless asked otherwise: the Created column shows it.
    expect(heading('Created').getAttribute('aria-sort')).toBe('descending');
    expect(heading('Title').getAttribute('aria-sort')).toBe('none');
    // Every column sorts, the assignees too (by the first name shown).
    expect(heading('Assignees').getAttribute('aria-sort')).toBe('none');

    fireEvent.click(within(heading('Title')).getByRole('button'));
    // The filters stay, the page starts again at 1.
    await waitFor(() =>
      expect(router.state.location.search).toBe('?status=NEW&sort=title&order=asc'),
    );
    await waitFor(() => expect(heading('Title').getAttribute('aria-sort')).toBe('ascending'));

    fireEvent.click(within(heading('Title')).getByRole('button'));
    await waitFor(() =>
      // Descending is what the API does anyway, so the address leaves the order out.
      expect(router.state.location.search).toBe('?status=NEW&sort=title'),
    );
    await waitFor(() =>
      expect(String(callsTo(fetchStub, 'GET', '/api/tickets').at(-1)?.[0])).toBe(
        // Descending is the API's default order, so only the column is sent.
        '/api/tickets?status=NEW&sort=title',
      ),
    );

    // Back to the default: newest first, which the address leaves out.
    fireEvent.click(
      within(await screen.findByRole('columnheader', { name: 'Created' })).getByRole('button'),
    );
    await waitFor(() => expect(router.state.location.search).toBe('?status=NEW&order=asc'));
  });

  it('shows the active tickets for "status=ACTIVE", as the dashboards link to it', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    renderTicketsPage('/tickets?assignee=me&status=ACTIVE');

    await screen.findByText('Printer on floor 2 is jammed');
    // "Active" is a choice of the Status filter, and asks the API for the three statuses
    // that still need work.
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('ACTIVE');
    const asked = new URL(
      String(callsTo(fetchStub, 'GET', '/api/tickets')[0]![0]),
      'http://localhost',
    ).searchParams;
    expect(asked.getAll('status')).toEqual(['NEW', 'IN_PROGRESS', 'WAITING_ON_REQUESTER']);
    expect(asked.get('assignee')).toBe('me');
  });

  it('reads the filters and the page from the URL', async () => {
    await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    renderTicketsPage('/tickets?q=printer&status=IN_PROGRESS&categoryId=2&createdTo=2026-11-03');

    await screen.findByText('Printer on floor 2 is jammed');
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('printer');
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('IN_PROGRESS');
    expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe('2');
    expect((screen.getByLabelText('Created to') as HTMLInputElement).value).toBe('2026-11-03');
  });

  it('ignores values in the URL that make no sense', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    renderTicketsPage(
      '/tickets?status=BOGUS&priority=x&categoryId=abc&createdFrom=2026-02-31&sort=name&page=abc',
    );

    await screen.findByText('Printer on floor 2 is jammed');
    expect(callsTo(fetchStub, 'GET', '/api/tickets')[0][0]).toBe('/api/tickets');
  });

  it('keeps a search or category from the URL within what the API accepts', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    renderTicketsPage(`/tickets?q=${'a'.repeat(150)}&categoryId=3000000000`);

    await screen.findByText('Printer on floor 2 is jammed');
    expect(callsTo(fetchStub, 'GET', '/api/tickets')[0][0]).toBe(
      `/api/tickets?q=${'a'.repeat(100)}`,
    );
  });

  it('sorts a search by relevance until a column heading is clicked, also Created', async () => {
    await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    const router = renderTicketsPage();
    const search = () => router.state.location.search;
    const created = async () => screen.findByRole('columnheader', { name: 'Created' });

    fireEvent.change(await screen.findByLabelText('Search'), { target: { value: 'printer' } });
    // Enter searches at once, without waiting for the pause in typing.
    fireEvent.submit(screen.getByRole('form', { name: 'Filter tickets' }));
    await waitFor(() => expect(search()).toBe('?q=printer&sort=relevance'));
    // No column is the sort now, so no heading claims it.
    await waitFor(async () => expect((await created()).getAttribute('aria-sort')).toBe('none'));

    // Created can be chosen (it is the usual sort, so a click must still leave relevance).
    fireEvent.click(within(await created()).getByRole('button'));
    await waitFor(() => expect(search()).toBe('?q=printer&order=asc'));
    fireEvent.click(within(await created()).getByRole('button'));
    await waitFor(() => expect(search()).toBe('?q=printer'));
    expect((await created()).getAttribute('aria-sort')).toBe('descending');

    // A chosen column stays when the search changes; clearing the search drops relevance.
    fireEvent.click(
      within(screen.getByRole('columnheader', { name: 'Title' })).getByRole('button'),
    );
    await waitFor(() => expect(search()).toBe('?q=printer&sort=title&order=asc'));
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'toner' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Filter tickets' }));
    await waitFor(() => expect(search()).toBe('?q=toner&sort=title&order=asc'));
  });

  it('applies a dropdown at once, and a search after a pause in typing', async () => {
    await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    const router = renderTicketsPage();

    fireEvent.change(await screen.findByLabelText('Priority'), { target: { value: 'URGENT' } });
    await waitFor(() => expect(router.state.location.search).toBe('?priority=URGENT'));

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'scanner' } });
    // Not yet: the person may still be typing.
    expect(router.state.location.search).toBe('?priority=URGENT');
    await waitFor(() =>
      expect(router.state.location.search).toBe('?q=scanner&priority=URGENT&sort=relevance'),
    );
    // The box keeps its focus and text while the list reloads.
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('scanner');
  });

  it('keeps a tab chosen while the search waits for the pause in typing', async () => {
    await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    const router = renderTicketsPage();

    fireEvent.change(await screen.findByLabelText('Search'), { target: { value: 'printer' } });
    fireEvent.click(screen.getByRole('link', { name: 'Unassigned' }));
    await waitFor(() => expect(router.state.location.search).toBe('?assignee=none'));
    // Then the search runs, on the tab now chosen.
    await waitFor(() =>
      expect(router.state.location.search).toBe('?assignee=none&q=printer&sort=relevance'),
    );
  });

  it('drops the relevance sort when the search is cleared', async () => {
    await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    const router = renderTicketsPage('/tickets?q=printer&sort=relevance');
    fireEvent.change(await screen.findByLabelText('Search'), { target: { value: '' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Filter tickets' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('lets staff filter by a deactivated category, and requesters only by active ones', async () => {
    const withInactive = () =>
      Response.json([
        { id: 1, name: 'Hardware', isActive: true, team: null },
        { id: 3, name: 'Printers', isActive: false, team: null },
      ]);
    const staffStub = await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': withInactive,
    });
    renderTicketsPage();

    const select = (await screen.findByLabelText('Category')) as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.text)).toEqual([
      'All categories',
      'Hardware',
      'Printers (inactive)',
    ]);
    expect(callsTo(staffStub, 'GET', '/api/categories')[0][0]).toBe(
      '/api/categories?includeInactive=true',
    );

    cleanup();
    await resetApiStub();
    const requesterStub = await stubApiAs(requesterUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    renderTicketsPage();
    await screen.findByLabelText('Category');
    expect(callsTo(requesterStub, 'GET', '/api/categories')[0][0]).toBe('/api/categories');
  });

  it('keeps text typed into the search box when the list reloads', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer], 45),
      'GET /api/categories': categories,
    });
    const router = renderTicketsPage();

    fireEvent.change(await screen.findByLabelText('Search'), { target: { value: 'half typed' } });
    // Loading more tickets reloads the list, but must not empty the box.
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(router.state.location.search).toBe('?pages=2'));
    // Wait until the list was loaded again, because it is that reload which could wipe the box.
    await waitFor(() => expect(callsTo(fetchStub, 'GET', '/api/tickets')).toHaveLength(2));

    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('half typed');
  });

  it('clears the filters but keeps the view tab', async () => {
    await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    const router = renderTicketsPage('/tickets?assignee=none&q=printer');

    fireEvent.click(await screen.findByRole('button', { name: 'Clear' }));

    await waitFor(() => expect(router.state.location.search).toBe('?assignee=none'));
    await waitFor(() =>
      expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe(''),
    );
  });

  it('shows an empty state', async () => {
    await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([]),
      'GET /api/categories': categories,
    });
    renderTicketsPage();

    expect(await screen.findByText('There are no tickets here yet.')).toBeTruthy();
  });

  it('says so when the filters match nothing', async () => {
    await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([]),
      'GET /api/categories': categories,
    });
    renderTicketsPage('/tickets?q=nothing');

    expect(await screen.findByText('No tickets match these filters.')).toBeTruthy();
  });

  it('has its own empty state for a requester without tickets', async () => {
    await stubApiAs(requesterUser, {
      'GET /api/tickets': () => ticketPage([]),
      'GET /api/categories': categories,
    });
    renderTicketsPage();

    expect(await screen.findByText('You have not created any tickets yet.')).toBeTruthy();
  });

  it('loads more tickets at the end of the list, through the URL', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([printer], 45),
      'GET /api/categories': categories,
    });
    const router = renderTicketsPage();

    expect(await screen.findByText('Showing 1 of 45 tickets')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    // Two pages in the address; the loader asks for both at once.
    await waitFor(() => expect(router.state.location.search).toBe('?pages=2'));
    await waitFor(() =>
      expect(callsTo(fetchStub, 'GET', '/api/tickets').at(-1)![0]).toBe('/api/tickets?pageSize=40'),
    );
  });

  it('marks overdue tickets for staff, and filters for them with "Overdue only"', async () => {
    const late = makeListItem({
      id: 7,
      title: 'Late one',
      sla: makeSla({ responseOverdue: true }),
    });
    const fine = makeListItem({ id: 8, title: 'Fine one', sla: makeSla() });
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/tickets': () => ticketPage([late, fine]),
      'GET /api/categories': categories,
    });
    const router = renderTicketsPage();

    await screen.findByText('Late one');
    const rows = screen.getAllByRole('row');
    const rowOf = (title: string) => rows.find((row) => row.textContent?.includes(title))!;
    const badge = within(rowOf('Late one')).getByText('Overdue');
    expect(badge.getAttribute('title')).toBe('Past the response deadline');
    expect(within(rowOf('Fine one')).queryByText('Overdue')).toBeNull();

    fireEvent.click(screen.getByLabelText('Overdue only'));

    await waitFor(() => expect(router.state.location.search).toContain('overdue=true'));
    await waitFor(() =>
      expect(String(callsTo(fetchStub, 'GET', '/api/tickets').at(-1)?.[0])).toContain(
        'overdue=true',
      ),
    );
    expect((screen.getByLabelText('Overdue only') as HTMLInputElement).checked).toBe(true);
  });

  it('offers requesters no overdue filter, and ignores one in the URL', async () => {
    const fetchStub = await stubApiAs(requesterUser, {
      'GET /api/tickets': () => ticketPage([printer]),
      'GET /api/categories': categories,
    });
    renderTicketsPage('/tickets?overdue=true');

    await screen.findByText('Printer on floor 2 is jammed');
    expect(screen.queryByLabelText('Overdue only')).toBeNull();
    expect(String(callsTo(fetchStub, 'GET', '/api/tickets')[0]![0])).not.toContain('overdue');
  });
});
