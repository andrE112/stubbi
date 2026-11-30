import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import {
  adminUser,
  apiError,
  bodyOf,
  callsTo,
  requesterUser,
  resetApiStub,
  stubApiAs,
} from '../../../test/stubApi.ts';
import { makeDetail, makeFile } from '../../../test/ticketFixtures.ts';
import { NewTicketPage, newTicketLoader } from './NewTicketPage.tsx';
import { newTicketAction } from './newTicketAction.ts';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

const categories = () =>
  Response.json([
    { id: 1, name: 'Hardware', isActive: true, team: null },
    { id: 2, name: 'Software', isActive: true, team: null },
  ]);

const requesterOptions = () =>
  Response.json([
    { id: 2, fullName: 'Rita Requester', role: 'REQUESTER' },
    { id: 7, fullName: 'Ralf Requester', role: 'REQUESTER' },
  ]);

// The page behind a memory router with the real loader and action. The ticket page the
// action redirects to is a stand-in, since only the redirect matters here.
function renderNewTicketPage() {
  const router = createMemoryRouter(
    [
      {
        path: '/tickets/new',
        element: <NewTicketPage />,
        loader: newTicketLoader,
        action: newTicketAction,
      },
      { path: '/tickets/:id', element: <p>Ticket page</p> },
    ],
    { initialEntries: ['/tickets/new'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function fillForm() {
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Printer is jammed' } });
  fireEvent.change(screen.getByLabelText('Description'), {
    target: { value: 'The paper is stuck.\nPlease help.' },
  });
  fireEvent.change(screen.getByLabelText('Category'), { target: { value: '2' } });
}

describe('NewTicketPage', () => {
  it('has no Requester dropdown for a requester, and asks the API for nobody', async () => {
    const fetchStub = await stubApiAs(requesterUser, { 'GET /api/categories': categories });
    renderNewTicketPage();

    await screen.findByLabelText('Title');
    expect(screen.queryByLabelText('Requester')).toBeNull();
    expect(callsTo(fetchStub, 'GET', '/api/users/options')).toHaveLength(0);
  });

  it('lets Support and Admin pick the requester', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/categories': categories,
      'GET /api/users/options': requesterOptions,
    });
    renderNewTicketPage();

    const requester = (await screen.findByLabelText('Requester')) as HTMLSelectElement;
    expect(Array.from(requester.options).map((option) => option.text)).toEqual([
      'Myself',
      'Rita Requester',
      'Ralf Requester',
    ]);
    expect(callsTo(fetchStub, 'GET', '/api/users/options')[0][0]).toBe(
      '/api/users/options?role=REQUESTER',
    );
  });

  it('offers the priorities with Medium preselected, and the active categories', async () => {
    await stubApiAs(requesterUser, { 'GET /api/categories': categories });
    renderNewTicketPage();

    const priority = (await screen.findByLabelText('Priority')) as HTMLSelectElement;
    expect(priority.value).toBe('MEDIUM');
    expect(Array.from(priority.options).map((option) => option.text)).toEqual([
      'Low',
      'Medium',
      'High',
      'Urgent',
    ]);
    const category = screen.getByLabelText('Category') as HTMLSelectElement;
    expect(Array.from(category.options).map((option) => option.text)).toEqual([
      'Choose a category…',
      'Hardware',
      'Software',
    ]);
  });

  it('checks the form before calling the API', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/categories': categories,
      'GET /api/users/options': requesterOptions,
    });
    renderNewTicketPage();

    await screen.findByLabelText('Title');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Hi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create ticket' }));

    expect(await screen.findByText('The title must be at least 5 characters long.')).toBeTruthy();
    expect(screen.getByText('Describe the problem.')).toBeTruthy();
    expect(screen.getByText('Choose a category.')).toBeTruthy();
    // The focus moves to the first field with an error, the title, in an effect that can run
    // just after the error text appears, so wait for it.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Title')));
    expect(callsTo(fetchStub, 'POST', '/api/tickets')).toHaveLength(0);
  });

  it('creates the ticket as sent and opens it', async () => {
    const fetchStub = await stubApiAs(requesterUser, {
      'GET /api/categories': categories,
      'POST /api/tickets': () =>
        Response.json(makeDetail({ id: 55, title: 'Printer is jammed' }), { status: 201 }),
    });
    const router = renderNewTicketPage();

    await screen.findByLabelText('Title');
    fillForm();
    fireEvent.change(screen.getByLabelText('Priority'), { target: { value: 'HIGH' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create ticket' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/tickets/55'));
    expect(bodyOf(callsTo(fetchStub, 'POST', '/api/tickets')[0][1])).toEqual({
      title: 'Printer is jammed',
      description: 'The paper is stuck.\nPlease help.',
      categoryId: 2,
      priority: 'HIGH',
    });
  });

  it('sends Medium when the priority is left alone, and the requester for staff', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/categories': categories,
      'GET /api/users/options': requesterOptions,
      'POST /api/tickets': () => Response.json(makeDetail({ id: 56 }), { status: 201 }),
    });
    const router = renderNewTicketPage();

    await screen.findByLabelText('Title');
    fillForm();
    fireEvent.change(screen.getByLabelText('Requester'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create ticket' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/tickets/56'));
    expect(bodyOf(callsTo(fetchStub, 'POST', '/api/tickets')[0][1])).toMatchObject({
      priority: 'MEDIUM',
      requesterId: 7,
    });
  });

  it('lets staff open a ticket for themselves by leaving the requester on "Myself"', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/categories': categories,
      'GET /api/users/options': requesterOptions,
      'POST /api/tickets': () => Response.json(makeDetail({ id: 57 }), { status: 201 }),
    });
    const router = renderNewTicketPage();

    await screen.findByLabelText('Title');
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Create ticket' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/tickets/57'));
    expect(bodyOf(callsTo(fetchStub, 'POST', '/api/tickets')[0][1])).not.toHaveProperty(
      'requesterId',
    );
  });

  describe('with files', () => {
    function chooseFiles(files: File[]) {
      fireEvent.change(screen.getByLabelText('Files (optional)'), { target: { files } });
    }

    it('uploads the chosen files once the ticket exists, then opens it', async () => {
      const fetchStub = await stubApiAs(requesterUser, {
        'GET /api/categories': categories,
        'POST /api/tickets': () => Response.json(makeDetail({ id: 55 }), { status: 201 }),
        'POST /api/tickets/55/attachments': () =>
          Response.json(makeDetail({ id: 55 }), { status: 201 }),
      });
      const router = renderNewTicketPage();

      await screen.findByLabelText('Title');
      fillForm();
      chooseFiles([makeFile('photo.png'), makeFile('error.log')]);
      fireEvent.click(screen.getByRole('button', { name: 'Create ticket' }));

      await waitFor(() => expect(router.state.location.pathname).toBe('/tickets/55'));
      expect(router.state.location.search).toBe('');
      // First the ticket, then its files: the upload needs the ticket's number.
      const posts = fetchStub.mock.calls
        .map(([url, init]) => `${init?.method ?? 'GET'} ${url}`)
        .filter((call) => call.startsWith('POST /api/tickets'));
      expect(posts).toEqual(['POST /api/tickets', 'POST /api/tickets/55/attachments']);
      const sent = callsTo(fetchStub, 'POST', '/api/tickets/55/attachments')[0][1]?.body;
      expect(sent).toBeInstanceOf(FormData);
      expect((sent as FormData).getAll('files').map((file) => (file as File).name)).toEqual([
        'photo.png',
        'error.log',
      ]);
    });

    it('still opens the new ticket when its files could not be attached', async () => {
      await stubApiAs(requesterUser, {
        'GET /api/categories': categories,
        'POST /api/tickets': () => Response.json(makeDetail({ id: 55 }), { status: 201 }),
        'POST /api/tickets/55/attachments': () =>
          apiError(500, 'INTERNAL_ERROR', 'Something went wrong.'),
      });
      const router = renderNewTicketPage();

      await screen.findByLabelText('Title');
      fillForm();
      chooseFiles([makeFile('photo.png')]);
      fireEvent.click(screen.getByRole('button', { name: 'Create ticket' }));

      // The ticket page reads the flag and tells the person (TicketConversation.test.tsx).
      await waitFor(() => expect(router.state.location.pathname).toBe('/tickets/55'));
      expect(router.state.location.search).toBe('?attachmentError=1');
    });

    it('checks the files before creating anything', async () => {
      const fetchStub = await stubApiAs(requesterUser, { 'GET /api/categories': categories });
      const router = renderNewTicketPage();

      await screen.findByLabelText('Title');
      fillForm();
      chooseFiles([makeFile('setup.exe')]);
      // The picker says so as soon as the file is chosen…
      const message = '"setup.exe" is not a file type that can be uploaded.';
      expect(screen.getByText(message)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Create ticket' }));

      // …and the action refuses the form without calling the API. (actionData holds the
      // answer of each route's action, by route.)
      await waitFor(() =>
        expect(Object.values(router.state.actionData ?? {})).toEqual([
          { generalError: null, fieldErrors: { files: message } },
        ]),
      );
      expect(callsTo(fetchStub, 'POST', '/api/tickets')).toHaveLength(0);
      expect(router.state.location.pathname).toBe('/tickets/new');
    });
  });

  it('shows the API message in the form and keeps what was typed', async () => {
    await stubApiAs(requesterUser, {
      'GET /api/categories': categories,
      'POST /api/tickets': () =>
        apiError(400, 'VALIDATION_ERROR', 'This category is not available.'),
    });
    renderNewTicketPage();

    await screen.findByLabelText('Title');
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Create ticket' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('This category is not available.');
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Printer is jammed');
  });
});
