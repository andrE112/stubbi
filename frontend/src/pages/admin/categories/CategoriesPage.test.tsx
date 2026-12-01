import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Category } from '@stubbi/shared';
import {
  adminUser,
  apiError,
  bodyOf,
  callsTo,
  requesterUser,
  resetApiStub,
  stubApiAs,
} from '../../../test/stubApi.ts';
import { CategoriesPage, categoriesLoader } from './CategoriesPage.tsx';
import { categoriesAction } from './categoriesAction.ts';
import { skipReloadOnSort } from '../../../lists/sorting.ts';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

function renderCategoriesPage() {
  const router = createMemoryRouter(
    [
      {
        path: '/admin/categories',
        element: <CategoriesPage />,
        loader: categoriesLoader,
        action: categoriesAction,
        shouldRevalidate: skipReloadOnSort,
      },
      { path: '/forbidden', element: <p>Forbidden page</p> },
    ],
    { initialEntries: ['/admin/categories'] },
  );
  render(<RouterProvider router={router} />);
}

const TEAMS = [{ id: 7, name: 'Network team' }];

// A fake category list that the stubbed endpoints change, like the real API would, so
// the page can be seen reloading it after an action.
function fakeCategoryApi(categories: Category[], ownSlaIds: number[] = []) {
  return {
    'GET /api/categories': () => Response.json(categories),
    // The categories with their own SLA times (ADR-013).
    'GET /api/sla-targets/categories': () =>
      Response.json(
        categories
          .filter((category) => ownSlaIds.includes(category.id))
          .map(({ id, name, isActive }) => ({
            category: { id, name, isActive },
            targets: [
              { priority: 'URGENT', responseMinutes: 15, resolutionMinutes: 240 },
              { priority: 'HIGH', responseMinutes: 60, resolutionMinutes: 480 },
              { priority: 'MEDIUM', responseMinutes: 240, resolutionMinutes: 1440 },
              { priority: 'LOW', responseMinutes: 480, resolutionMinutes: 4320 },
            ],
          })),
      ),
    // The active groups a category can send its new tickets to (F-24).
    'GET /api/groups/options': () => Response.json(TEAMS),
    'POST /api/categories': ({ init }: { init?: RequestInit }) => {
      const { name, teamId } = bodyOf(init) as { name: string; teamId: number | null };
      const team = TEAMS.find((candidate) => candidate.id === teamId) ?? null;
      const created = { id: 10, name, isActive: true, team };
      categories.push(created);
      return Response.json(created, { status: 201 });
    },
    'PATCH /api/categories/1': ({ init }: { init?: RequestInit }) => {
      const { teamId, ...fields } = bodyOf(init) as { teamId?: number | null };
      Object.assign(categories[0]!, fields);
      if (teamId !== undefined) {
        categories[0]!.team = TEAMS.find((candidate) => candidate.id === teamId) ?? null;
      }
      return Response.json(categories[0]);
    },
  };
}

describe('CategoriesPage', () => {
  it('lists all categories, including deactivated ones', async () => {
    const fetchStub = await stubApiAs(
      adminUser,
      fakeCategoryApi([
        { id: 1, name: 'Network', isActive: true, team: null },
        { id: 2, name: 'Old printers', isActive: false, team: null },
      ]),
    );
    renderCategoriesPage();

    const table = within(await screen.findByRole('table', { name: 'Categories' }));
    expect(table.getByText('Network')).toBeTruthy();
    expect(table.getByText('Old printers')).toBeTruthy();
    expect(table.getByText('Active')).toBeTruthy();
    expect(table.getByText('Inactive')).toBeTruthy();
    expect(callsTo(fetchStub, 'GET', '/api/categories')[0][0]).toBe(
      '/api/categories?includeInactive=true',
    );
  });

  it('notes the categories that have their own SLA times', async () => {
    await stubApiAs(
      adminUser,
      fakeCategoryApi(
        [
          { id: 1, name: 'Security', isActive: true, team: null },
          { id: 2, name: 'Network', isActive: true, team: null },
        ],
        [1],
      ),
    );
    renderCategoriesPage();

    const table = within(await screen.findByRole('table', { name: 'Categories' }));
    const securityRow = within(table.getByText('Security').closest('tr')!);
    const networkRow = within(table.getByText('Network').closest('tr')!);
    expect(securityRow.getByText('Own SLA')).toBeTruthy();
    expect(networkRow.queryByText('Own SLA')).toBeNull();
  });

  it('sorts by name or status when a column heading is clicked, on the page itself', async () => {
    const fetchStub = await stubApiAs(
      adminUser,
      fakeCategoryApi([
        { id: 1, name: 'network', isActive: true, team: null },
        { id: 2, name: 'Old printers', isActive: false, team: null },
        { id: 3, name: 'Accounts', isActive: true, team: null },
      ]),
    );
    renderCategoriesPage();
    const table = await screen.findByRole('table', { name: 'Categories' });
    const names = () =>
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => row.firstElementChild?.textContent);

    // By name, A to Z, ignoring upper and lower case.
    expect(names()).toEqual(['Accounts', 'network', 'Old printers']);
    fireEvent.click(within(table).getByRole('button', { name: 'Name' }));
    await waitFor(() => expect(names()).toEqual(['Old printers', 'network', 'Accounts']));

    fireEvent.click(within(table).getByRole('button', { name: 'Status' }));
    await waitFor(() => expect(names()).toEqual(['network', 'Accounts', 'Old printers']));
    expect(
      within(table).getByRole('columnheader', { name: 'Status' }).getAttribute('aria-sort'),
    ).toBe('ascending');
    // Sorting happens on the page: the list was loaded only once.
    expect(callsTo(fetchStub, 'GET', '/api/categories')).toHaveLength(1);
  });

  it('shows an empty state when there are no categories', async () => {
    await stubApiAs(adminUser, fakeCategoryApi([]));
    renderCategoriesPage();

    expect(await screen.findByText('There are no categories yet.')).toBeTruthy();
  });

  it('adds a category and shows it in the list', async () => {
    const fetchStub = await stubApiAs(
      adminUser,
      fakeCategoryApi([{ id: 1, name: 'Network', isActive: true, team: null }]),
    );
    renderCategoriesPage();

    const input = (await screen.findByLabelText('Name')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Hardware' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add category' }));

    // The new category comes back with the reloaded list ...
    expect(await screen.findByText('Hardware')).toBeTruthy();
    // ... the API got exactly the name that was typed ...
    const posts = callsTo(fetchStub, 'POST', '/api/categories');
    expect(posts).toHaveLength(1);
    expect(bodyOf(posts[0][1])).toEqual({ name: 'Hardware', teamId: null });
    // ... and the text box is empty again, ready for the next one.
    await waitFor(() => expect(input.value).toBe(''));
  });

  it('checks the name before calling the API', async () => {
    const fetchStub = await stubApiAs(adminUser, fakeCategoryApi([]));
    renderCategoriesPage();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add category' }));

    expect(await screen.findByText('Enter a category name.')).toBeTruthy();
    expect(callsTo(fetchStub, 'POST', '/api/categories')).toHaveLength(0);
  });

  it('shows the API error when the name is already used', async () => {
    await stubApiAs(adminUser, {
      ...fakeCategoryApi([{ id: 1, name: 'Network', isActive: true, team: null }]),
      'POST /api/categories': () =>
        apiError(409, 'CONFLICT', 'A category with this name already exists.'),
    });
    renderCategoriesPage();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Network' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add category' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('A category with this name already exists.');
  });

  it('deactivates a category and offers to reactivate it', async () => {
    const fetchStub = await stubApiAs(
      adminUser,
      fakeCategoryApi([{ id: 1, name: 'Network', isActive: true, team: null }]),
    );
    renderCategoriesPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate Network' }));

    expect(await screen.findByRole('button', { name: 'Reactivate Network' })).toBeTruthy();
    const patches = callsTo(fetchStub, 'PATCH', '/api/categories/1');
    expect(patches).toHaveLength(1);
    expect(bodyOf(patches[0][1])).toEqual({ isActive: false });
    expect(screen.getByText('Inactive')).toBeTruthy();
  });

  it('renames a category and gives it a team in a dialog', async () => {
    const fetchStub = await stubApiAs(
      adminUser,
      fakeCategoryApi([{ id: 1, name: 'Network', isActive: true, team: null }]),
    );
    renderCategoriesPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Network' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit category' });
    const input = within(dialog).getByLabelText('Name') as HTMLInputElement;
    expect(input.value).toBe('Network');
    const team = within(dialog).getByLabelText(/^Team/) as HTMLSelectElement;
    expect(team.value).toBe('');

    fireEvent.change(input, { target: { value: 'Networking' } });
    fireEvent.change(team, { target: { value: '7' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Networking')).toBeTruthy();
    await waitFor(() => expect(dialog.hasAttribute('open')).toBe(false));
    // The table shows the team; the API got the new name and the team's id.
    expect(screen.getByRole('cell', { name: 'Network team' })).toBeTruthy();
    expect(bodyOf(callsTo(fetchStub, 'PATCH', '/api/categories/1')[0][1])).toEqual({
      name: 'Networking',
      teamId: 7,
    });
  });

  it('adds a category with a team', async () => {
    const fetchStub = await stubApiAs(adminUser, fakeCategoryApi([]));
    renderCategoriesPage();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Wi-Fi' } });
    fireEvent.change(screen.getByLabelText(/^Team/), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add category' }));

    expect(await screen.findByRole('cell', { name: 'Network team' })).toBeTruthy();
    expect(bodyOf(callsTo(fetchStub, 'POST', '/api/categories')[0][1])).toEqual({
      name: 'Wi-Fi',
      teamId: 7,
    });
  });

  it('sends everybody but admins to the forbidden page', async () => {
    const fetchStub = await stubApiAs(requesterUser, fakeCategoryApi([]));
    renderCategoriesPage();

    expect(await screen.findByText('Forbidden page')).toBeTruthy();
    expect(callsTo(fetchStub, 'GET', '/api/categories')).toHaveLength(0);
  });
});
