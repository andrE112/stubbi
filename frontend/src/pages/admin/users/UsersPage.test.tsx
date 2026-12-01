import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { User } from '@stubbi/shared';
import {
  adminUser,
  apiError,
  bodyOf,
  callsTo,
  requesterUser,
  resetApiStub,
  stubApiAs,
} from '../../../test/stubApi.ts';
import { UsersPage, usersLoader } from './UsersPage.tsx';
import { usersAction } from './usersAction.ts';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

const ada: User = {
  id: 1,
  email: 'admin@example.com',
  fullName: 'Ada Admin',
  role: 'ADMIN',
  isActive: true,
  mustChangePassword: false,
  twoFactorEnabled: false,
  createdAt: '2026-01-15T09:00:00.000Z',
};

const bob: User = {
  id: 3,
  email: 'bob@example.com',
  fullName: 'Bob Support',
  role: 'SUPPORT',
  isActive: false,
  mustChangePassword: false,
  twoFactorEnabled: false,
  createdAt: '2026-02-01T09:00:00.000Z',
};

function usersPage(items: User[], total = items.length) {
  return Response.json({ items, page: 1, pageSize: 20, total });
}

// The page behind a memory router (no real browser history), with the real loader and
// action, so a test follows the same path as the real app: loader -> render -> action.
function renderUsersPage(url = '/admin/users') {
  const router = createMemoryRouter(
    [
      { path: '/admin/users', element: <UsersPage />, loader: usersLoader, action: usersAction },
      { path: '/forbidden', element: <p>Forbidden page</p> },
    ],
    { initialEntries: [url] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('UsersPage', () => {
  it("shows who has two-factor login, and lets an admin reset someone else's", async () => {
    const carl: User = {
      ...bob,
      id: 4,
      fullName: 'Carl Careful',
      isActive: true,
      twoFactorEnabled: true,
    };
    const me: User = { ...ada, twoFactorEnabled: true };
    let list = [me, carl];
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/users': () => usersPage(list),
      'DELETE /api/users/4/two-factor': () => {
        list = [me, { ...carl, twoFactorEnabled: false }];
        return Response.json(list[1]);
      },
    });
    renderUsersPage();

    const carlRow = (await screen.findByText('Carl Careful')).closest('tr')!;
    expect(within(carlRow).getByText('On')).toBeTruthy();
    // Never one's own (Ada is the admin looking at the list).
    expect(
      screen.queryByRole('button', { name: 'Reset two-factor login of Ada Admin' }),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Reset two-factor login of Carl Careful' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset two-factor login' });
    expect(within(dialog).getByText(/must set it up again at their next login/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset two-factor login' }));

    await waitFor(() =>
      expect(callsTo(fetchStub, 'DELETE', '/api/users/4/two-factor')).toHaveLength(1),
    );
    await waitFor(() =>
      expect(within(screen.getByText('Carl Careful').closest('tr')!).getByText('Off')).toBeTruthy(),
    );
    expect(
      screen.queryByRole('button', { name: 'Reset two-factor login of Carl Careful' }),
    ).toBeNull();
  });

  it('lists the users in a table', async () => {
    await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([ada, bob]) });
    renderUsersPage();

    expect(await screen.findByText('Ada Admin')).toBeTruthy();
    // Looked up inside the table, because the filter dropdowns also say "Support".
    const table = within(screen.getByRole('table', { name: 'Users' }));
    expect(table.getByText('bob@example.com')).toBeTruthy();
    expect(table.getByText('Support')).toBeTruthy();
    expect(table.getByText('Active')).toBeTruthy();
    expect(table.getByText('Deactivated')).toBeTruthy();
    // One heading row plus one row per user.
    expect(table.getAllByRole('row')).toHaveLength(3);
    // A deactivated user can be reactivated, an active one deactivated.
    expect(screen.getByRole('button', { name: 'Deactivate Ada Admin' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reactivate Bob Support' })).toBeTruthy();
  });

  it('shows an empty state when there are no users', async () => {
    await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([]) });
    renderUsersPage();

    expect(await screen.findByText('There are no users yet.')).toBeTruthy();
  });

  it('says so when the filters match nobody', async () => {
    await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([]) });
    renderUsersPage('/admin/users?q=nobody');

    expect(await screen.findByText('No users match these filters.')).toBeTruthy();
  });

  it('reads the filters and how many pages to show from the URL', async () => {
    const fetchStub = await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([ada]) });
    renderUsersPage('/admin/users?q=ada&role=ADMIN&isActive=true&pages=2');

    await screen.findByText('Ada Admin');
    // Two pages of 20, asked for at once.
    expect(callsTo(fetchStub, 'GET', '/api/users')[0][0]).toBe(
      '/api/users?q=ada&role=ADMIN&isActive=true&pageSize=40',
    );
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('ada');
    expect((screen.getByLabelText('Filter by role') as HTMLSelectElement).value).toBe('ADMIN');
    expect((screen.getByLabelText('Filter by status') as HTMLSelectElement).value).toBe('true');
  });

  it('ignores values in the URL that make no sense', async () => {
    const fetchStub = await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([ada]) });
    renderUsersPage('/admin/users?role=BOSS&isActive=maybe&page=abc');

    await screen.findByText('Ada Admin');
    expect(callsTo(fetchStub, 'GET', '/api/users')[0][0]).toBe('/api/users');
  });

  it('sorts by a column when its heading is clicked', async () => {
    const fetchStub = await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([ada]) });
    const router = renderUsersPage('/admin/users?role=ADMIN');
    const table = await screen.findByRole('table');

    // By name, A to Z, unless asked otherwise.
    expect(
      within(table).getByRole('columnheader', { name: 'Name' }).getAttribute('aria-sort'),
    ).toBe('ascending');

    fireEvent.click(within(table).getByRole('button', { name: 'Email' }));
    await waitFor(() => expect(router.state.location.search).toBe('?role=ADMIN&sort=email'));
    await waitFor(() =>
      expect(callsTo(fetchStub, 'GET', '/api/users').at(-1)?.[0]).toBe(
        '/api/users?role=ADMIN&sort=email',
      ),
    );

    fireEvent.click(await within(table).findByRole('button', { name: 'Email' }));
    await waitFor(() =>
      expect(router.state.location.search).toBe('?role=ADMIN&sort=email&order=desc'),
    );
  });

  it('puts a changed filter into the URL and loads the matching list', async () => {
    const fetchStub = await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([ada]) });
    const router = renderUsersPage();

    fireEvent.change(await screen.findByLabelText('Search'), { target: { value: 'ada' } });
    fireEvent.change(screen.getByLabelText('Filter by role'), { target: { value: 'SUPPORT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(router.state.location.search).toBe('?q=ada&role=SUPPORT'));
    await waitFor(() =>
      expect(callsTo(fetchStub, 'GET', '/api/users').at(-1)?.[0]).toBe(
        '/api/users?q=ada&role=SUPPORT',
      ),
    );
  });

  it('keeps text typed into the search box when the list reloads', async () => {
    // Deactivating someone reloads the list. The search box must keep whatever the
    // person had typed but not applied yet, instead of silently emptying itself.
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/users': () => usersPage([ada, bob]),
      'PATCH /api/users/3': () => Response.json({ ...bob, isActive: true }),
    });
    renderUsersPage();

    fireEvent.change(await screen.findByLabelText('Search'), { target: { value: 'half typed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reactivate Bob Support' }));

    // Wait until the change went through AND the list was loaded again, because it is
    // that reload which used to wipe the box.
    await waitFor(() => expect(callsTo(fetchStub, 'PATCH', '/api/users/3').length).toBe(1));
    await waitFor(() => expect(callsTo(fetchStub, 'GET', '/api/users').length).toBeGreaterThan(1));

    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('half typed');
  });

  it('clears the filters again', async () => {
    await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([ada]) });
    const router = renderUsersPage('/admin/users?q=ada');

    fireEvent.click(await screen.findByRole('button', { name: 'Clear' }));

    await waitFor(() => expect(router.state.location.search).toBe(''));
    await waitFor(() =>
      expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe(''),
    );
  });

  it('loads more users at the end of the list, through the URL', async () => {
    await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([ada], 45) });
    const router = renderUsersPage();

    expect(await screen.findByText('Showing 1 of 45 users')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() => expect(router.state.location.search).toBe('?pages=2'));
  });

  it('sends everybody but admins to the forbidden page', async () => {
    const fetchStub = await stubApiAs(requesterUser, {
      'GET /api/users': () => usersPage([ada]),
    });
    renderUsersPage();

    expect(await screen.findByText('Forbidden page')).toBeTruthy();
    expect(callsTo(fetchStub, 'GET', '/api/users')).toHaveLength(0);
  });

  describe('creating a user', () => {
    async function openNewUserForm() {
      fireEvent.click(await screen.findByRole('button', { name: 'New user' }));
      return screen.findByRole('dialog', { name: 'New user' });
    }

    function fillNewUserForm() {
      fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Carl Newhire' } });
      fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'Carl@Example.com' } });
      fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'SUPPORT' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create user' }));
    }

    it('shows the temporary password once, with a Copy button', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      vi.stubGlobal('navigator', { clipboard: { writeText } });
      const fetchStub = await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada]),
        'POST /api/users': () =>
          Response.json(
            {
              user: { ...ada, id: 9, email: 'carl@example.com', fullName: 'Carl Newhire' },
              temporaryPassword: 'Temp-Pass-123!',
            },
            { status: 201 },
          ),
      });
      renderUsersPage();

      await openNewUserForm();
      fillNewUserForm();

      // The password and the warning appear in the same dialog.
      expect(await screen.findByText('Temp-Pass-123!')).toBeTruthy();
      expect(screen.getByRole('dialog', { name: 'User created' })).toBeTruthy();
      expect(screen.getByText(/only once/)).toBeTruthy();
      expect(screen.getByText(/must change it/)).toBeTruthy();

      // The API got the trimmed, lower-cased email from the shared schema.
      expect(bodyOf(callsTo(fetchStub, 'POST', '/api/users')[0][1])).toEqual({
        email: 'carl@example.com',
        fullName: 'Carl Newhire',
        role: 'SUPPORT',
      });

      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      expect(await screen.findByText('Copied to the clipboard.')).toBeTruthy();
      expect(writeText).toHaveBeenCalledWith('Temp-Pass-123!');

      // Closing the dialog removes the password from the page for good.
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen.queryByText('Temp-Pass-123!')).toBeNull());
    });

    it('refreshes the list after a user was created', async () => {
      const fetchStub = await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada]),
        'POST /api/users': () =>
          Response.json({ user: { ...ada, id: 9 }, temporaryPassword: 'Temp-Pass-123!' }),
      });
      renderUsersPage();

      await openNewUserForm();
      fillNewUserForm();
      await screen.findByText('Temp-Pass-123!');

      await waitFor(() => expect(callsTo(fetchStub, 'GET', '/api/users')).toHaveLength(2));
    });

    it('shows the API error in the form when the email is already taken', async () => {
      await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada]),
        'POST /api/users': () =>
          apiError(409, 'CONFLICT', 'A user with this email address already exists.'),
      });
      renderUsersPage();

      await openNewUserForm();
      fillNewUserForm();

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe('A user with this email address already exists.');
      // The form stays open with what was typed, so the admin can correct it.
      expect((screen.getByLabelText('Full name') as HTMLInputElement).value).toBe('Carl Newhire');
    });

    it('checks the fields before calling the API', async () => {
      const fetchStub = await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([ada]) });
      renderUsersPage();

      await openNewUserForm();
      fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'not-an-email' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create user' }));

      expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
      expect(screen.getByText('Enter the full name.')).toBeTruthy();
      expect(callsTo(fetchStub, 'POST', '/api/users')).toHaveLength(0);
    });
  });

  describe('editing a user', () => {
    it('sends the changes and closes the dialog', async () => {
      const fetchStub = await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada, bob]),
        'PATCH /api/users/3': () => Response.json({ ...bob, fullName: 'Robert Support' }),
      });
      renderUsersPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Edit Bob Support' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit user' });
      // The form starts with the user's current values.
      expect((screen.getByLabelText('Full name') as HTMLInputElement).value).toBe('Bob Support');
      expect((screen.getByLabelText('Role') as HTMLSelectElement).value).toBe('SUPPORT');

      fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Robert Support' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

      await waitFor(() => expect(dialog.hasAttribute('open')).toBe(false));
      expect(bodyOf(callsTo(fetchStub, 'PATCH', '/api/users/3')[0][1])).toEqual({
        email: 'bob@example.com',
        fullName: 'Robert Support',
        role: 'SUPPORT',
      });
    });
  });

  describe('deactivating and reactivating', () => {
    it('sends only the new status', async () => {
      const fetchStub = await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada, bob]),
        'PATCH /api/users/1': () => Response.json({ ...ada, isActive: false }),
        'PATCH /api/users/3': () => Response.json({ ...bob, isActive: true }),
      });
      renderUsersPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Deactivate Ada Admin' }));
      await waitFor(() => expect(callsTo(fetchStub, 'PATCH', '/api/users/1')).toHaveLength(1));
      expect(bodyOf(callsTo(fetchStub, 'PATCH', '/api/users/1')[0][1])).toEqual({
        isActive: false,
      });

      fireEvent.click(await screen.findByRole('button', { name: 'Reactivate Bob Support' }));
      await waitFor(() => expect(callsTo(fetchStub, 'PATCH', '/api/users/3')).toHaveLength(1));
      expect(bodyOf(callsTo(fetchStub, 'PATCH', '/api/users/3')[0][1])).toEqual({
        isActive: true,
      });
    });

    it('shows the API message when the change is refused', async () => {
      await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada]),
        'PATCH /api/users/1': () =>
          apiError(409, 'CONFLICT', 'You cannot deactivate your own account.'),
      });
      renderUsersPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Deactivate Ada Admin' }));

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe('You cannot deactivate your own account.');
    });
  });

  describe('resetting a password', () => {
    it('asks first, then shows the new temporary password once', async () => {
      const fetchStub = await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada, bob]),
        'POST /api/users/3/password-reset': () =>
          Response.json({ user: bob, temporaryPassword: 'Reset-Pass-456!' }),
      });
      renderUsersPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Reset password of Bob Support' }));
      await screen.findByRole('dialog', { name: 'Reset password' });
      // Nothing has been sent yet: the admin has to confirm.
      expect(callsTo(fetchStub, 'POST', '/api/users/3/password-reset')).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));

      expect(await screen.findByText('Reset-Pass-456!')).toBeTruthy();
      expect(screen.getByText(/only once/)).toBeTruthy();
    });
  });
});
