import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { UserListItem } from '@stubbi/shared';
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

const ada: UserListItem = {
  id: 1,
  email: 'admin@example.com',
  fullName: 'Ada Admin',
  role: 'ADMIN',
  isActive: true,
  mustChangePassword: false,
  twoFactorEnabled: false,
  createdAt: '2026-01-15T09:00:00.000Z',
  isOnline: false,
  lastActiveAt: '2026-11-30T09:00:00.000Z',
};

const bob: UserListItem = {
  id: 3,
  email: 'bob@example.com',
  fullName: 'Bob Support',
  role: 'SUPPORT',
  isActive: false,
  mustChangePassword: false,
  twoFactorEnabled: false,
  createdAt: '2026-02-01T09:00:00.000Z',
  isOnline: false,
  lastActiveAt: null,
};

function usersPage(items: UserListItem[], total = items.length) {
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

// Opens a person's panel with a click on their row, and gives back the panel.
async function openPanel(fullName: string) {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${fullName}`) }));
  return within(await screen.findByRole('region', { name: fullName }));
}

describe('UsersPage', () => {
  it("shows who has two-factor login, and lets an admin reset someone else's", async () => {
    const carl: UserListItem = {
      ...bob,
      id: 4,
      fullName: 'Carl Careful',
      isActive: true,
      twoFactorEnabled: true,
    };
    const me: UserListItem = { ...ada, twoFactorEnabled: true };
    let list = [me, carl];
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/users': () => usersPage(list),
      'DELETE /api/users/4/two-factor': () => {
        list = [me, { ...carl, twoFactorEnabled: false }];
        return Response.json(list[1]);
      },
    });
    renderUsersPage();

    // Never one's own (Ada is the admin looking at the list).
    const mine = await openPanel('Ada Admin');
    expect(mine.queryByRole('button', { name: 'Reset two-factor login of Ada Admin' })).toBeNull();

    const panel = await openPanel('Carl Careful');
    expect(panel.getByText('On')).toBeTruthy();
    fireEvent.click(panel.getByRole('button', { name: 'Reset two-factor login of Carl Careful' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset two-factor login' });
    expect(within(dialog).getByText(/must set it up again at their next login/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset two-factor login' }));

    await waitFor(() =>
      expect(callsTo(fetchStub, 'DELETE', '/api/users/4/two-factor')).toHaveLength(1),
    );
    // The list loads again; the open panel shows the new state.
    await waitFor(() => expect(panel.getByText('Off')).toBeTruthy());
    expect(
      panel.queryByRole('button', { name: 'Reset two-factor login of Carl Careful' }),
    ).toBeNull();
  });

  it('lists the users in a table, with who is online', async () => {
    const carl: UserListItem = {
      ...bob,
      id: 4,
      email: 'carl@example.com',
      fullName: 'Carl Careful',
      isOnline: true,
    };
    await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([ada, bob, carl]) });
    renderUsersPage();

    expect(await screen.findByText('Ada Admin')).toBeTruthy();
    // Looked up inside the table, because the filter dropdowns also say "Support".
    const table = within(screen.getByRole('table', { name: 'Users' }));
    expect(table.getByText('bob@example.com')).toBeTruthy();
    expect(table.getAllByText('Support')).toHaveLength(2);
    expect(table.getAllByText('Deactivated')).toHaveLength(2);
    // One heading row plus one row per user.
    expect(table.getAllByRole('row')).toHaveLength(4);

    const rowOf = (name: string) => within(table.getByText(name).closest('tr')!);
    expect(rowOf('Carl Careful').getByText('Online')).toBeTruthy();
    expect(rowOf('Bob Support').getByText('Never logged in')).toBeTruthy();
    // The admin looking at the list is online, even before their own live stream is open.
    expect(rowOf('Ada Admin').getByText('Online')).toBeTruthy();
  });

  it('opens a panel with the details and the actions when a row is clicked', async () => {
    await stubApiAs(adminUser, { 'GET /api/users': () => usersPage([ada, bob]) });
    renderUsersPage();

    const row = await screen.findByRole('button', { name: /^Bob Support/ });
    expect(row.getAttribute('aria-expanded')).toBe('false');
    const panel = await openPanel('Bob Support');
    expect(row.getAttribute('aria-expanded')).toBe('true');
    // The focus moves to the person's name in the panel.
    expect(document.activeElement).toBe(panel.getByRole('heading', { name: 'Bob Support' }));
    expect(panel.getByText('Never logged in')).toBeTruthy();
    expect(panel.getByRole('link', { name: 'View statistics' }).getAttribute('href')).toBe(
      '/users/3',
    );
    // A deactivated user can be reactivated; their sessions can be ended.
    expect(panel.getByRole('button', { name: 'Reactivate Bob Support' })).toBeTruthy();
    expect(panel.getByRole('button', { name: 'End all sessions of Bob Support' })).toBeTruthy();

    // Escape puts it away and gives the focus back to the row.
    fireEvent.keyDown(panel.getByRole('heading', { name: 'Bob Support' }), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Bob Support' })).toBeNull();
    expect(document.activeElement).toBe(row);

    // Not one's own sessions (that is Log out), and an active account can be deactivated.
    const mine = await openPanel('Ada Admin');
    expect(mine.queryByRole('button', { name: /^End all sessions/ })).toBeNull();
    expect(mine.getByRole('button', { name: 'Deactivate Ada Admin' })).toBeTruthy();
  });

  it('ends all sessions of a user after asking', async () => {
    const fetchStub = await stubApiAs(adminUser, {
      'GET /api/users': () => usersPage([ada, bob]),
      'DELETE /api/users/3/sessions': () => new Response(null, { status: 204 }),
    });
    renderUsersPage();

    const panel = await openPanel('Bob Support');
    fireEvent.click(panel.getByRole('button', { name: 'End all sessions of Bob Support' }));
    const dialog = await screen.findByRole('dialog', { name: 'End all sessions' });
    expect(within(dialog).getByText(/within 10 minutes/)).toBeTruthy();
    // Nothing has been sent yet: the admin has to confirm.
    expect(callsTo(fetchStub, 'DELETE', '/api/users/3/sessions')).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'End all sessions' }));
    await waitFor(() =>
      expect(callsTo(fetchStub, 'DELETE', '/api/users/3/sessions')).toHaveLength(1),
    );
    await waitFor(() => expect(dialog.hasAttribute('open')).toBe(false));
    // The panel is still there, once.
    expect(screen.getAllByRole('region', { name: 'Bob Support' })).toHaveLength(1);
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

    fireEvent.click(within(table).getByRole('button', { name: 'Joined' }));
    await waitFor(() => expect(router.state.location.search).toBe('?role=ADMIN&sort=createdAt'));
    await waitFor(() =>
      expect(callsTo(fetchStub, 'GET', '/api/users').at(-1)?.[0]).toBe(
        '/api/users?role=ADMIN&sort=createdAt',
      ),
    );

    fireEvent.click(await within(table).findByRole('button', { name: 'Joined' }));
    await waitFor(() =>
      expect(router.state.location.search).toBe('?role=ADMIN&sort=createdAt&order=desc'),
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
    const panel = await openPanel('Bob Support');
    fireEvent.click(panel.getByRole('button', { name: 'Reactivate Bob Support' }));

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

    it('says the person was emailed a link, never showing a password (ADR-012)', async () => {
      const fetchStub = await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada]),
        'POST /api/users': () =>
          Response.json(
            {
              user: { ...ada, id: 9, email: 'carl@example.com', fullName: 'Carl Newhire' },
              emailSent: true,
            },
            { status: 201 },
          ),
      });
      renderUsersPage();

      await openNewUserForm();
      fillNewUserForm();

      const dialog = within(await screen.findByRole('dialog', { name: 'User created' }));
      expect(dialog.getByRole('status').textContent).toMatch(
        /We emailed Carl Newhire at carl@example\.com a link to choose their password/,
      );
      expect(dialog.queryByText(/temporary password/i)).toBeNull();

      // The API got the trimmed, lower-cased email from the shared schema.
      expect(bodyOf(callsTo(fetchStub, 'POST', '/api/users')[0][1])).toEqual({
        email: 'carl@example.com',
        fullName: 'Carl Newhire',
        role: 'SUPPORT',
      });

      fireEvent.click(dialog.getByRole('button', { name: 'Done' }));
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'User created' })).toBeNull(),
      );
    });

    it('says so when the email could not be sent, and how to send a new link', async () => {
      await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada]),
        'POST /api/users': () =>
          Response.json(
            { user: { ...ada, id: 9, fullName: 'Carl Newhire' }, emailSent: false },
            { status: 201 },
          ),
      });
      renderUsersPage();

      await openNewUserForm();
      fillNewUserForm();

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toMatch(/could not be sent/);
      expect(alert.textContent).toMatch(/Reset password/);
    });

    it('refreshes the list after a user was created', async () => {
      const fetchStub = await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada]),
        'POST /api/users': () => Response.json({ user: { ...ada, id: 9 }, emailSent: true }),
      });
      renderUsersPage();

      await openNewUserForm();
      fillNewUserForm();
      await screen.findByRole('dialog', { name: 'User created' });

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

      fireEvent.click(
        (await openPanel('Bob Support')).getByRole('button', { name: 'Edit Bob Support' }),
      );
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

      fireEvent.click(
        (await openPanel('Ada Admin')).getByRole('button', { name: 'Deactivate Ada Admin' }),
      );
      await waitFor(() => expect(callsTo(fetchStub, 'PATCH', '/api/users/1')).toHaveLength(1));
      expect(bodyOf(callsTo(fetchStub, 'PATCH', '/api/users/1')[0][1])).toEqual({
        isActive: false,
      });

      fireEvent.click(
        (await openPanel('Bob Support')).getByRole('button', { name: 'Reactivate Bob Support' }),
      );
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

      fireEvent.click(
        (await openPanel('Ada Admin')).getByRole('button', { name: 'Deactivate Ada Admin' }),
      );

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe('You cannot deactivate your own account.');
    });
  });

  describe('resetting a password', () => {
    it('asks first, then emails a link and says so (ADR-012)', async () => {
      const fetchStub = await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada, bob]),
        'POST /api/users/3/password-reset': () => Response.json(bob),
      });
      renderUsersPage();

      fireEvent.click(
        (await openPanel('Bob Support')).getByRole('button', {
          name: 'Reset password of Bob Support',
        }),
      );
      const dialog = within(await screen.findByRole('dialog', { name: 'Reset password' }));
      expect(dialog.getByText(/two-factor login stays as it is/)).toBeTruthy();
      // Nothing has been sent yet: the admin has to confirm.
      expect(callsTo(fetchStub, 'POST', '/api/users/3/password-reset')).toHaveLength(0);

      fireEvent.click(dialog.getByRole('button', { name: 'Send link' }));

      const done = within(await screen.findByRole('dialog', { name: 'Password reset' }));
      expect(done.getByRole('status').textContent).toMatch(/We emailed Bob Support/);
    });

    it('shows why nothing changed when the email could not be sent', async () => {
      await stubApiAs(adminUser, {
        'GET /api/users': () => usersPage([ada, bob]),
        'POST /api/users/3/password-reset': () =>
          apiError(502, 'EMAIL_NOT_SENT', 'The email with the link could not be sent.'),
      });
      renderUsersPage();

      fireEvent.click(
        (await openPanel('Bob Support')).getByRole('button', {
          name: 'Reset password of Bob Support',
        }),
      );
      const dialog = within(await screen.findByRole('dialog', { name: 'Reset password' }));
      fireEvent.click(dialog.getByRole('button', { name: 'Send link' }));
      expect((await dialog.findByRole('alert')).textContent).toBe(
        'The email with the link could not be sent.',
      );
    });
  });
});
