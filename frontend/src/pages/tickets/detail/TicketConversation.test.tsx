import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { TicketActions, TicketDetail } from '@stubbi/shared';
import {
  adminUser,
  apiError,
  callsTo,
  requesterUser,
  resetApiStub,
} from '../../../test/stubApi.ts';
import {
  makeAttachment,
  makeComment,
  makeDetail,
  makeFile,
  noActions,
  stubTicketApiAs,
} from '../../../test/ticketFixtures.ts';
import { TicketDetailPage, ticketLoader } from './TicketDetailPage.tsx';
import { ticketAction } from './ticketAction.ts';

// The comments, internal notes and files on the ticket page (Step 6). The rest of the
// page is tested in TicketDetailPage.test.tsx.

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

// A requester on their own open ticket may comment; Support and Admin may also write
// internal notes and add files to the ticket.
const requesterActions: TicketActions = { ...noActions, canComment: true };
const staffActions: TicketActions = {
  ...noActions,
  canComment: true,
  canAddInternalNote: true,
  canAttachToTicket: true,
};

function ticketWith(actions: TicketActions, overrides: Partial<TicketDetail> = {}) {
  return makeDetail({ status: 'IN_PROGRESS', actions, ...overrides });
}

// The page behind a memory router with the real loader and action.
function renderTicketPage(path = '/tickets/12') {
  const router = createMemoryRouter(
    [
      {
        path: '/tickets/:id',
        element: <TicketDetailPage />,
        loader: ticketLoader,
        action: ticketAction,
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

// The FormData a request was sent with (a form with files is not JSON).
function formOf(init: RequestInit | undefined): FormData {
  expect(init?.body).toBeInstanceOf(FormData);
  return init?.body as FormData;
}

function fileNames(formData: FormData): string[] {
  return formData.getAll('files').map((file) => (file as File).name);
}

function choose(label: string, files: File[]) {
  fireEvent.change(screen.getByLabelText(label), { target: { files } });
}

describe('the activity timeline', () => {
  it('puts comments and history entries in one list by time, oldest first', async () => {
    const sam = { id: 3, fullName: 'Sam Support' };
    await stubTicketApiAs(adminUser, {
      'GET /api/tickets/12': () =>
        Response.json(
          ticketWith(noActions, {
            events: [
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
                createdAt: '2026-11-02T10:00:00.000Z',
              },
            ],
            comments: [
              makeComment({
                id: 1,
                body: 'It is still jammed.\nPlease hurry.',
                createdAt: '2026-11-02T09:30:00.000Z',
              }),
              makeComment({
                id: 2,
                author: sam,
                body: 'Ordered a new roller.',
                isInternal: true,
                createdAt: '2026-11-02T10:30:00.000Z',
                attachments: [makeAttachment({ fileName: 'order.pdf', uploadedBy: sam })],
              }),
            ],
          }),
        ),
    });
    renderTicketPage();

    const region = await screen.findByRole('region', { name: 'Activity' });
    // The timeline's own entries (a comment's file list is a list of its own).
    const entries = Array.from(within(region).getAllByRole('list')[0].children);
    expect(entries.map((entry) => entry.textContent)).toEqual([
      expect.stringContaining('Rita Requester created the ticket'),
      expect.stringContaining('It is still jammed.'),
      expect.stringContaining('Sam Support changed the status from New to In progress'),
      expect.stringContaining('Ordered a new roller.'),
    ]);

    // The comment keeps its line break (the page shows it with `white-space: pre-wrap`).
    expect(within(entries[1] as HTMLElement).getByText(/still jammed/).textContent).toBe(
      'It is still jammed.\nPlease hurry.',
    );
    // Only the internal note is marked as one, and its file is listed with it.
    expect(within(entries[1] as HTMLElement).queryByText('Internal note')).toBeNull();
    const note = within(entries[3] as HTMLElement);
    expect(note.getByText('Internal note')).toBeTruthy();
    // The author, and the person who added the file.
    expect(note.getAllByText('Sam Support')).toHaveLength(2);
    expect(note.getByRole('button', { name: 'Download order.pdf' })).toBeTruthy();
    expect(note.getByText('2 KB, added by').textContent).toBe('2 KB, added by Sam Support');
  });
});

describe('the comment form', () => {
  it('is there for the requester, without the internal-note checkbox', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(requesterActions)),
    });
    renderTicketPage();

    expect(await screen.findByRole('form', { name: 'Add a comment' })).toBeTruthy();
    expect(screen.getByLabelText('Comment')).toBeTruthy();
    expect(screen.getByLabelText('Files (optional)')).toBeTruthy();
    expect(screen.queryByLabelText(/Internal note/)).toBeNull();
    // Only Support may add files to the ticket itself.
    expect(screen.queryByRole('form', { name: 'Add files to the ticket' })).toBeNull();
  });

  it('tells the requester that answering reopens a ticket waiting for them', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () =>
        Response.json(ticketWith(requesterActions, { status: 'WAITING_ON_REQUESTER' })),
    });
    renderTicketPage();

    expect(
      await screen.findByText(/Your comment moves the ticket back to In progress\./),
    ).toBeTruthy();
  });

  it('is missing when the API allows no comment', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(noActions)),
    });
    renderTicketPage();

    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('form', { name: 'Add a comment' })).toBeNull();
    expect(screen.queryByText(/This ticket is/)).toBeNull();
  });

  it('explains a resolved ticket and the day it closes by itself', async () => {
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
            { status: 'RESOLVED', resolvedAt: '2026-11-02T10:00:00.000Z' },
          ),
        ),
    });
    renderTicketPage();

    // Seven days after it was resolved, written in the reader's own date format.
    const closesOn = new Date('2026-11-09T10:00:00.000Z').toLocaleDateString();
    expect(
      await screen.findByText(
        `This ticket is resolved. Confirm the solution or reopen it with a comment. Otherwise it closes automatically on ${closesOn}.`,
      ),
    ).toBeTruthy();
    const fields = within(document.querySelector('dl') as HTMLElement);
    expect(fields.getByText('Closes automatically')).toBeTruthy();
    expect(fields.getByText(closesOn)).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Add a comment' })).toBeNull();
  });

  it('says that a closed ticket is closed', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(noActions, { status: 'CLOSED' })),
    });
    renderTicketPage();

    expect(await screen.findByText('This ticket is closed.')).toBeTruthy();
  });
});

describe('sending a comment', () => {
  it('sends the text and the files as a form, then empties the form', async () => {
    let ticket = ticketWith(requesterActions);
    const fetchStub = await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticket),
      'POST /api/tickets/12/comments': () => {
        ticket = ticketWith(requesterActions, {
          comments: [makeComment({ body: 'Still jammed.' })],
        });
        return Response.json(ticket, { status: 201 });
      },
    });
    renderTicketPage();

    fireEvent.change(await screen.findByLabelText('Comment'), {
      target: { value: '  Still jammed.' },
    });
    choose('Files (optional)', [makeFile('photo.png'), makeFile('log.txt')]);
    expect(screen.getByRole('list', { name: 'Chosen files' }).children).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));

    await waitFor(() =>
      expect(callsTo(fetchStub, 'POST', '/api/tickets/12/comments')).toHaveLength(1),
    );
    const [, init] = callsTo(fetchStub, 'POST', '/api/tickets/12/comments')[0];
    const sent = formOf(init);
    // The picture was placed into the text (at the cursor, the end); the text is trimmed.
    expect(sent.get('body')).toBe('Still jammed.\n![photo.png](attachment:photo.png)');
    expect(sent.get('isInternal')).toBe('false');
    expect(fileNames(sent)).toEqual(['photo.png', 'log.txt']);
    // No Content-Type of our own: the browser sets multipart/form-data with its boundary.
    expect(init?.headers).not.toHaveProperty('Content-Type');

    // The page shows the new comment, and the form is empty again.
    const region = await screen.findByRole('region', { name: 'Activity' });
    expect(await within(region).findByText('Still jammed.')).toBeTruthy();
    await waitFor(() =>
      expect((screen.getByLabelText('Comment') as HTMLTextAreaElement).value).toBe(''),
    );
    expect(screen.queryByRole('list', { name: 'Chosen files' })).toBeNull();
  });

  it('sends files dropped onto the comment box, together with the formatted text', async () => {
    const fetchStub = await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(requesterActions)),
      'POST /api/tickets/12/comments': () =>
        Response.json(ticketWith(requesterActions), { status: 201 }),
    });
    renderTicketPage();

    const box = (await screen.findByLabelText('Comment')) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'See the log' } });
    box.setSelectionRange(8, 11);
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    box.setSelectionRange(box.value.length, box.value.length);

    // Two files at once, then one more: they all end up in the list.
    const dropOn = (files: File[]) => {
      fireEvent.dragOver(box.parentElement!, { dataTransfer: { types: ['Files'], files } });
      fireEvent.drop(box.parentElement!, { dataTransfer: { types: ['Files'], files } });
    };
    dropOn([makeFile('photo.png'), makeFile('printer.log')]);
    dropOn([makeFile('notes.txt')]);
    expect(screen.getByRole('list', { name: 'Chosen files' }).children).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    await waitFor(() =>
      expect(callsTo(fetchStub, 'POST', '/api/tickets/12/comments')).toHaveLength(1),
    );
    const sent = formOf(callsTo(fetchStub, 'POST', '/api/tickets/12/comments')[0][1]);
    expect(sent.get('body')).toBe('See the **log**\n![photo.png](attachment:photo.png)');
    expect(fileNames(sent)).toEqual(['photo.png', 'printer.log', 'notes.txt']);
  });

  it('shows comments with their Markdown formatting', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () =>
        Response.json(
          ticketWith(requesterActions, {
            comments: [makeComment({ body: 'Try **this**:\n\n- unplug\n- wait' })],
          }),
        ),
    });
    renderTicketPage();

    const region = await screen.findByRole('region', { name: 'Activity' });
    expect((await within(region).findByText('this')).tagName).toBe('STRONG');
    expect(within(region).getByText('unplug').tagName).toBe('LI');
  });

  it('lets Support send an internal note', async () => {
    const fetchStub = await stubTicketApiAs(adminUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(staffActions)),
      'POST /api/tickets/12/comments': () =>
        Response.json(ticketWith(staffActions), { status: 201 }),
    });
    renderTicketPage();

    fireEvent.change(await screen.findByLabelText('Comment'), {
      target: { value: 'Checked the logs.' },
    });
    fireEvent.click(screen.getByLabelText('Internal note — only Support and Admin can see it'));
    fireEvent.click(screen.getByRole('button', { name: 'Add internal note' }));

    await waitFor(() =>
      expect(callsTo(fetchStub, 'POST', '/api/tickets/12/comments')).toHaveLength(1),
    );
    const sent = formOf(callsTo(fetchStub, 'POST', '/api/tickets/12/comments')[0][1]);
    expect(sent.get('isInternal')).toBe('true');
    expect(fileNames(sent)).toEqual([]);
  });

  describe('mentions', () => {
    const sam = { id: 3, fullName: 'Sam Support' };
    const bo = { id: 4, fullName: 'Bo Builder' };
    const ada = { id: 1, fullName: 'Ada Admin' };

    // Rita asked, Sam and Ada are assigned, Bo commented and Sam wrote a note with a
    // status change. Ada is the one looking at the page.
    const busyTicket = (actions: TicketActions) =>
      ticketWith(actions, {
        assignees: [sam, ada],
        comments: [makeComment({ id: 1, author: bo }), makeComment({ id: 2, author: ada })],
        events: [
          ...makeDetail().events,
          {
            id: 2,
            type: 'STATUS_CHANGED',
            details: { from: 'IN_PROGRESS', to: 'WAITING_ON_REQUESTER', closeReason: null },
            actor: sam,
            comment: 'Which floor?',
            createdAt: '2026-11-02T09:40:00.000Z',
          },
        ],
      });

    function suggestedFor(box: HTMLElement) {
      fireEvent.change(box, { target: { value: '' } });
      fireEvent.change(box, { target: { value: '@' } });
      const list = screen.getByRole('listbox', { name: 'Mention someone' });
      return within(list)
        .getAllByRole('option')
        .map((option) => option.textContent);
    }

    // What is always offered after the people: everyone, and everyone with a role.
    const everyone = [
      'all Everyone on this ticket',
      'Support Support on this ticket',
      'Admin Admins on this ticket',
    ];

    it('offers the people of the ticket, without the requester in an internal note', async () => {
      await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () => Response.json(busyTicket(staffActions)),
        'GET /api/groups/options': () => Response.json([{ id: 7, name: 'Network team' }]),
      });
      renderTicketPage();

      const box = await screen.findByLabelText('Comment');
      // Everyone once, and not Ada herself; then @all, the roles and the groups.
      expect(suggestedFor(box)).toEqual([
        'Rita Requester',
        'Sam Support',
        'Bo Builder',
        ...everyone,
        'Network team Group',
      ]);

      fireEvent.click(screen.getByLabelText('Internal note — only Support and Admin can see it'));
      expect(suggestedFor(box)).toEqual([
        'Sam Support',
        'Bo Builder',
        ...everyone,
        'Network team Group',
      ]);
    });

    it('offers the members of assigned groups, and groups to a requester too', async () => {
      await stubTicketApiAs(requesterUser, {
        'GET /api/tickets/12': () =>
          Response.json(
            ticketWith(requesterActions, {
              groups: [{ id: 7, name: 'Network team', isActive: true, members: [bo, sam] }],
            }),
          ),
        'GET /api/groups/options': () => Response.json([{ id: 7, name: 'Network team' }]),
      });
      renderTicketPage();

      const box = await screen.findByLabelText('Comment');
      expect(suggestedFor(box)).toEqual([
        'Bo Builder',
        'Sam Support',
        ...everyone,
        'Network team Group',
      ]);

      // Picking the group writes a mention of the group, by its id.
      fireEvent.change(box, { target: { value: '@net' } });
      fireEvent.keyDown(box, { key: 'Tab' });
      expect((box as HTMLTextAreaElement).value).toBe('[@Network team](mention:group:7) ');
    });

    it('leaves the requester out where only internal notes may be written', async () => {
      await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () =>
          Response.json(busyTicket({ ...noActions, canAddInternalNote: true })),
      });
      renderTicketPage();

      const box = await screen.findByLabelText('Comment');
      expect(suggestedFor(box)).toEqual(['Sam Support', 'Bo Builder', ...everyone]);
    });

    it('offers the requester in the note of a status change, which is public', async () => {
      await stubTicketApiAs(adminUser, {
        'GET /api/tickets/12': () =>
          Response.json(
            busyTicket({
              ...noActions,
              transitions: [{ to: 'RESOLVED', commentRequired: true, closeReasonRequired: false }],
            }),
          ),
      });
      renderTicketPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
      const dialog = await screen.findByRole('dialog', { name: 'Resolve' });
      expect(suggestedFor(within(dialog).getByLabelText('Comment'))).toEqual([
        'Rita Requester',
        'Sam Support',
        'Bo Builder',
        ...everyone,
      ]);
    });

    it('shows a mention in a comment as a highlighted name', async () => {
      await stubTicketApiAs(requesterUser, {
        'GET /api/tickets/12': () =>
          Response.json(
            ticketWith(noActions, {
              comments: [makeComment({ body: 'Thanks [@Sam Support](mention:3)!' })],
            }),
          ),
      });
      renderTicketPage();

      const region = await screen.findByRole('region', { name: 'Activity' });
      expect(within(region).getByText('@Sam Support').tagName).toBe('SPAN');
      expect(within(region).queryByRole('link')).toBeNull();
    });

    it('shows a mention of a group, @all or a role as a highlighted name too', async () => {
      await stubTicketApiAs(requesterUser, {
        'GET /api/tickets/12': () =>
          Response.json(
            ticketWith(noActions, {
              comments: [
                makeComment({
                  body: 'Hi [@Network team](mention:group:7), [@all](mention:all) and [@Admin](mention:role:ADMIN)',
                }),
              ],
            }),
          ),
      });
      renderTicketPage();

      const region = within(await screen.findByRole('region', { name: 'Activity' }));
      for (const name of ['@Network team', '@all', '@Admin']) {
        expect(region.getByText(name).tagName).toBe('SPAN');
      }
      expect(region.queryByRole('link')).toBeNull();
    });
  });

  it('checks the text and the files before calling the API', async () => {
    const fetchStub = await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(requesterActions)),
    });
    renderTicketPage();

    await screen.findByLabelText('Comment');
    choose('Files (optional)', [makeFile('tool.exe')]);
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));

    expect(await screen.findByText('Write a comment.')).toBeTruthy();
    expect(screen.getByText('"tool.exe" is not a file type that can be uploaded.')).toBeTruthy();
    expect(callsTo(fetchStub, 'POST', '/api/tickets/12/comments')).toHaveLength(0);
  });

  it('shows a file the API refused as too large next to the file picker', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(requesterActions)),
      'POST /api/tickets/12/comments': () =>
        apiError(413, 'PAYLOAD_TOO_LARGE', 'A file is larger than 10 MB.'),
    });
    renderTicketPage();

    fireEvent.change(await screen.findByLabelText('Comment'), { target: { value: 'Photo.' } });
    choose('Files (optional)', [makeFile('photo.png')]);
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));

    const message = await screen.findByText('A file is larger than 10 MB.');
    expect(screen.getByLabelText('Files (optional)').getAttribute('aria-describedby')).toContain(
      message.id,
    );
    // What was typed is still there, to send again.
    expect((screen.getByLabelText('Comment') as HTMLTextAreaElement).value).toBe(
      'Photo.\n![photo.png](attachment:photo.png)',
    );
  });

  it('shows a refused comment as a message in the form', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(requesterActions)),
      'POST /api/tickets/12/comments': () =>
        apiError(409, 'CONFLICT', 'This ticket is closed. It can no longer be commented on.'),
    });
    renderTicketPage();

    fireEvent.change(await screen.findByLabelText('Comment'), { target: { value: 'Hello?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'This ticket is closed. It can no longer be commented on.',
    );
  });
});

describe('the files on the ticket', () => {
  it('lists the files, and a failed download says why', async () => {
    const fetchStub = await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () =>
        Response.json(
          ticketWith(noActions, {
            attachments: [
              makeAttachment({ id: 5, fileName: 'report.pdf', mimeType: 'application/pdf' }),
            ],
          }),
        ),
      'GET /api/attachments/5/download': () => apiError(404, 'NOT_FOUND', 'Attachment not found.'),
    });
    renderTicketPage();

    const files = within(await screen.findByRole('region', { name: 'Files' }));
    expect(files.getByText('2 KB, added by').textContent).toBe('2 KB, added by Rita Requester');
    fireEvent.click(files.getByRole('button', { name: 'Download report.pdf' }));

    expect((await files.findByRole('alert')).textContent).toBe('Attachment not found.');
    expect(callsTo(fetchStub, 'GET', '/api/attachments/5/download')).toHaveLength(1);
  });

  it('is left out when there are no files and none may be added', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(noActions)),
    });
    renderTicketPage();

    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('region', { name: 'Files' })).toBeNull();
  });

  it('uploads files to the ticket when allowed', async () => {
    let ticket = ticketWith(staffActions);
    const fetchStub = await stubTicketApiAs(adminUser, {
      'GET /api/tickets/12': () => Response.json(ticket),
      'POST /api/tickets/12/attachments': () => {
        ticket = ticketWith(staffActions, {
          attachments: [makeAttachment({ fileName: 'manual.pdf' })],
        });
        return Response.json(ticket, { status: 201 });
      },
    });
    renderTicketPage();

    const files = within(await screen.findByRole('region', { name: 'Files' }));
    expect(files.getByText('No files yet.')).toBeTruthy();
    choose('Add files', [makeFile('manual.pdf')]);
    fireEvent.click(files.getByRole('button', { name: 'Upload' }));

    expect(await files.findByRole('button', { name: 'Download manual.pdf' })).toBeTruthy();
    const sent = formOf(callsTo(fetchStub, 'POST', '/api/tickets/12/attachments')[0][1]);
    expect(fileNames(sent)).toEqual(['manual.pdf']);
  });

  it('asks for a file before uploading', async () => {
    const fetchStub = await stubTicketApiAs(adminUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(staffActions)),
    });
    renderTicketPage();

    const files = within(await screen.findByRole('region', { name: 'Files' }));
    fireEvent.click(files.getByRole('button', { name: 'Upload' }));

    expect(await files.findByText('Choose at least one file.')).toBeTruthy();
    expect(callsTo(fetchStub, 'POST', '/api/tickets/12/attachments')).toHaveLength(0);
  });

  it('says when the files of a new ticket could not be attached', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWith(noActions)),
    });
    renderTicketPage('/tickets/12?attachmentError=1');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The ticket was created, but its files could not be attached. You can add them on this page.',
    );
  });
});

describe('pictures', () => {
  // Three pictures: one with the description (not placed in its text), and two on a
  // comment, one placed in its text and one not. Plus a PDF, which is no picture.
  function ticketWithPictures() {
    return ticketWith(requesterActions, {
      description: 'The printer shows an error.',
      attachments: [makeAttachment({ id: 21, fileName: 'printer.png' })],
      comments: [
        makeComment({
          id: 1,
          body: 'Here is the screen:\n\n![error screen.png](attachment:error%20screen.png)\n\nThanks.',
          attachments: [
            makeAttachment({ id: 22, fileName: 'error screen.png' }),
            makeAttachment({ id: 23, fileName: 'cable.jpg', mimeType: 'image/jpeg' }),
            makeAttachment({ id: 24, fileName: 'log.pdf', mimeType: 'application/pdf' }),
          ],
        }),
      ],
    });
  }

  async function renderWithPictures() {
    // Each picture is loaded with the access token and shown from a blob: address.
    vi.spyOn(URL, 'createObjectURL').mockImplementation(
      (blob) => `blob:${(blob as Blob).size}-${Math.random()}`,
    );
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const fetchStub = await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticketWithPictures()),
      'GET /api/attachments/21/download': () => new Response('png'),
      'GET /api/attachments/22/download': () => new Response('png'),
      'GET /api/attachments/23/download': () => new Response('jpg'),
    });
    renderTicketPage();
    await screen.findByRole('region', { name: 'Activity' });
    return fetchStub;
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows pictures in the text where they were placed, and the others below it', async () => {
    const fetchStub = await renderWithPictures();

    const activity = screen.getByRole('region', { name: 'Activity' });
    const placed = await within(activity).findByRole('button', { name: 'Open error screen.png' });
    // Placed inside the comment's text, between its two paragraphs.
    expect(placed.closest('p')?.previousElementSibling?.textContent).toBe('Here is the screen:');
    // The picture itself arrives a moment after its button (it is downloaded first).
    expect(await within(placed).findByRole('img')).toBeTruthy();
    // Not placed: below the text.
    const below = within(activity).getByRole('list', { name: 'Pictures' });
    expect(within(below).getByRole('button', { name: 'Open cable.jpg' })).toBeTruthy();
    // The description's picture shows with the description.
    const description = screen.getByRole('region', { name: 'Description' });
    expect(within(description).getByRole('button', { name: 'Open printer.png' })).toBeTruthy();
    // A PDF stays a file to download only, like every file in the lists.
    expect(within(activity).queryByRole('button', { name: 'Open log.pdf' })).toBeNull();
    expect(within(activity).getByRole('button', { name: 'Download log.pdf' })).toBeTruthy();
    expect(within(activity).getByRole('button', { name: 'Download cable.jpg' })).toBeTruthy();

    // Each picture is loaded once, with the access token.
    await waitFor(() =>
      expect(callsTo(fetchStub, 'GET', '/api/attachments/22/download')).toHaveLength(1),
    );
  });

  it('opens a picture large, and the arrows go through all pictures of the ticket', async () => {
    const fetchStub = await renderWithPictures();
    fireEvent.click(await screen.findByRole('button', { name: 'Open error screen.png' }));

    const viewer = screen.getByRole('dialog', { name: 'error screen.png' });
    expect(within(viewer).getByText('2 / 3')).toBeTruthy();
    await waitFor(() => expect(within(viewer).getByAltText('error screen.png')).toBeTruthy());
    // The viewer shows the picture already loaded for the comment.
    expect(callsTo(fetchStub, 'GET', '/api/attachments/22/download')).toHaveLength(1);

    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(screen.getByRole('dialog', { name: 'cable.jpg' })).toBeTruthy();
    // After the last comes the first again: the description's picture.
    fireEvent.click(screen.getByRole('button', { name: 'Next picture' }));
    expect(screen.getByRole('dialog', { name: 'printer.png' })).toBeTruthy();
    expect(screen.getByText('1 / 3')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('downloading all files', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sets a comment's files apart and offers them as one ZIP from two files on", async () => {
    const log = (id: number, fileName: string) =>
      makeAttachment({ id, fileName, mimeType: 'text/plain' });
    const fetchStub = await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/24': () =>
        Response.json(
          makeDetail({
            id: 24,
            actions: requesterActions,
            attachments: [log(31, 'a.log'), log(32, 'b.log')],
            comments: [
              makeComment({
                id: 7,
                body: 'Two logs.',
                attachments: [log(33, 'c.log'), log(34, 'd.log')],
              }),
              makeComment({ id: 8, body: 'One more.', attachments: [log(35, 'e.log')] }),
            ],
          }),
        ),
      'GET /api/attachments/33/download': () => new Response('c'),
      'GET /api/attachments/34/download': () => new Response('d'),
    });
    // Saving a file: record which name the browser would save it under.
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:zip');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    renderTicketPage('/tickets/24');

    const activity = await screen.findByRole('region', { name: 'Activity' });
    const [twoFiles, oneFile] = within(activity)
      .getAllByRole('listitem')
      .filter((item) => item.textContent?.includes('Files ('));
    // A comment's files get a heading under a line; one file needs no "Download all".
    expect(within(twoFiles!).getByText('Files (2)')).toBeTruthy();
    expect(within(oneFile!).getByText('Files (1)')).toBeTruthy();
    expect(within(oneFile!).queryByRole('button', { name: 'Download all' })).toBeNull();
    // The ticket's own files are under the section heading already.
    const ticketFiles = screen.getByRole('region', { name: 'Files' });
    expect(within(ticketFiles).queryByText('Files (2)')).toBeNull();
    expect(within(ticketFiles).getByRole('button', { name: 'Download all' })).toBeTruthy();

    fireEvent.click(within(twoFiles!).getByRole('button', { name: 'Download all' }));
    await waitFor(() => expect(saved).toEqual(['ticket-24-comment-7-files.zip']));
    expect(callsTo(fetchStub, 'GET', '/api/attachments/33/download')).toHaveLength(1);
    expect(callsTo(fetchStub, 'GET', '/api/attachments/34/download')).toHaveLength(1);
  });
});
