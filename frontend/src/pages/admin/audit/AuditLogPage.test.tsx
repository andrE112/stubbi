import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { AuditLogEntry } from '@stubbi/shared';
import { AuthProvider } from '../../../auth/AuthContext.tsx';
import {
  adminUser,
  callsTo,
  requesterUser,
  resetApiStub,
  stubApiAs,
} from '../../../test/stubApi.ts';
import type { StubbedEndpoints } from '../../../test/stubApi.ts';
import { AuditLogPage, auditLogLoader } from './AuditLogPage.tsx';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

const created: AuditLogEntry = {
  id: 3,
  createdAt: '2026-12-20T09:30:00.000Z',
  actor: { id: 1, fullName: 'Ada Admin' },
  action: 'USER_CREATED',
  subject: { type: 'User', id: 7, name: 'Tess Tester' },
  note: 'tess@example.com, Support',
};
const deleted: AuditLogEntry = {
  ...created,
  id: 2,
  actor: null,
  action: 'TICKET_DELETED',
  subject: { type: 'Ticket', id: 42, name: 'Printer jams' },
  note: null,
};
const targets: AuditLogEntry = {
  ...created,
  id: 1,
  action: 'SLA_TARGETS_UPDATED',
  subject: { type: 'SlaTarget', id: 0, name: null },
  note: 'Urgent: first response 1 h → 2 h',
};

function logWith(items: AuditLogEntry[], total = items.length): StubbedEndpoints {
  return {
    'GET /api/audit-log': () => Response.json({ items, page: 1, pageSize: 20, total }),
  };
}

function renderAt(path = '/admin/audit-log') {
  const router = createMemoryRouter(
    [
      { path: '/admin/audit-log', element: <AuditLogPage />, loader: auditLogLoader },
      { path: '/forbidden', element: <p>Forbidden page</p> },
    ],
    { initialEntries: [path] },
  );
  // The AuthProvider tells UserName that an admin is looking, so names are links.
  render(
    <AuthProvider initialUser={adminUser}>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return router;
}

describe('AuditLogPage', () => {
  it('sends everyone but an admin away, without asking for the log', async () => {
    const fetchStub = await stubApiAs(requesterUser, logWith([]));
    renderAt();
    expect(await screen.findByText('Forbidden page')).toBeTruthy();
    expect(callsTo(fetchStub, 'GET', '/api/audit-log')).toHaveLength(0);
  });

  it('lists who did what to whom', async () => {
    await stubApiAs(adminUser, logWith([created, deleted, targets]));
    renderAt();

    const table = within(await screen.findByRole('table', { name: 'Audit log' }));
    const rows = table.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);

    const first = within(rows[0]!);
    expect(first.getByText('Account created')).toBeTruthy();
    expect(first.getByRole('link', { name: 'Ada Admin' }).getAttribute('href')).toBe('/users/1');
    expect(first.getByRole('link', { name: 'Tess Tester' }).getAttribute('href')).toBe('/users/7');
    expect(first.getByText('tess@example.com, Support')).toBeTruthy();

    expect(within(rows[1]!).getByText('Deleted account')).toBeTruthy();
    expect(within(rows[1]!).getByText('Ticket #42: Printer jams')).toBeTruthy();
    expect(within(rows[2]!).getByText('Default SLA times')).toBeTruthy();
  });

  it('filters through the address, and clears again', async () => {
    const fetchStub = await stubApiAs(adminUser, logWith([created]));
    const router = renderAt();

    fireEvent.change(await screen.findByLabelText('Action'), {
      target: { value: 'USER_CREATED' },
    });
    fireEvent.change(screen.getByLabelText('Done by'), { target: { value: 'ada' } });
    fireEvent.change(screen.getByLabelText('From (UTC)'), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));

    fireEvent.click(await screen.findByRole('link', { name: 'Clear' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    await waitFor(() =>
      expect((screen.getByLabelText('Action') as HTMLSelectElement).value).toBe(''),
    );

    const queries = callsTo(fetchStub, 'GET', '/api/audit-log').map(
      ([input]) => new URL(input, 'http://localhost').search,
    );
    expect(queries).toEqual([
      '?page=1&pageSize=20&sort=createdAt&order=desc',
      // An empty field ("To") is not sent.
      '?page=1&pageSize=20&action=USER_CREATED&q=ada&from=2026-12-01&sort=createdAt&order=desc',
      '?page=1&pageSize=20&sort=createdAt&order=desc',
    ]);
  });

  it('sorts by a column heading, and keeps the sort when filtering', async () => {
    const fetchStub = await stubApiAs(adminUser, logWith([created]));
    const router = renderAt();

    fireEvent.click(await screen.findByRole('button', { name: /^Done by/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?sort=actor&order=asc'));
    fireEvent.change(screen.getByLabelText('Done by'), { target: { value: 'ada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(callsTo(fetchStub, 'GET', '/api/audit-log')).toHaveLength(3));
    const [lastUrl] = callsTo(fetchStub, 'GET', '/api/audit-log').at(-1)!;
    expect(lastUrl).toContain('q=ada&sort=actor&order=asc');
  });

  it('says why days in the wrong order cannot be used, without asking the API', async () => {
    const fetchStub = await stubApiAs(adminUser, logWith([]));
    renderAt('/admin/audit-log?from=2026-12-02&to=2026-12-01');
    expect(await screen.findByText('The last day must not be before the first day.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(callsTo(fetchStub, 'GET', '/api/audit-log')).toHaveLength(0);
  });

  it('tells an empty log from filters without a match', async () => {
    await stubApiAs(adminUser, logWith([]));
    renderAt();
    expect(await screen.findByText('Nothing has been recorded yet.')).toBeTruthy();
    cleanup();
    renderAt('/admin/audit-log?q=nobody');
    expect(await screen.findByText('No entries match these filters.')).toBeTruthy();
  });
});
