import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { ReportSummary } from '@stubbi/shared';
import {
  adminUser,
  apiError,
  callsTo,
  requesterUser,
  resetApiStub,
  stubApiAs,
} from '../../../test/stubApi.ts';
import type { StubbedEndpoints } from '../../../test/stubApi.ts';
import { ReportsPage, reportsLoader } from './ReportsPage.tsx';

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await resetApiStub();
});

/** A report for whatever range was asked for, with three days on its time line. */
function reportFor(url: URL): ReportSummary {
  return {
    from: url.searchParams.get('from')!,
    to: url.searchParams.get('to')!,
    step: 'day',
    totals: { created: 12, resolved: 9, closedWithoutSolution: 2 },
    series: [
      { start: '2026-10-01', created: 4, resolved: 1 },
      { start: '2026-10-02', created: 6, resolved: 3 },
      { start: '2026-10-03', created: 2, resolved: 5 },
    ],
    averages: { firstReplyHours: 5.46, resolutionHours: 77 },
    createdByPriority: { LOW: 2, MEDIUM: 6, HIGH: 3, URGENT: 1 },
    createdByCategory: [
      { category: { id: 1, name: 'Hardware' }, count: 8 },
      { category: { id: 2, name: 'Software' }, count: 4 },
    ],
    sla: { response: { onTime: 17, late: 3 }, resolution: { onTime: 0, late: 0 } },
    satisfaction: { count: 4, average: 4.3, byStars: [0, 0, 1, 1, 2] },
  };
}

const summary: StubbedEndpoints = {
  'GET /api/reports/summary': ({ url }) => Response.json(reportFor(url)),
};

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/admin/reports', element: <ReportsPage />, loader: reportsLoader },
      { path: '/forbidden', element: <p>Forbidden page</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
}

/** A stat tile's value, found by its label. */
function tile(label: string) {
  // The chart's legend says "Created" too: a tile's label is a <dt>.
  const term = screen.getAllByText(label).find((element) => element.tagName === 'DT');
  return term?.nextElementSibling?.textContent;
}

/** The ranges the page asked the API for, as "from..to". */
function askedFor(fetchStub: Awaited<ReturnType<typeof stubApiAs>>) {
  return callsTo(fetchStub, 'GET', '/api/reports/summary').map(([input]) => {
    const params = new URL(input, 'http://localhost').searchParams;
    return `${params.get('from')}..${params.get('to')}`;
  });
}

describe('ReportsPage', () => {
  it('shows the report for a typed range: totals, averages, time line and breakdowns', async () => {
    await stubApiAs(adminUser, summary);
    renderAt('/admin/reports?from=2026-10-01&to=2026-10-03');

    expect(await screen.findByRole('heading', { name: 'Reports' })).toBeTruthy();
    expect(tile('Created')).toBe('12');
    expect(tile('Resolved')).toBe('9');
    expect(tile('Closed without a solution')).toBe('2');
    expect(tile('Average time to the first reply')).toBe('5.5 hours');
    expect(tile('Average time to resolve')).toBe('3.2 days');
    expect(screen.getByText(/\(3 days\)/)).toBeTruthy();

    // The time line, with every number in its table.
    const chart = within(
      screen.getByRole('figure', { name: 'Tickets created and resolved per day' }),
    );
    const rows = chart.getAllByRole('row', { hidden: true });
    expect(rows).toHaveLength(4);
    expect(rows[0]!.textContent).toBe('DayCreatedResolved');
    expect(rows[2]!.textContent).toMatch(/63$/);

    const bars = (title: string) =>
      within(screen.getByRole('figure', { name: title }))
        .getAllByRole('listitem')
        .map((row) => row.textContent);
    expect(bars('Created tickets by priority')).toEqual(['Urgent1', 'High3', 'Medium6', 'Low2']);
    expect(bars('Created tickets by category')).toEqual(['Hardware8', 'Software4']);

    // SLA compliance: a share with its count, and a dash when there is nothing to count.
    expect(tile('First response on time')).toBe('85% (17 of 20)');
    expect(tile('Resolved on time')).toBe('–');

    // Satisfaction: the average as stars and a number, and how many ratings per star.
    expect(tile('Average rating')).toBe('★★★★★ 4.3 of 5');
    expect(screen.getByRole('img', { name: '4.3 of 5 stars' })).toBeTruthy();
    expect(bars('Ratings by stars')).toEqual([
      '5 stars2',
      '4 stars1',
      '3 stars1',
      '2 stars0',
      '1 star0',
    ]);

    // The two date fields show the range in use; no preset is marked.
    expect(screen.getByLabelText<HTMLInputElement>('From').value).toBe('2026-10-01');
    expect(screen.getByLabelText<HTMLInputElement>('To').value).toBe('2026-10-03');
    expect(screen.queryByRole('link', { current: true })).toBeNull();
  });

  it('starts with the last 30 days, and a preset loads its range', async () => {
    const fetchStub = await stubApiAs(adminUser, summary);
    renderAt('/admin/reports');

    const range = within(await screen.findByRole('navigation', { name: 'Range' }));
    expect(range.getByRole('link', { current: true }).textContent).toBe('Last 30 days');

    fireEvent.click(range.getByRole('link', { name: 'Last 7 days' }));
    await waitFor(() =>
      expect(range.getByRole('link', { current: true }).textContent).toBe('Last 7 days'),
    );

    const [thirty, seven] = askedFor(fetchStub);
    const days = (asked: string) => {
      const [from, to] = asked.split('..');
      return (Date.parse(to!) - Date.parse(from!)) / (24 * 60 * 60 * 1000) + 1;
    };
    expect(days(thirty!)).toBe(30);
    expect(days(seven!)).toBe(7);
  });

  it('explains a range that can not be used, without asking the API', async () => {
    const fetchStub = await stubApiAs(adminUser, summary);
    renderAt('/admin/reports?from=2026-10-31&to=2026-10-01');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The last day must not be before the first day.',
    );
    expect(askedFor(fetchStub)).toEqual([]);
    expect(screen.queryByRole('figure')).toBeNull();
    // What was typed is still there to be corrected.
    expect(screen.getByLabelText<HTMLInputElement>('From').value).toBe('2026-10-31');
  });

  it('exports the tickets of the range in use as a file', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      ...summary,
      'GET /api/reports/tickets.csv': () =>
        new Response('Number,Title\r\n1,Printer\r\n', {
          headers: {
            'Content-Type': 'text/csv',
            // The API names the file; the page saves it under that name.
            'Content-Disposition':
              'attachment; filename="stubbi-tickets-2026-10-01-to-2026-10-03.csv"',
          },
        }),
    });
    // jsdom can't save files: watch the link the page clicks to hand the file over.
    URL.createObjectURL = vi.fn(() => 'blob:report');
    URL.revokeObjectURL = vi.fn();
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    renderAt('/admin/reports?from=2026-10-01&to=2026-10-03');

    fireEvent.click(await screen.findByRole('button', { name: 'Export these tickets (CSV)' }));

    await waitFor(() => expect(saved).toEqual(['stubbi-tickets-2026-10-01-to-2026-10-03.csv']));
    const [input] = callsTo(fetchStub, 'GET', '/api/reports/tickets.csv')[0]!;
    expect(input).toBe('/api/reports/tickets.csv?from=2026-10-01&to=2026-10-03');
  });

  it('says so when the export failed', async () => {
    await stubApiAs(adminUser, {
      ...summary,
      'GET /api/reports/tickets.csv': () => apiError(500, 'INTERNAL_ERROR', 'Boom.'),
    });
    renderAt('/admin/reports?from=2026-10-01&to=2026-10-03');

    fireEvent.click(await screen.findByRole('button', { name: 'Export these tickets (CSV)' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be created/);
  });

  it('sends everybody but admins to the forbidden page', async () => {
    await stubApiAs(requesterUser, {});
    renderAt('/admin/reports');
    expect(await screen.findByText('Forbidden page')).toBeTruthy();
  });
});
