import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useFetcher, useLoaderData, useRevalidator, useSearchParams } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { DEFAULT_PAGE_SIZE, ROLES, USER_SORT, roleSchema } from '@stubbi/shared';
import type { Page, Role, User, UserListItem } from '@stubbi/shared';
import { listUsers } from '../../../api/users.ts';
import { requireRole, requireUser } from '../../../auth/guards.ts';
import { ROLE_LABELS } from '../../../auth/roles.ts';
import { Avatar } from '../../../components/Avatar/Avatar.tsx';
import { Badge } from '../../../components/Badge/Badge.tsx';
import { Button } from '../../../components/Button/Button.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { LoadMore } from '../../../components/LoadMore/LoadMore.tsx';
import { loadPages, readPageCount } from '../../../lists/pages.ts';
import { Select } from '../../../components/Select/Select.tsx';
import { Table } from '../../../components/Table/Table.tsx';
import type { TableColumn } from '../../../components/Table/Table.tsx';
import { readSort, sortForApi, useUrlSort, writeSort } from '../../../lists/sorting.ts';
import { TextField } from '../../../components/TextField/TextField.tsx';
import { EndSessionsDialog } from './EndSessionsDialog.tsx';
import { ResetPasswordDialog } from './ResetPasswordDialog.tsx';
import { ResetTwoFactorDialog } from './ResetTwoFactorDialog.tsx';
import { UserFormDialog } from './UserFormDialog.tsx';
import { Presence, UserPanel } from './UserPanel.tsx';
import type { UserAction } from './UserPanel.tsx';
import type { usersAction } from './usersAction.ts';
import styles from './UsersPage.module.scss';

// The filters as the address bar holds them: /admin/users?q=ada&role=ADMIN&isActive=true
// (plus `pages`, how many pages of the list are shown: lists/pages.ts)
// Everything is a string here (an empty string means "no filter"), because that is what
// the text box and the dropdowns work with. Keeping the filters in the URL means a
// reload, the back button and a shared link all show the same list.
type Filters = {
  q: string;
  role: Role | '';
  isActive: 'true' | 'false' | '';
};

// What the filter form is holding: the same as the filters.
// (The sort is chosen by clicking a column heading: lists/sorting.ts.)
type Draft = Filters;

// The table's columns, each sorting the list (a field of USER_SORT). Since 2026-12-01 the
// list is slim: the person (avatar, name, email), the role, whether they are online and
// active, and when they joined. Everything else, and every action, is in the panel that a
// click on a row opens (UserPanel).
const COLUMNS: TableColumn[] = [
  { label: 'Name', sortKey: 'name' },
  { label: 'Role', sortKey: 'role' },
  { label: 'Status', sortKey: 'status' },
  { label: 'Joined', sortKey: 'createdAt' },
];

/** How often the list is loaded again while it is on screen, so "Online" stays current. */
const PRESENCE_REFRESH_MS = 30_000;

// Values that make no sense (an unknown role, a page like "abc") are turned into "no
// filter" instead of causing an error: anyone can type anything into the address bar.
function toRole(value: string | null): Filters['role'] {
  const parsed = roleSchema.safeParse(value);
  return parsed.success ? parsed.data : '';
}

function toIsActive(value: string | null): Filters['isActive'] {
  return value === 'true' || value === 'false' ? value : '';
}

function readFilters(params: URLSearchParams): Filters {
  return {
    q: params.get('q')?.trim() ?? '',
    role: toRole(params.get('role')),
    isActive: toIsActive(params.get('isActive')),
  };
}

function toDraft(filters: Filters): Draft {
  return { q: filters.q, role: filters.role, isActive: filters.isActive };
}

type UsersLoaderData = {
  users: Page<UserListItem>;
  filters: Filters;
  /** The admin looking at the list: their own two-factor login can't be reset here. */
  currentUserId: number;
};

// Only admins may manage users (docs/vision-and-features.md §8). requireRole sends
// everybody else to the "forbidden" page. The API checks the role again on every call:
// this guard just keeps the page from showing up for people who can't use it.
export async function usersLoader({ request }: LoaderFunctionArgs): Promise<UsersLoaderData> {
  const user = await requireUser(request);
  requireRole(user, ['ADMIN']);

  const params = new URL(request.url).searchParams;
  const filters = readFilters(params);
  // As many pages as the address asks for, as one list that grows while scrolling.
  const users = await loadPages(readPageCount(params), DEFAULT_PAGE_SIZE, (page, pageSize) =>
    listUsers({
      q: filters.q || undefined,
      role: filters.role || undefined,
      isActive: filters.isActive === '' ? undefined : filters.isActive === 'true',
      ...sortForApi(readSort(params, USER_SORT), USER_SORT),
      page,
      pageSize,
    }),
  );
  return { users, filters, currentUserId: user.id };
}

// Which dialog is open, if any. A "union type": the value is exactly one of these shapes,
// and `kind` tells which. null means no dialog.
type OpenDialog =
  | { kind: 'create' }
  | { kind: 'edit'; user: User }
  | { kind: 'reset-password'; user: User }
  | { kind: 'reset-two-factor'; user: User }
  | { kind: 'end-sessions'; user: User }
  | null;

function formatDate(isoDate: string): string {
  return new Date(isoDate).toLocaleDateString();
}

export function UsersPage() {
  const { users, filters, currentUserId } = useLoaderData<typeof usersLoader>();
  const [, setSearchParams] = useSearchParams();
  // The column the list is sorted by, and what a click on a heading does (lists/sorting.ts).
  const { sort, onSort } = useUrlSort(USER_SORT);
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);
  // The person whose panel is open, by id: the panel always shows their newest data from
  // the list (after a change or a refresh). Gone from the list (e.g. filtered out): closed.
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // The admin looking at the page is online, even before their own live stream has opened
  // (the list is often loaded first).
  const items = users.items.map((user) =>
    user.id === currentUserId ? { ...user, isOnline: true } : user,
  );
  const selected = items.find((user) => user.id === selectedId) ?? null;

  // While the page is visible, the list loads again every 30 seconds, so who is online
  // stays current (that changes without any event the live stream would send).
  const revalidator = useRevalidator();
  const revalidatorRef = useRef(revalidator);
  useEffect(() => {
    revalidatorRef.current = revalidator;
  });
  useEffect(() => {
    const timer = setInterval(() => {
      const current = revalidatorRef.current;
      if (document.visibilityState === 'visible' && current.state === 'idle') {
        void current.revalidate();
      }
    }, PRESENCE_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  // What the person has typed into the filter form but not applied yet.
  const [draft, setDraft] = useState(toDraft(filters));
  // The form should show the filters of the address again whenever those filters
  // change (a link, the back button, "Clear"). Comparing with the last ones we saw and
  // updating during the render is React's way to do that without an effect; see
  // "Adjusting some state when a prop changes" in the React docs.
  //
  // The comparison is on the values, not on the object: the loader builds a new object
  // every time the list reloads, and reloads also happen after deactivating someone or
  // resetting a password. Comparing objects would throw away whatever the person had
  // typed into the search box but not applied yet.
  const filtersKey = `${filters.q}|${filters.role}|${filters.isActive}`;
  const [seenFiltersKey, setSeenFiltersKey] = useState(filtersKey);
  if (filtersKey !== seenFiltersKey) {
    setSeenFiltersKey(filtersKey);
    setDraft(toDraft(filters));
  }

  // For the Deactivate / Reactivate buttons in the rows. They have no dialog, so one
  // shared fetcher sends them; its answer is where a refusal is read from.
  const toggleFetcher = useFetcher<typeof usersAction>();
  const toggleError = toggleFetcher.data?.generalError;

  const hasFilters = filters.q !== '' || filters.role !== '' || filters.isActive !== '';

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Only filters that are set go into the address, which keeps it short. `page` is
    // left out on purpose: a new search starts on page 1.
    const next = new URLSearchParams();
    if (draft.q.trim()) next.set('q', draft.q.trim());
    if (draft.role) next.set('role', draft.role);
    if (draft.isActive) next.set('isActive', draft.isActive);
    writeSort(next, sort, USER_SORT);
    setSearchParams(next);
  }

  function clearFilters() {
    // The sort is not a filter, so it stays.
    const next = new URLSearchParams();
    writeSort(next, sort, USER_SORT);
    setSearchParams(next);
  }

  function toggleActive(user: User) {
    toggleFetcher.submit(
      { intent: 'set-active', id: String(user.id), isActive: String(!user.isActive) },
      { method: 'post' },
    );
  }

  function closeDialog() {
    setOpenDialog(null);
  }

  // A row clicked: its panel opens (or closes, if it was open already).
  function toggleUser(user: UserListItem) {
    setSelectedId(selectedId === user.id ? null : user.id);
  }

  // The panel put away: the focus goes back to the row it was opened from.
  function closePanel() {
    const id = selectedId;
    setSelectedId(null);
    if (id !== null) document.getElementById(`user-row-${id}`)?.focus();
  }

  // A button in the panel: its dialog opens, or the account is (de)activated at once.
  function handleAction(user: UserListItem, action: UserAction) {
    if (action === 'toggle-active') toggleActive(user);
    else setOpenDialog({ kind: action, user });
  }

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <h1>Users</h1>
        <Button onClick={() => setOpenDialog({ kind: 'create' })}>New user</Button>
      </div>

      <form className={styles.filters} onSubmit={applyFilters} aria-label="Filter users">
        <TextField
          id="filter-q"
          label="Search"
          type="search"
          placeholder="Name or email"
          value={draft.q}
          onChange={(event) => setDraft({ ...draft, q: event.target.value })}
        />
        <Select
          id="filter-role"
          label="Filter by role"
          value={draft.role}
          onChange={(event) => setDraft({ ...draft, role: toRole(event.target.value) })}
        >
          <option value="">All roles</option>
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </Select>
        <Select
          id="filter-status"
          label="Filter by status"
          value={draft.isActive}
          onChange={(event) => setDraft({ ...draft, isActive: toIsActive(event.target.value) })}
        >
          <option value="">All</option>
          <option value="true">Active</option>
          <option value="false">Deactivated</option>
        </Select>
        <div className={styles.filterButtons}>
          <Button type="submit">Apply filters</Button>
          {hasFilters && (
            <Button variant="secondary" onClick={clearFilters}>
              Clear
            </Button>
          )}
        </div>
      </form>

      {toggleError && <FormError>{toggleError}</FormError>}

      <Table
        caption="Users"
        columns={COLUMNS}
        sort={sort}
        onSort={onSort}
        isEmpty={users.items.length === 0}
        emptyMessage={hasFilters ? 'No users match these filters.' : 'There are no users yet.'}
      >
        {items.map((user) => (
          <tr
            key={user.id}
            className={user.id === selectedId ? `${styles.row} ${styles.selected}` : styles.row}
          >
            <td>
              {/* The whole row opens the panel: this button is stretched over it (CSS). */}
              <button
                type="button"
                id={`user-row-${user.id}`}
                className={styles.open}
                aria-expanded={user.id === selectedId}
                aria-controls={user.id === selectedId ? 'user-panel' : undefined}
                onClick={() => toggleUser(user)}
              >
                <Avatar name={user.fullName} id={user.id} />
                <span className={styles.who}>
                  <span className={styles.name}>{user.fullName}</span>
                  <span className={styles.email}>{user.email}</span>
                </span>
              </button>
            </td>
            <td>{ROLE_LABELS[user.role]}</td>
            <td>
              <span className={styles.status}>
                <Presence user={user} />
                {!user.isActive && <Badge>Deactivated</Badge>}
              </span>
            </td>
            <td className={styles.joined}>{formatDate(user.createdAt)}</td>
          </tr>
        ))}
      </Table>

      <LoadMore shown={users.items.length} total={users.total} noun="users" />

      {/* The open person's panel. Its key starts with "panel-": a key must differ from
          those of the dialogs next to it, which use the person's id too. */}
      {selected && (
        <UserPanel
          key={`panel-${selected.id}`}
          user={selected}
          isSelf={selected.id === currentUserId}
          busy={toggleFetcher.state !== 'idle'}
          onAction={(action) => handleAction(selected, action)}
          onClose={closePanel}
        />
      )}

      {/* A dialog only exists while it is open, so each opening starts from scratch.
          `key` makes React treat editing two different users as two separate dialogs. */}
      {openDialog?.kind === 'create' && <UserFormDialog onClose={closeDialog} />}
      {openDialog?.kind === 'edit' && (
        <UserFormDialog key={openDialog.user.id} user={openDialog.user} onClose={closeDialog} />
      )}
      {openDialog?.kind === 'reset-two-factor' && (
        <ResetTwoFactorDialog
          key={openDialog.user.id}
          user={openDialog.user}
          onClose={closeDialog}
        />
      )}
      {openDialog?.kind === 'end-sessions' && (
        <EndSessionsDialog key={openDialog.user.id} user={openDialog.user} onClose={closeDialog} />
      )}
      {openDialog?.kind === 'reset-password' && (
        <ResetPasswordDialog
          key={openDialog.user.id}
          user={openDialog.user}
          onClose={closeDialog}
        />
      )}
    </div>
  );
}
