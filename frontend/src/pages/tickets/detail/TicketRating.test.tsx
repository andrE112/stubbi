import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { TicketDetail } from '@stubbi/shared';
import { adminUser, bodyOf, callsTo, requesterUser, resetApiStub } from '../../../test/stubApi.ts';
import { makeDetail, noActions, stubTicketApiAs } from '../../../test/ticketFixtures.ts';
import { TicketDetailPage, ticketLoader } from './TicketDetailPage.tsx';
import { ticketAction } from './ticketAction.ts';

// The satisfaction rating on the ticket page (F-23).

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

function renderTicketPage() {
  const router = createMemoryRouter(
    [
      {
        path: '/tickets/:id',
        element: <TicketDetailPage />,
        loader: ticketLoader,
        action: ticketAction,
      },
    ],
    { initialEntries: ['/tickets/12'] },
  );
  render(<RouterProvider router={router} />);
}

/** Rita's resolved ticket, which she may rate. */
const rateable = (): TicketDetail =>
  makeDetail({ status: 'RESOLVED', actions: { ...noActions, canRate: true } });

const rated = (): TicketDetail =>
  makeDetail({
    status: 'CLOSED',
    rating: { rating: 4, comment: 'Quick and friendly.', ratedAt: '2026-11-03T09:00:00.000Z' },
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
        type: 'RATED',
        details: { rating: 4 },
        actor: { id: 2, fullName: 'Rita Requester' },
        comment: null,
        createdAt: '2026-11-03T09:00:00.000Z',
      },
    ],
  });

describe('rating a ticket', () => {
  it('lets the requester choose stars, add a comment and send', async () => {
    let ticket = rateable();
    const fetchStub = await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(ticket),
      'POST /api/tickets/12/rating': () => {
        ticket = rated();
        return Response.json(ticket);
      },
    });
    renderTicketPage();

    const form = await screen.findByRole('region', {
      name: 'How happy are you with the solution?',
    });
    fireEvent.click(within(form).getByRole('radio', { name: 'Happy, 4 of 5 stars' }));
    fireEvent.change(within(form).getByLabelText('Comment (optional)'), {
      target: { value: 'Quick and friendly.' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Send rating' }));

    // Afterwards the page shows her rating instead of the form.
    const given = await screen.findByRole('region', { name: 'Your rating' });
    expect(within(given).getByRole('img', { name: '4 of 5 stars' })).toBeTruthy();
    expect(within(given).getByText('Quick and friendly.')).toBeTruthy();
    expect(bodyOf(callsTo(fetchStub, 'POST', '/api/tickets/12/rating')[0]![1])).toEqual({
      rating: 4,
      comment: 'Quick and friendly.',
    });
  });

  it('asks for stars before sending anything', async () => {
    const fetchStub = await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(rateable()),
    });
    renderTicketPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Send rating' }));
    expect(await screen.findByText('Choose from 1 to 5 stars.')).toBeTruthy();
    expect(callsTo(fetchStub, 'POST', '/api/tickets/12/rating')).toHaveLength(0);
  });

  it('shows the team the rating and the history entry, and no form', async () => {
    await stubTicketApiAs(adminUser, {
      'GET /api/tickets/12': () => Response.json(rated()),
    });
    renderTicketPage();

    const given = await screen.findByRole('region', { name: 'Satisfaction' });
    expect(within(given).getByText(/4 of 5 from Rita Requester/)).toBeTruthy();
    expect(screen.getByText(/rated the solution/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send rating' })).toBeNull();
  });

  it('shows nothing while there is no rating and no right to give one', async () => {
    await stubTicketApiAs(requesterUser, {
      'GET /api/tickets/12': () => Response.json(makeDetail({ status: 'IN_PROGRESS' })),
    });
    renderTicketPage();

    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('region', { name: /rating|happy|Satisfaction/i })).toBeNull();
  });
});
