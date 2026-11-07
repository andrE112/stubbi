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

// A fake category list that the stubbed endpoints change, like the real API would, so
// the page can be seen reloading it after an action.
function fakeCategoryApi(categories: Category[]) {
  return {
    'GET /api/categories': () => Response.json(categories),
    'POST /api/categories': ({ init }: { init?: RequestInit }) => {
      const created = { id: 10, name: (bodyOf(init) as { name: string }).name, isActive: true };
      categories.push(created);
      return Response.json(created, { status: 201 });
    },
    'PATCH /api/categories/1': ({ init }: { init?: RequestInit }) => {
      Object.assign(categories[0], bodyOf(init));
      return Response.json(categories[0]);
    },
  };
}

describe('CategoriesPage', () => {
  it('lists all categories, including deactivated ones', async () => {
    const fetchStub = await stubApiAs(
      adminUser,
      fakeCategoryApi([
        { id: 1, name: 'Network', isActive: true },
        { id: 2, name: 'Old printers', isActive: false },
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

  it('sorts by name or status when a column heading is clicked, on the page itself', async () => {
    const fetchStub = await stubApiAs(
      adminUser,
      fakeCategoryApi([
        { id: 1, name: 'network', isActive: true },
        { id: 2, name: 'Old printers', isActive: false },
        { id: 3, name: 'Accounts', isActive: true },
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
      fakeCategoryApi([{ id: 1, name: 'Network', isActive: true }]),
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
    expect(bodyOf(posts[0][1])).toEqual({ name: 'Hardware' });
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
      ...fakeCategoryApi([{ id: 1, name: 'Network', isActive: true }]),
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
      fakeCategoryApi([{ id: 1, name: 'Network', isActive: true }]),
    );
    renderCategoriesPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate Network' }));

    expect(await screen.findByRole('button', { name: 'Reactivate Network' })).toBeTruthy();
    const patches = callsTo(fetchStub, 'PATCH', '/api/categories/1');
    expect(patches).toHaveLength(1);
    expect(bodyOf(patches[0][1])).toEqual({ isActive: false });
    expect(screen.getByText('Inactive')).toBeTruthy();
  });

  it('renames a category in a dialog', async () => {
    const fetchStub = await stubApiAs(
      adminUser,
      fakeCategoryApi([{ id: 1, name: 'Network', isActive: true }]),
    );
    renderCategoriesPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Rename Network' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename category' });
    const input = within(dialog).getByLabelText('Name') as HTMLInputElement;
    expect(input.value).toBe('Network');

    fireEvent.change(input, { target: { value: 'Networking' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Networking')).toBeTruthy();
    await waitFor(() => expect(dialog.hasAttribute('open')).toBe(false));
    expect(bodyOf(callsTo(fetchStub, 'PATCH', '/api/categories/1')[0][1])).toEqual({
      name: 'Networking',
    });
  });

  it('sends everybody but admins to the forbidden page', async () => {
    const fetchStub = await stubApiAs(requesterUser, fakeCategoryApi([]));
    renderCategoriesPage();

    expect(await screen.findByText('Forbidden page')).toBeTruthy();
    expect(callsTo(fetchStub, 'GET', '/api/categories')).toHaveLength(0);
  });
});
