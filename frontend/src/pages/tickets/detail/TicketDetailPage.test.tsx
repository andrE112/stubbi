import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { TicketActions, TicketDetail } from '@stubbi/shared';
import {
  adminUser,
  apiError,
  bodyOf,
  callsTo,
  requesterUser,
  resetApiStub,
} from '../../../test/stubApi.ts';
import { makeDetail, makeSla, noActions, stubTicketApiAs } from '../../../test/ticketFixtures.ts';
import { TicketDetailPage, ticketLoader } from './TicketDetailPage.tsx';
import { ticketAction } from './ticketAction.ts';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

const categories = () =>
  Response.json([
    { id: 1, name: 'Hardware', isActive: true, team: null },
    { id: 2, name: 'Software', isActive: true, team: null },
  ]);

const assigneeOptions = () =>
  Response.json([
    { id: 1, fullName: 'Ada Admin', role: 'ADMIN' },
    { id: 3, fullName: 'Sam Support', role: 'SUPPORT' },
  ]);

// What a Support person may do with a ticket that is in progress.
const staffActions: TicketActions = {
  canEditText: true,
  canEditPriorityAndCategory: true,
  canAssign: true,
  canDelete: false,
  canComment: true,
  canAddInternalNote: true,
  canAttachToTicket: true,
  canRate: false,
  canTake: false,
  transitions: [
    { to: 'WAITING_ON_REQUESTER', commentRequired: true, closeReasonRequired: false },
    { to: 'RESOLVED', commentRequired: true, closeReasonRequired: false },
    { to: 'CLOSED', commentRequired: false, closeReasonRequired: true },
  ],
};

function ticketWith(actions: TicketActions, overrides: Partial<TicketDetail> = {}) {
  return makeDetail({ status: 'IN_PROGRESS', actions, ...overrides });
}

// The page behind a memory router with the real loader and action, so a test follows
// the same path as the real app: loader -> render -> action -> loader again.
function renderTicketPage(id = 12) {
  const router = createMemoryRouter(
    [
      {
        path: '/tickets/:id',
        element: <TicketDetailPage />,
        loader: ticketLoader,
        action: ticketAction,
      },
      { path: '/tickets', element: <p>Ticket list</p> },
    ],
    { initialEntries: [`/tickets/${id}`] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

// The buttons in the row of ticket actions (not the ones inside dialogs or forms), by their
// text, or by their label for the "…" button that shows only an icon.
function actionButtons() {
  const group = screen.getByRole('group', { name: 'Ticket actions' });
  return within(group)
    .getAllByRole('button')
    .map((button) => button.textContent || button.getAttribute('aria-label'));
}

/** Opens the "…" menu and clicks one of the actions in it. */
async function chooseMoreAction(name: string) {
  fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('button', { name }));
}

/** The texts of the ticket's details (requester, assignees, …), each value as a whole. */
function detailValues() {
  const details = document.querySelector('dl') as HTMLElement;
  return [...details.querySelectorAll('dd')].map((value) => value.textContent);
}

describe('TicketDetailPage', () => {
  it('shows the ticket: heading, status, fields and description', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () =>
        Response.json(
          ticketWith(noActions, {
            assignees: [
              { id: 3, fullName: 'Sam Support' },
              { id: 1, fullName: 'Ada Admin' },
            ],
            priority: 'URGENT',
          }),
        ),
    });
    renderTicketPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: '#12 Printer on floor 2 is jammed' }),
    ).toBeTruthy();
    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0);
    const fields = within(document.querySelector('dl') as HTMLElement);
    // Rita is both the requester and the person who created the ticket.
    expect(fields.getAllByText('Rita Requester')).toHaveLength(2);
    // Everyone assigned, in the order they were assigned.
    // (Each name is its own element, so the whole value's text is compared.)
    expect(detailValues()).toContain('Sam Support, Ada Admin');
    expect(fields.getByText('Hardware')).toBeTruthy();
    expect(fields.getByText('Urgent')).toBeTruthy();
    expect(screen.getByText(/The paper is stuck\./)).toBeTruthy();
  });

  it('shows Support the SLA deadlines and where they stand', async () => {
    await stubTicketApiAs(adminUser, {
      'GET /api/tickets/12': () =>
        Response.json(
          ticketWith(noActions, {
            // Answered in time; the resolution deadline has passed while still open.
            sla: makeSla({
              responseDueAt: '2026-11-02T10:00:00.000Z',
              firstRespondedAt: '2026-11-02T09:30:00.000Z',
              resolutionDueAt: '2026-11-03T09:00:00.000Z',
              resolutionOverdue: true,
            }),
          }),
        ),
    });
    renderTicketPage();

    await screen.findByRole('heading', { level: 1 });
    const fields = within(document.querySelector('dl') as HTMLElement);
    const valueOf = (term: string) =>
      fields.getByText(term, { selector: 'dt' }).nextElementSibling?.textContent;
    expect(valueOf('Response due')).toMatch(/Met$/);
    expect(valueOf('Resolution due')).toMatch(/Overdue$/);
  });

  it('shows a requester no deadlines', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(noActions)),
    });
    renderTicketPage();

    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText('Response due')).toBeNull();
    expect(screen.queryByText('Resolution due')).toBeNull();
  });

  it('shows no buttons, and fetches no dropdown data, when the API allows nothing', async () => {
    const fetchStub = await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(noActions)),
    });
    renderTicketPage();

    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByRole('form', { name: 'Assign ticket' })).toBeNull();
    expect(callsTo(fetchStub, 'GET', '/api/users/options')).toHaveLength(0);
    expect(callsTo(fetchStub, 'GET', '/api/categories')).toHaveLength(0);
    // The groups are loaded for everyone, requesters too: they can be @-mentioned.
    expect(callsTo(fetchStub, 'GET', '/api/groups/options')).toHaveLength(1);
  });

  it('offers exactly the transitions the API lists, worded for the change', async () => {
    await stubTicketApiAs(adminUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(staffActions)),
      'GET /api/users/options': assigneeOptions,
      'GET /api/categories': categories,
    });
    renderTicketPage();

    await screen.findByRole('heading', { level: 1 });
    // Closing without a solution waits in the "…" menu.
    expect(actionButtons()).toEqual(['Edit ticket', 'Ask requester', 'Resolve', 'More actions']);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('button', { name: 'Close as…' })).toBeTruthy();
  });

  it('offers Take it while no one is assigned, and sends it', async () => {
    let ticket = ticketWith({ ...noActions, canTake: true });
    const fetchStub = await stubTicketApiAs(adminUser, {
      'GET /api/tickets/12': () => Response.json(ticket),
      'POST /api/tickets/12/take': () => {
        ticket = ticketWith(noActions, { assignees: [{ id: 1, fullName: 'Ada Admin' }] });
        return Response.json(ticket);
      },
    });
    renderTicketPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Take it' }));
    await waitFor(() => expect(detailValues()).toContain('Ada Admin'));
    expect(callsTo(fetchStub, 'POST', '/api/tickets/12/take')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Take it' })).toBeNull();
  });

  it('words the requester buttons for a resolved ticket', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () =>
        Response.json(
          ticketWith(
            {
              ...noActions,
              transitions: [
                { to: 'IN_PROGRESS', commentRequired: true, closeReasonRequired: false },
                { to: 'CLOSED', commentRequired: false, closeReasonRequired: false },
              ],
            },
            { status: 'RESOLVED' },
          ),
        ),
    });
    renderTicketPage();

    await screen.findByRole('heading', { level: 1 });
    expect(actionButtons()).toEqual(['Reopen', 'Confirm solved']);
  });

  it('shows Edit only for what may be edited, and Delete only when allowed', async () => {
    await stubTicketApiAs(adminUser, {
      'GET /api/tickets/12': () =>
        Response.json(
          ticketWith({ ...noActions, canEditPriorityAndCategory: true, canDelete: true }),
        ),
      'GET /api/categories': categories,
    });
    renderTicketPage();

    await screen.findByRole('heading', { level: 1 });
    // Delete waits in the "…" menu.
    expect(actionButtons()).toEqual(['Edit ticket', 'More actions']);

    fireEvent.click(screen.getByRole('button', { name: 'Edit ticket' }));
    await screen.findByRole('dialog', { name: 'Edit ticket' });
    // No text rights, so no title and description; priority and category are there.
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull();
    expect(screen.getByLabelText('Priority')).toBeTruthy();
    expect(screen.getByLabelText('Category')).toBeTruthy();
  });

  describe('activity', () => {
    it('writes every event as a sentence, with the comment when there is one', async () => {
      const sam = { id: 3, fullName: 'Sam Support' };
      const ada = { id: 1, fullName: 'Ada Admin' };
      const bo = { id: 4, fullName: 'Bo Builder' };
      const network = { id: 7, name: 'Network team' };
      const printers = { id: 8, name: 'Printers' };
      const events: TicketDetail['events'] = [
        {
          id: 1,
          type: 'CREATED',
          details: null,
          actor: { id: 2, fullName: 'Rita Requester' },
          comment: null,
          createdAt: '2026-11-02T09:00:00.000Z',
        },
        {
          id: 2,
          type: 'STATUS_CHANGED',
          details: { from: 'NEW', to: 'IN_PROGRESS', closeReason: null },
          actor: sam,
          comment: null,
          createdAt: '2026-11-02T09:10:00.000Z',
        },
        {
          id: 3,
          type: 'ASSIGNED',
          details: { from: null, to: sam },
          actor: sam,
          comment: null,
          createdAt: '2026-11-02T09:10:01.000Z',
        },
        {
          id: 4,
          type: 'PRIORITY_CHANGED',
          details: { from: 'MEDIUM', to: 'HIGH' },
          actor: sam,
          comment: null,
          createdAt: '2026-11-02T09:20:00.000Z',
        },
        {
          id: 5,
          type: 'CATEGORY_CHANGED',
          details: { from: { id: 1, name: 'Hardware' }, to: { id: 2, name: 'Software' } },
          actor: sam,
          comment: null,
          createdAt: '2026-11-02T09:30:00.000Z',
        },
        {
          id: 6,
          type: 'DETAILS_EDITED',
          details: { fields: ['title', 'description'] },
          actor: sam,
          comment: null,
          createdAt: '2026-11-02T09:40:00.000Z',
        },
        {
          id: 7,
          type: 'STATUS_CHANGED',
          details: { from: 'IN_PROGRESS', to: 'WAITING_ON_REQUESTER', closeReason: null },
          actor: sam,
          comment: 'Which floor are you on?\nAnd which model?',
          createdAt: '2026-11-02T09:50:00.000Z',
        },
        {
          id: 8,
          type: 'STATUS_CHANGED',
          details: { from: 'RESOLVED', to: 'CLOSED', closeReason: null },
          actor: null,
          comment: null,
          createdAt: '2026-11-09T09:50:00.000Z',
        },
        {
          id: 9,
          type: 'STATUS_CHANGED',
          details: { from: 'NEW', to: 'CLOSED', closeReason: 'DUPLICATE' },
          actor: sam,
          comment: null,
          createdAt: '2026-11-09T10:00:00.000Z',
        },
        {
          id: 10,
          type: 'ASSIGNEES_CHANGED',
          details: { added: [ada, bo], removed: [], addedGroups: [], removedGroups: [] },
          actor: sam,
          comment: null,
          createdAt: '2026-11-09T10:10:00.000Z',
        },
        {
          id: 11,
          type: 'ASSIGNEES_CHANGED',
          details: { added: [], removed: [ada, bo, sam], addedGroups: [], removedGroups: [] },
          actor: sam,
          comment: null,
          createdAt: '2026-11-09T10:20:00.000Z',
        },
        {
          id: 12,
          type: 'ASSIGNEES_CHANGED',
          details: { added: [bo], removed: [ada], addedGroups: [], removedGroups: [] },
          actor: sam,
          comment: null,
          createdAt: '2026-11-09T10:30:00.000Z',
        },
        {
          id: 13,
          type: 'ASSIGNEES_CHANGED',
          details: { added: [ada], removed: [], addedGroups: [network], removedGroups: [] },
          actor: sam,
          comment: null,
          createdAt: '2026-11-09T10:40:00.000Z',
        },
        {
          id: 14,
          type: 'ASSIGNEES_CHANGED',
          details: { added: [], removed: [], addedGroups: [], removedGroups: [network] },
          actor: sam,
          comment: null,
          createdAt: '2026-11-09T10:50:00.000Z',
        },
        {
          id: 15,
          type: 'ASSIGNEES_CHANGED',
          details: {
            added: [sam],
            removed: [bo],
            addedGroups: [printers],
            removedGroups: [network],
          },
          actor: sam,
          comment: null,
          createdAt: '2026-11-09T11:00:00.000Z',
        },
      ];
      await stubTicketApiAs(requesterUser, {
        'GET /api/tickets/12': () => Response.json(ticketWith(noActions, { events })),
      });
      renderTicketPage();

      const history = within(await screen.findByRole('region', { name: 'Activity' }));
      const entries = history.getAllByRole('listitem');
      // The first paragraph of each entry is its sentence. textContent joins the text of
      // everything inside, so a status shown as a badge still reads as one sentence.
      expect(entries.map((entry) => entry.querySelector('p')?.textContent)).toEqual([
        'Rita Requester created the ticket',
        'Sam Support changed the status from New to In progress',
        'Sam Support assigned the ticket to Sam Support',
        'Sam Support changed the priority from Medium to High',
        'Sam Support changed the category from Hardware to Software',
        'Sam Support edited the title and description',
        'Sam Support changed the status from In progress to Waiting on requester',
        'The system changed the status from Resolved to Closed',
        'Sam Support changed the status from New to Closed (reason: Duplicate)',
        'Sam Support assigned Ada Admin and Bo Builder',
        'Sam Support removed Ada Admin, Bo Builder and themself',
        'Sam Support assigned Bo Builder and removed Ada Admin',
        'Sam Support assigned the group Network team and Ada Admin',
        'Sam Support removed the group Network team',
        'Sam Support assigned the group Printers and themself and removed the group Network team and Bo Builder',
      ]);
      expect(history.getByText(/Which floor are you on\?/)).toBeTruthy();

      // In a status change, both statuses are badges of their own, as next to the title.
      const statusChange = within(entries[1]!);
      expect(statusChange.getByText('New').tagName).toBe('SPAN');
      expect(statusChange.getByText('In progress').tagName).toBe('SPAN');
    });
  });

  describe('changing the status', () => {
    it('asks for a required comment before calling the API', async () => {
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticketWith(staffActions)),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
      const dialog = await screen.findByRole('dialog', { name: 'Resolve' });
      // A required comment is not marked "(optional)". (The page's own comment form has a
      // "Comment" field too, hence the look inside the dialog.)
      expect(within(dialog).getByLabelText('Comment')).toBeTruthy();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));

      expect(await screen.findByText('Write a short explanation.')).toBeTruthy();
      expect(callsTo(fetchStub, 'POST', '/api/tickets/12/status')).toHaveLength(0);
    });

    it('sends the comment and closes the dialog', async () => {
      let ticket = ticketWith(staffActions);
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticket),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
        'POST /api/tickets/12/status': () => {
          ticket = ticketWith(noActions, { status: 'RESOLVED' });
          return Response.json(ticket);
        },
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
      const dialog = await screen.findByRole('dialog', { name: 'Resolve' });
      fireEvent.change(within(dialog).getByLabelText('Comment'), {
        target: { value: '  Cleared the jam.  ' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));

      await waitFor(() => expect(dialog.hasAttribute('open')).toBe(false));
      expect(bodyOf(callsTo(fetchStub, 'POST', '/api/tickets/12/status')[0][1])).toEqual({
        status: 'RESOLVED',
        comment: 'Cleared the jam.',
      });
      // The page was loaded again and shows the new state: no more buttons.
      await waitFor(() => expect(screen.queryAllByRole('button')).toHaveLength(0));
    });

    it('treats the comment as optional when the API does not require one', async () => {
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () =>
          Response.json(
            ticketWith(
              {
                ...noActions,
                transitions: [
                  { to: 'IN_PROGRESS', commentRequired: false, closeReasonRequired: false },
                ],
              },
              { status: 'NEW' },
            ),
          ),
        'POST /api/tickets/12/status': () => Response.json(ticketWith(noActions)),
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Start work' }));
      const dialog = await screen.findByRole('dialog', { name: 'Start work' });
      expect(screen.getByLabelText('Comment (optional)')).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Start work' }));

      await waitFor(() =>
        expect(callsTo(fetchStub, 'POST', '/api/tickets/12/status')).toHaveLength(1),
      );
      expect(bodyOf(callsTo(fetchStub, 'POST', '/api/tickets/12/status')[0][1])).toEqual({
        status: 'IN_PROGRESS',
      });
    });

    it('asks for a reason when closing, and sends it', async () => {
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticketWith(staffActions)),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
        'POST /api/tickets/12/status': () => Response.json(ticketWith(noActions)),
      });
      renderTicketPage();

      await chooseMoreAction('Close as…');
      const dialog = await screen.findByRole('dialog', { name: 'Close as…' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close as…' }));
      expect(await screen.findByText('Choose why the ticket is closed.')).toBeTruthy();
      expect(callsTo(fetchStub, 'POST', '/api/tickets/12/status')).toHaveLength(0);

      fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'DUPLICATE' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close as…' }));

      await waitFor(() =>
        expect(callsTo(fetchStub, 'POST', '/api/tickets/12/status')).toHaveLength(1),
      );
      expect(bodyOf(callsTo(fetchStub, 'POST', '/api/tickets/12/status')[0][1])).toEqual({
        status: 'CLOSED',
        closeReason: 'DUPLICATE',
      });
    });

    it('shows a 400 from the API next to the comment field', async () => {
      await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () =>
          Response.json(
            ticketWith({
              ...noActions,
              transitions: [{ to: 'RESOLVED', commentRequired: false, closeReasonRequired: false }],
            }),
          ),
        'POST /api/tickets/12/status': () =>
          Response.json(
            {
              error: {
                code: 'VALIDATION_ERROR',
                message: 'The request is not valid.',
                details: [{ path: 'comment', message: 'Describe the solution.' }],
              },
            },
            { status: 400 },
          ),
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
      const dialog = await screen.findByRole('dialog', { name: 'Resolve' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));

      const message = await screen.findByText('Describe the solution.');
      expect(screen.getByLabelText('Comment (optional)').getAttribute('aria-describedby')).toBe(
        message.id,
      );
    });

    it('shows a refused change as a message in the dialog', async () => {
      await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticketWith(staffActions)),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
        'POST /api/tickets/12/status': () =>
          apiError(409, 'CONFLICT', 'The ticket was changed by somebody else. Reload the page.'),
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
      const dialog = await screen.findByRole('dialog', { name: 'Resolve' });
      fireEvent.change(within(dialog).getByLabelText('Comment'), { target: { value: 'Done.' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe('The ticket was changed by somebody else. Reload the page.');
    });
  });

  describe('editing', () => {
    it('sends only the fields that changed', async () => {
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticketWith(staffActions)),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
        'PATCH /api/tickets/12': () => Response.json(ticketWith(staffActions)),
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Edit ticket' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit ticket' });
      // The form starts with the ticket's own values.
      expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe(
        'Printer on floor 2 is jammed',
      );
      expect((screen.getByLabelText('Priority') as HTMLSelectElement).value).toBe('MEDIUM');

      fireEvent.change(screen.getByLabelText('Priority'), { target: { value: 'HIGH' } });
      fireEvent.change(screen.getByLabelText('Category'), { target: { value: '2' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

      await waitFor(() => expect(dialog.hasAttribute('open')).toBe(false));
      expect(bodyOf(callsTo(fetchStub, 'PATCH', '/api/tickets/12')[0][1])).toEqual({
        priority: 'HIGH',
        categoryId: 2,
      });
    });

    it('does not call the API when nothing changed', async () => {
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticketWith(staffActions)),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Edit ticket' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit ticket' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

      expect(await screen.findByText('Change at least one field.')).toBeTruthy();
      expect(callsTo(fetchStub, 'PATCH', '/api/tickets/12')).toHaveLength(0);
    });

    it('checks the title before calling the API', async () => {
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticketWith(staffActions)),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Edit ticket' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit ticket' });
      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Hi' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

      expect(await screen.findByText('The title must be at least 5 characters long.')).toBeTruthy();
      expect(callsTo(fetchStub, 'PATCH', '/api/tickets/12')).toHaveLength(0);
    });
  });

  describe('assigning', () => {
    const sam = { id: 3, fullName: 'Sam Support' };
    const ada = { id: 1, fullName: 'Ada Admin' };

    // The lists sent to PUT /assignees so far, oldest first.
    function sentLists(fetchStub: Awaited<ReturnType<typeof stubTicketApiAs>>) {
      return callsTo(fetchStub, 'PUT', '/api/tickets/12/assignees').map(([, init]) => bodyOf(init));
    }

    // Opens "Add" in the assignees bar and gives back its dropdown (people and groups).
    async function openAdd() {
      fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
      return screen.getByLabelText('Person or group') as HTMLSelectElement;
    }

    // The names on the chips of the assign control.
    function chips() {
      const list = screen.queryByRole('list', { name: 'Assignees' });
      return list
        ? within(list)
            .getAllByRole('listitem')
            .map((item) => item.firstChild?.textContent)
        : [];
    }

    it('adds the chosen person to the ones already assigned', async () => {
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticketWith(staffActions, { assignees: [sam] })),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
        'PUT /api/tickets/12/assignees': () =>
          Response.json(ticketWith(staffActions, { assignees: [sam, ada] })),
      });
      renderTicketPage();

      const select = await openAdd();
      expect(callsTo(fetchStub, 'GET', '/api/users/options')[0][0]).toBe(
        '/api/users/options?role=SUPPORT&role=ADMIN',
      );
      expect(chips()).toEqual(['Sam Support']);
      // Only who isn't assigned yet can be added.
      expect(Array.from(select.options).map((option) => option.text)).toEqual([
        'Choose…',
        'Ada Admin',
      ]);
      expect((screen.getByRole('button', { name: 'Assign' }) as HTMLButtonElement).disabled).toBe(
        true,
      );

      fireEvent.change(select, { target: { value: 'person:1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Assign' }));

      await waitFor(() => expect(sentLists(fetchStub)).toHaveLength(1));
      // The complete new list, in order: the API replaces the old one with it.
      expect(sentLists(fetchStub)[0]).toEqual({ assigneeIds: [3, 1], groupIds: [] });
    });

    it('shows the assignees bar before the details, and closes "Add" again', async () => {
      await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticketWith(staffActions, { assignees: [sam] })),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
      });
      renderTicketPage();

      const bar = await screen.findByRole('form', { name: 'Assign ticket' });
      const details = screen.getByRole('complementary', { name: 'Ticket details' });
      // Right under the title: before the details (and the conversation) in the page.
      expect(bar.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      const add = screen.getByRole('button', { name: 'Add' });
      expect(add.getAttribute('aria-expanded')).toBe('false');
      const select = await openAdd();
      expect(add.getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement).toBe(select);

      // Escape closes it and gives the focus back to "Add"; so does Cancel.
      fireEvent.keyDown(select, { key: 'Escape' });
      expect(screen.queryByLabelText('Person or group')).toBeNull();
      expect(document.activeElement).toBe(add);
      await openAdd();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByLabelText('Person or group')).toBeNull();
      expect(document.activeElement).toBe(add);
    });

    it('has an "Assign to me" button only for somebody not assigned yet', async () => {
      let ticket = ticketWith(staffActions, { assignees: [sam] });
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticket),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
        'PUT /api/tickets/12/assignees': () => {
          ticket = ticketWith(staffActions, { assignees: [sam, ada] });
          return Response.json(ticket);
        },
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Assign to me' }));
      await waitFor(() => expect(sentLists(fetchStub)).toHaveLength(1));
      // The admin in these tests has the user id 1.
      expect(sentLists(fetchStub)[0]).toEqual({ assigneeIds: [3, 1], groupIds: [] });

      // The page loads again: Ada is assigned now, so the button is gone, and so is "Add"
      // (everybody is assigned, and there are no groups).
      await waitFor(() => expect(chips()).toEqual(['Sam Support', 'Ada Admin']));
      expect(screen.queryByRole('button', { name: 'Assign to me' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    });

    it('removes one person and keeps the others', async () => {
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () =>
          Response.json(ticketWith(staffActions, { assignees: [sam, ada] })),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
        'PUT /api/tickets/12/assignees': () =>
          Response.json(ticketWith(staffActions, { assignees: [ada] })),
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Remove Sam Support' }));
      await waitFor(() => expect(sentLists(fetchStub)).toHaveLength(1));
      expect(sentLists(fetchStub)[0]).toEqual({ assigneeIds: [1], groupIds: [] });
    });

    it('can remove the last person while the ticket is new', async () => {
      let ticket = ticketWith(staffActions, { status: 'NEW', assignees: [sam] });
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticket),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
        'PUT /api/tickets/12/assignees': () => {
          ticket = ticketWith(staffActions, { status: 'NEW', assignees: [] });
          return Response.json(ticket);
        },
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Remove Sam Support' }));
      await waitFor(() => expect(sentLists(fetchStub)).toHaveLength(1));
      expect(sentLists(fetchStub)[0]).toEqual({ assigneeIds: [], groupIds: [] });
      expect(await screen.findByText('Nobody is assigned yet.')).toBeTruthy();
    });

    it('does not offer to remove the last person once work has started', async () => {
      await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () =>
          Response.json(ticketWith(staffActions, { status: 'IN_PROGRESS', assignees: [sam] })),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
      });
      renderTicketPage();

      await screen.findByRole('form', { name: 'Assign ticket' });
      expect(chips()).toEqual(['Sam Support']);
      expect(screen.queryByRole('button', { name: 'Remove Sam Support' })).toBeNull();
      expect(screen.getByText(/needs at least one assignee/)).toBeTruthy();
    });

    it('keeps showing an assignee who has been deactivated', async () => {
      await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () =>
          Response.json(
            ticketWith(staffActions, { assignees: [{ id: 9, fullName: 'Former Support' }, sam] }),
          ),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
      });
      renderTicketPage();

      await screen.findByRole('form', { name: 'Assign ticket' });
      expect(chips()).toEqual(['Former Support', 'Sam Support']);
      expect(screen.getByRole('button', { name: 'Remove Former Support' })).toBeTruthy();
    });

    describe('groups', () => {
      const bo = { id: 4, fullName: 'Bo Builder' };
      const network = { id: 7, name: 'Network team', isActive: true, members: [ada, bo] };
      const groupOptions = () =>
        Response.json([
          { id: 7, name: 'Network team' },
          { id: 8, name: 'Printers' },
        ]);

      // The assigned groups' boxes, as their text.
      function groupBoxes() {
        const list = screen.queryByRole('list', { name: 'Assigned groups' });
        return list
          ? within(list)
              .getAllByRole('listitem')
              .map((item) => item.textContent)
          : [];
      }

      it('shows each assigned group with its members', async () => {
        await stubTicketApiAs(adminUser, {
          'GET /api/tickets/12': () =>
            Response.json(
              ticketWith(staffActions, {
                assignees: [sam],
                groups: [network, { id: 9, name: 'Old team', isActive: false, members: [] }],
              }),
            ),
          'GET /api/users/options': assigneeOptions,
          'GET /api/categories': categories,
          'GET /api/groups/options': groupOptions,
        });
        renderTicketPage();

        await screen.findByRole('form', { name: 'Assign ticket' });
        expect(chips()).toEqual(['Sam Support']);
        // (The "×" is the remove button's sign.)
        expect(groupBoxes()).toEqual([
          'Network teamAda Admin, Bo Builder×',
          'Old teaminactiveNo members yet×',
        ]);
        expect(screen.getByRole('button', { name: 'Remove Network team' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Remove Old team' })).toBeTruthy();
        // Staff see the assignees in this box only; the details don't repeat them.
        expect(screen.queryByText('Assignees', { selector: 'dt' })).toBeNull();
      });

      it('adds a group, sending both complete lists', async () => {
        const fetchStub = await stubTicketApiAs(adminUser, {
          'GET /api/tickets/12': () =>
            Response.json(ticketWith(staffActions, { assignees: [sam], groups: [network] })),
          'GET /api/users/options': assigneeOptions,
          'GET /api/categories': categories,
          'GET /api/groups/options': groupOptions,
          'PUT /api/tickets/12/assignees': () => Response.json(ticketWith(staffActions)),
        });
        renderTicketPage();

        const select = await openAdd();
        // Only people and active groups that aren't assigned yet, in two groups of options.
        expect(
          Array.from(select.querySelectorAll('optgroup')).map((group) => [
            group.label,
            Array.from(group.children).map((option) => option.textContent),
          ]),
        ).toEqual([
          ['People', ['Ada Admin']],
          ['Groups', ['Printers']],
        ]);
        const add = screen.getByRole('button', { name: 'Assign' }) as HTMLButtonElement;
        expect(add.disabled).toBe(true);

        fireEvent.change(select, { target: { value: 'group:8' } });
        fireEvent.click(add);

        await waitFor(() => expect(sentLists(fetchStub)).toHaveLength(1));
        expect(sentLists(fetchStub)[0]).toEqual({ assigneeIds: [3], groupIds: [7, 8] });
      });

      it('adds a person and keeps the groups', async () => {
        const fetchStub = await stubTicketApiAs(adminUser, {
          'GET /api/tickets/12': () =>
            Response.json(ticketWith(staffActions, { assignees: [sam], groups: [network] })),
          'GET /api/users/options': assigneeOptions,
          'GET /api/categories': categories,
          'GET /api/groups/options': groupOptions,
          'PUT /api/tickets/12/assignees': () => Response.json(ticketWith(staffActions)),
        });
        renderTicketPage();

        fireEvent.change(await openAdd(), { target: { value: 'person:1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Assign' }));

        await waitFor(() => expect(sentLists(fetchStub)).toHaveLength(1));
        expect(sentLists(fetchStub)[0]).toEqual({ assigneeIds: [3, 1], groupIds: [7] });
      });

      it('removes a group and keeps the people', async () => {
        const fetchStub = await stubTicketApiAs(adminUser, {
          'GET /api/tickets/12': () =>
            Response.json(ticketWith(staffActions, { assignees: [sam], groups: [network] })),
          'GET /api/users/options': assigneeOptions,
          'GET /api/categories': categories,
          'GET /api/groups/options': groupOptions,
          'PUT /api/tickets/12/assignees': () => Response.json(ticketWith(staffActions)),
        });
        renderTicketPage();

        fireEvent.click(await screen.findByRole('button', { name: 'Remove Network team' }));
        await waitFor(() => expect(sentLists(fetchStub)).toHaveLength(1));
        expect(sentLists(fetchStub)[0]).toEqual({ assigneeIds: [3], groupIds: [] });
      });

      it('counts groups for the last one that has to stay once work has started', async () => {
        await stubTicketApiAs(adminUser, {
          'GET /api/tickets/12': () =>
            Response.json(ticketWith(staffActions, { assignees: [], groups: [network] })),
          'GET /api/users/options': assigneeOptions,
          'GET /api/categories': categories,
          'GET /api/groups/options': groupOptions,
        });
        renderTicketPage();

        // Only the group is left: it can't be removed, and nobody is "missing".
        await screen.findByRole('form', { name: 'Assign ticket' });
        expect(screen.queryByRole('button', { name: 'Remove Network team' })).toBeNull();
        expect(screen.getByText(/needs at least one assignee/)).toBeTruthy();
        expect(screen.queryByText('Nobody is assigned yet.')).toBeNull();
      });

      it('lets a person go when a group stays, and the other way round', async () => {
        await stubTicketApiAs(adminUser, {
          'GET /api/tickets/12': () =>
            Response.json(ticketWith(staffActions, { assignees: [sam], groups: [network] })),
          'GET /api/users/options': assigneeOptions,
          'GET /api/categories': categories,
          'GET /api/groups/options': groupOptions,
        });
        renderTicketPage();

        expect(await screen.findByRole('button', { name: 'Remove Sam Support' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Remove Network team' })).toBeTruthy();
        expect(screen.queryByText(/needs at least one assignee/)).toBeNull();
      });

      it('shows a refused group as a message', async () => {
        await stubTicketApiAs(adminUser, {
          'GET /api/tickets/12': () =>
            Response.json(ticketWith(staffActions, { assignees: [sam] })),
          'GET /api/users/options': assigneeOptions,
          'GET /api/categories': categories,
          'GET /api/groups/options': groupOptions,
          'PUT /api/tickets/12/assignees': () =>
            apiError(409, 'CONFLICT', 'This group has been deactivated.'),
        });
        renderTicketPage();

        fireEvent.change(await openAdd(), { target: { value: 'group:7' } });
        fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
        const form = within(screen.getByRole('form', { name: 'Assign ticket' }));
        expect((await form.findByRole('alert')).textContent).toBe(
          'This group has been deactivated.',
        );
      });
    });

    it('shows a refused change as a message', async () => {
      await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () =>
          Response.json(ticketWith(staffActions, { assignees: [sam, ada] })),
        'GET /api/users/options': assigneeOptions,
        'GET /api/categories': categories,
        'PUT /api/tickets/12/assignees': () =>
          apiError(
            409,
            'CONFLICT',
            'A ticket that is being worked on needs at least one assignee.',
          ),
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Remove Ada Admin' }));
      const form = within(screen.getByRole('form', { name: 'Assign ticket' }));
      expect((await form.findByRole('alert')).textContent).toBe(
        'A ticket that is being worked on needs at least one assignee.',
      );
    });
  });

  describe('deleting', () => {
    it('asks first, then deletes and goes back to the list', async () => {
      const fetchStub = await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(ticketWith({ ...noActions, canDelete: true })),
        'DELETE /api/tickets/12': () => new Response(null, { status: 204 }),
      });
      const router = renderTicketPage();

      await chooseMoreAction('Delete');
      await screen.findByRole('dialog', { name: 'Delete ticket' });
      // Nothing has been sent yet: the admin has to confirm.
      expect(callsTo(fetchStub, 'DELETE', '/api/tickets/12')).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: 'Delete ticket' }));

      await waitFor(() => expect(router.state.location.pathname).toBe('/tickets'));
      expect(callsTo(fetchStub, 'DELETE', '/api/tickets/12')).toHaveLength(1);
      expect(await screen.findByText('Ticket list')).toBeTruthy();
    });
  });
});
