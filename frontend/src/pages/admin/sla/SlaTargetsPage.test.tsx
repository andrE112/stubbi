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
import {
  SlaTargetsPage,
  slaTargetsAction,
  slaTargetsLoader,
  toHours,
  toMinutes,
} from './SlaTargetsPage.tsx';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

const defaults = [
  { priority: 'URGENT', responseMinutes: 60, resolutionMinutes: 480 },
  { priority: 'HIGH', responseMinutes: 240, resolutionMinutes: 1440 },
  { priority: 'MEDIUM', responseMinutes: 480, resolutionMinutes: 4320 },
  { priority: 'LOW', responseMinutes: 1440, resolutionMinutes: 7200 },
];

function renderPage() {
  const router = createMemoryRouter(
    [
      {
        path: '/admin/sla',
        element: <SlaTargetsPage />,
        loader: slaTargetsLoader,
        action: slaTargetsAction,
      },
      { path: '/forbidden', element: <p>Forbidden page</p> },
    ],
    { initialEntries: ['/admin/sla'] },
  );
  render(<RouterProvider router={router} />);
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);

describe('SlaTargetsPage', () => {
  it('shows the targets in hours, one row per priority', async () => {
    await stubApiAs(adminUser, { 'GET /api/sla-targets': () => Response.json(defaults) });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'SLA targets' })).toBeTruthy();
    expect(field('Urgent: first response, hours').value).toBe('1');
    expect(field('Urgent: resolution, hours').value).toBe('8');
    expect(field('Low: resolution, hours').value).toBe('120');
  });

  it('saves all four, in minutes', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/sla-targets': () => Response.json(defaults),
      'PUT /api/sla-targets': ({ init }) =>
        Response.json((bodyOf(init) as { targets: unknown[] }).targets),
    });
    renderPage();

    fireEvent.change(await screen.findByLabelText('Urgent: first response, hours'), {
      target: { value: '0.5' },
    });
    // The live region is there, empty, before saving, so the message is read out.
    expect(screen.getByRole('status').textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Save targets' }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/were saved/));
    const [, init] = callsTo(fetchStub, 'PUT', '/api/sla-targets')[0]!;
    const { targets } = bodyOf(init) as { targets: typeof defaults };
    expect(targets.find((target) => target.priority === 'URGENT')).toEqual({
      priority: 'URGENT',
      responseMinutes: 30,
      resolutionMinutes: 480,
    });
    expect(targets).toHaveLength(4);
  });

  it('explains a mistake without asking the API', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/sla-targets': () => Response.json(defaults),
    });
    renderPage();

    // Resolving faster than answering makes no sense.
    fireEvent.change(await screen.findByLabelText('High: resolution, hours'), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save targets' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'High: The time to resolve must not be shorter than the time to the first response.',
    );
    expect(callsTo(fetchStub, 'PUT', '/api/sla-targets')).toHaveLength(0);
  });

  it("shows the API's message when saving failed", async () => {
    await stubApiAs(adminUser, {
      'GET /api/sla-targets': () => Response.json(defaults),
      'PUT /api/sla-targets': () => apiError(500, 'INTERNAL_ERROR', 'Something went wrong.'),
    });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Save targets' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Something went wrong.'),
    );
  });

  it('sends everybody but admins to the forbidden page', async () => {
    await stubApiAs(requesterUser, {});
    renderPage();
    expect(await screen.findByText('Forbidden page')).toBeTruthy();
  });
});

describe('toHours and toMinutes', () => {
  it('turn minutes into hours for the form, and back', () => {
    expect(toHours(60)).toBe('1');
    expect(toHours(90)).toBe('1.5');
    expect(toHours(15)).toBe('0.25');
    expect(toMinutes('0.25')).toBe(15);
    expect(toMinutes('8')).toBe(480);
    expect(toMinutes('')).toBeNaN();
    expect(toMinutes('abc')).toBeNaN();
  });
});
