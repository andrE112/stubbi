import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { RequesterStats, StaffStats } from '@stubbi/shared';
import { adminUser, requesterUser, resetApiStub, stubApiAs } from '../../test/stubApi.ts';
import { UserProfilePage, userProfileLoader } from '../users/UserProfilePage.tsx';
import { ProfilePage, profileLoader } from './ProfilePage.tsx';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

const noClosed = {
  total: 0,
  solvedConfirmed: 0,
  solvedAutomatically: 0,
  duplicate: 0,
  invalid: 0,
  cancelled: 0,
};

const ritaStats: RequesterStats = {
  kind: 'requester',
  user: { ...requesterUser, isActive: true },
  open: { total: 3, NEW: 1, IN_PROGRESS: 0, WAITING_ON_REQUESTER: 2, RESOLVED: 0 },
  outcomes: { raised: 5, reopened: 1, closed: { ...noClosed, total: 2, invalid: 2 } },
};

const sam = { id: 3, fullName: 'Sam Support', email: 'sam@example.com', isActive: true };
const samStats: StaffStats = {
  kind: 'staff',
  user: { ...sam, role: 'SUPPORT' },
  active: {
    total: 4,
    NEW: 1,
    IN_PROGRESS: 2,
    WAITING_ON_REQUESTER: 1,
    oldestCreatedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
  },
  resolved: { total: 10, reopened: 2 },
  closed: { ...noClosed, total: 9, solvedConfirmed: 6, solvedAutomatically: 1, duplicate: 2 },
  speed: { firstReplyHours: 5.46, resolutionHours: 77 },
  activity: {
    publicReplies: 31,
    internalNotes: 7,
    closedPerWeek: Array.from({ length: 12 }, (_, index) => ({
      weekStart: new Date(Date.UTC(2026, 7, 17 + index * 7)).toISOString().slice(0, 10),
      count: index === 11 ? 3 : 0,
    })),
  },
};

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/profile', element: <ProfilePage />, loader: profileLoader },
      { path: '/users/:id', element: <UserProfilePage />, loader: userProfileLoader },
      { path: '/forbidden', element: <p>Forbidden page</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
}

/** A stat tile's value, found by its label. */
function tile(label: string) {
  return screen.getByText(label).nextElementSibling?.textContent;
}

describe('ProfilePage', () => {
  it('shows the name, email and role, and links to the change-password page', async () => {
    await stubApiAs(requesterUser, { 'GET /api/users/2/stats': () => Response.json(ritaStats) });
    renderAt('/profile');

    expect(await screen.findByText('Rita Requester')).toBeTruthy();
    expect(screen.getByText('rita@example.com')).toBeTruthy();
    expect(screen.getByText('Requester')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Change your password' });
    expect(link.getAttribute('href')).toBe('/change-password');
  });

  it("shows a requester's own numbers, with what waits for them linking to the list", async () => {
    await stubApiAs(requesterUser, { 'GET /api/users/2/stats': () => Response.json(ritaStats) });
    renderAt('/profile');

    await screen.findByRole('heading', { name: 'Statistics' });
    expect(tile('Open tickets')).toBe('3');
    expect(tile('Waiting on you')).toBe('2');
    expect(
      screen.getByRole('link', { name: "Answer Support's questions" }).getAttribute('href'),
    ).toBe('/tickets?status=WAITING_ON_REQUESTER');
    expect(tile('Tickets raised')).toBe('5');
    expect(tile('Reopened')).toBe('1');
    expect(screen.getByText('Invalid').nextElementSibling?.textContent).toBe('2');
  });
});

describe('ProfilePage when the statistics fail', () => {
  it('still shows the account and the password link, with a note instead of the numbers', async () => {
    await stubApiAs(requesterUser, {
      'GET /api/users/2/stats': () =>
        Response.json({ error: { code: 'INTERNAL', message: 'Boom.' } }, { status: 500 }),
    });
    renderAt('/profile');

    expect(await screen.findByText('Rita Requester')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Change your password' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/could not be loaded/);
  });
});

describe('UserProfilePage (admins)', () => {
  it("shows another person's account and staff numbers", async () => {
    await stubApiAs(adminUser, { 'GET /api/users/3/stats': () => Response.json(samStats) });
    renderAt('/users/3');

    expect(await screen.findByRole('heading', { level: 1, name: 'Sam Support' })).toBeTruthy();
    expect(screen.getByText('sam@example.com')).toBeTruthy();
    expect(tile('Active tickets')).toBe('4');
    expect(tile('Oldest active ticket')).toBe('3 days');
    expect(tile('Resolved')).toBe('10');
    expect(screen.getByText('2 reopened by the requester afterwards')).toBeTruthy();
    expect(
      screen.getByText('Solved, confirmed by the requester').nextElementSibling?.textContent,
    ).toBe('6');
    expect(screen.getByText('Duplicate').nextElementSibling?.textContent).toBe('2');
    expect(tile('Average time to the first reply')).toBe('5.5 hours');
    expect(tile('Average time to resolve')).toBe('3.2 days');
    expect(tile('Internal notes written')).toBe('7');
    expect(screen.getByText(/1 new · 2 in progress · 1 waiting on requester/)).toBeTruthy();
    // Not their own profile: no links into the admin's own ticket list.
    expect(screen.queryByRole('link', { name: '2 in progress' })).toBeNull();

    // The weekly chart, with every number also in its table.
    const chart = screen.getByRole('figure', { name: 'Tickets closed per week, last 12 weeks' });
    const rows = within(chart).getAllByRole('row');
    expect(rows).toHaveLength(13);
    expect(rows.at(-1)!.textContent).toMatch(/3$/);
  });

  it('sends everybody else to the forbidden page', async () => {
    await stubApiAs(requesterUser, {});
    renderAt('/users/3');
    expect(await screen.findByText('Forbidden page')).toBeTruthy();
  });
});
