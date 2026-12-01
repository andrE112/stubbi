import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const FAST = [
  { priority: 'URGENT', responseMinutes: 15, resolutionMinutes: 240 },
  { priority: 'HIGH', responseMinutes: 60, resolutionMinutes: 480 },
  { priority: 'MEDIUM', responseMinutes: 240, resolutionMinutes: 1440 },
  { priority: 'LOW', responseMinutes: 480, resolutionMinutes: 4320 },
];

const CATEGORIES = [
  { id: 3, name: 'Security', isActive: true, team: null },
  { id: 4, name: 'Hardware', isActive: true, team: null },
  { id: 5, name: 'Old printers', isActive: false, team: null },
  { id: 6, name: 'Network', isActive: true, team: null },
];

/** The endpoints every load of the page asks: by default, Security has its own table. */
function slaApi(
  categoryTables = [{ category: { id: 3, name: 'Security', isActive: true }, targets: FAST }],
) {
  return {
    'GET /api/sla-targets': () => Response.json(defaults),
    'GET /api/sla-targets/categories': () => Response.json(categoryTables),
    'GET /api/categories': () => Response.json(CATEGORIES),
  };
}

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
/** The default table's section; each category's table has its own. */
const defaultTable = () => within(screen.getByRole('region', { name: 'Default times' }));

describe('SlaTargetsPage', () => {
  it('shows the targets in hours, one row per priority', async () => {
    await stubApiAs(adminUser, { ...slaApi() });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'SLA targets' })).toBeTruthy();
    expect(field('Urgent: first response, hours').value).toBe('1');
    expect(field('Urgent: resolution, hours').value).toBe('8');
    expect(field('Low: resolution, hours').value).toBe('120');
  });

  it('saves all four, in minutes', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      ...slaApi(),
      'PUT /api/sla-targets': ({ init }) =>
        Response.json((bodyOf(init) as { targets: unknown[] }).targets),
    });
    renderPage();

    fireEvent.change(await screen.findByLabelText('Urgent: first response, hours'), {
      target: { value: '0.5' },
    });
    // The live region is there, empty, before saving, so the message is read out.
    expect(defaultTable().getByRole('status').textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Save targets' }));

    await waitFor(() =>
      expect(defaultTable().getByRole('status').textContent).toMatch(/were saved/),
    );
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
      ...slaApi(),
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
      ...slaApi(),
      'PUT /api/sla-targets': () => apiError(500, 'INTERNAL_ERROR', 'Something went wrong.'),
    });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Save targets' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Something went wrong.'),
    );
  });

  it("shows each category's own table, its fields named after the category", async () => {
    await stubApiAs(adminUser, { ...slaApi() });
    renderPage();

    const security = await screen.findByRole('region', { name: 'Security' });
    expect(
      within(security).getByLabelText<HTMLInputElement>('Security, Urgent: first response, hours')
        .value,
    ).toBe('0.25');
    // The default table's fields keep their plain names.
    expect(field('Urgent: first response, hours').value).toBe('1');
  });

  it("saves a category's table, in minutes", async () => {
    const fetchStub = await stubApiAs(adminUser, {
      ...slaApi(),
      'PUT /api/sla-targets/categories/3': ({ init }) =>
        Response.json({
          category: { id: 3, name: 'Security', isActive: true },
          targets: (bodyOf(init) as { targets: unknown[] }).targets,
        }),
    });
    renderPage();

    fireEvent.change(await screen.findByLabelText('Security, High: resolution, hours'), {
      target: { value: '6' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save times for Security' }));

    await screen.findByText('The times for Security were saved.');
    const [, init] = callsTo(fetchStub, 'PUT', '/api/sla-targets/categories/3')[0]!;
    const { targets } = bodyOf(init) as { targets: typeof FAST };
    expect(targets.find((target) => target.priority === 'HIGH')).toEqual({
      priority: 'HIGH',
      responseMinutes: 60,
      resolutionMinutes: 360,
    });
  });

  it('gives a category its own table, starting as a copy of the default one', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      ...slaApi(),
      'PUT /api/sla-targets/categories/6': ({ init }) =>
        Response.json({
          category: { id: 6, name: 'Network', isActive: true },
          targets: (bodyOf(init) as { targets: unknown[] }).targets,
        }),
    });
    renderPage();

    const choice = await screen.findByLabelText<HTMLSelectElement>('Add times for a category');
    // Only active categories without their own table can be chosen.
    expect([...choice.options].map((option) => option.text)).toEqual(['Hardware', 'Network']);
    fireEvent.change(choice, { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add times' }));

    await waitFor(() =>
      expect(callsTo(fetchStub, 'PUT', '/api/sla-targets/categories/6')).toHaveLength(1),
    );
    const [, init] = callsTo(fetchStub, 'PUT', '/api/sla-targets/categories/6')[0]!;
    expect(bodyOf(init)).toEqual({ targets: defaults });
  });

  it('lets a category use the default times again', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      ...slaApi(),
      'DELETE /api/sla-targets/categories/3': () => new Response(null, { status: 204 }),
    });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Security: use the default times' }));
    await waitFor(() =>
      expect(callsTo(fetchStub, 'DELETE', '/api/sla-targets/categories/3')).toHaveLength(1),
    );
  });

  it('says when no category has its own times', async () => {
    await stubApiAs(adminUser, { ...slaApi([]) });
    renderPage();
    expect(await screen.findByText('No category has its own times yet.')).toBeTruthy();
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
