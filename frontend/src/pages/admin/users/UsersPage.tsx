import { useState } from 'react';
import type { FormEvent } from 'react';
import { useFetcher, useLoaderData, useSearchParams } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { ROLES, USER_SORT_FIELDS, roleSchema } from '@stubbi/shared';
import type { Page, Role, User, UserSortField } from '@stubbi/shared';
import { listUsers } from '../../../api/users.ts';
import { requireRole, requireUser } from '../../../auth/guards.ts';
import { ROLE_LABELS } from '../../../auth/roles.ts';
import { Badge } from '../../../components/Badge/Badge.tsx';
import { Button } from '../../../components/Button/Button.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Pagination } from '../../../components/Pagination/Pagination.tsx';
import { Select } from '../../../components/Select/Select.tsx';
import { Table, nextSort } from '../../../components/Table/Table.tsx';
import type { SortOrder, TableColumn } from '../../../components/Table/Table.tsx';
import { TextField } from '../../../components/TextField/TextField.tsx';
import { ResetPasswordDialog } from './ResetPasswordDialog.tsx';
import { UserFormDialog } from './UserFormDialog.tsx';
import type { usersAction } from './usersAction.ts';
import styles from './UsersPage.module.scss';

// The filters as the address bar holds them: /admin/users?q=ada&role=ADMIN&isActive=true&page=2
// Everything is a string here (an empty string means "no filter"), because that is what
// the text box and the dropdowns work with. Keeping the filters in the URL means a
// reload, the back button and a shared link all show the same list.
type Filters = {
  q: string;
  role: Role | '';
  isActive: 'true' | 'false' | '';
  sort: UserSortField;
  order: SortOrder;
  page: number;
};

// What the filter form is holding: the filters, without the page and the sort (the sort
// is chosen by clicking a column heading).
type Draft = Omit<Filters, 'page' | 'sort' | 'order'>;

// What the API does when `sort` and `order` are left out: by name, A to Z.
const DEFAULT_SORT: UserSortField = 'name';
const DEFAULT_ORDER: SortOrder = 'asc';

// The table's columns; all but "Actions" sort the list when their heading is clicked.
const COLUMNS: TableColumn[] = [
  { label: 'Name', sortKey: 'name' },
  { label: 'Email', sortKey: 'email' },
  { label: 'Role', sortKey: 'role' },
  { label: 'Status', sortKey: 'status' },
  { label: 'Created', sortKey: 'createdAt' },
  { label: 'Actions' },
];

function toSort(value: string | null): UserSortField {
  return USER_SORT_FIELDS.find((field) => field === value) ?? DEFAULT_SORT;
}

function toOrder(value: string | null): SortOrder {
  return value === 'asc' || value === 'desc' ? value : DEFAULT_ORDER;
}

// Puts the sort into the address, leaving out what the API does anyway.
function setSortParams(params: URLSearchParams, sort: UserSortField, order: SortOrder) {
  if (sort !== DEFAULT_SORT) params.set('sort', sort);
  else params.delete('sort');
  if (order !== DEFAULT_ORDER) params.set('order', order);
  else params.delete('order');
}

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
  const page = Number(params.get('page'));

  return {
    q: params.get('q')?.trim() ?? '',
    role: toRole(params.get('role')),
    isActive: toIsActive(params.get('isActive')),
    sort: toSort(params.get('sort')),
    order: toOrder(params.get('order')),
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

function toDraft(filters: Filters): Draft {
  return { q: filters.q, role: filters.role, isActive: filters.isActive };
}

type UsersLoaderData = { users: Page<User>; filters: Filters };

// Only admins may manage users (docs/vision-and-features.md §8). requireRole sends
// everybody else to the "forbidden" page. The API checks the role again on every call:
// this guard just keeps the page from showing up for people who can't use it.
export async function usersLoader({ request }: LoaderFunctionArgs): Promise<UsersLoaderData> {
  const user = await requireUser(request);
  requireRole(user, ['ADMIN']);

  const filters = readFilters(new URL(request.url).searchParams);
  const users = await listUsers({
    q: filters.q || undefined,
    role: filters.role || undefined,
    isActive: filters.isActive === '' ? undefined : filters.isActive === 'true',
    // Left out when they are what the API does anyway (by name, A to Z).
    sort: filters.sort === DEFAULT_SORT ? undefined : filters.sort,
    order: filters.order === DEFAULT_ORDER ? undefined : filters.order,
    page: filters.page,
  });
  return { users, filters };
}

// Which dialog is open, if any. A "union type": the value is exactly one of these shapes,
// and `kind` tells which. null means no dialog.
type OpenDialog =
  { kind: 'create' } | { kind: 'edit'; user: User } | { kind: 'reset-password'; user: User } | null;

function formatDate(isoDate: string): string {
  return new Date(isoDate).toLocaleDateString();
}

export function UsersPage() {
  const { users, filters } = useLoaderData<typeof usersLoader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);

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
    setSortParams(next, filters.sort, filters.order);
    setSearchParams(next);
  }

  function clearFilters() {
    // The sort is not a filter, so it stays.
    const next = new URLSearchParams();
    setSortParams(next, filters.sort, filters.order);
    setSearchParams(next);
  }

  // A click on a column heading: sort by it, or turn the direction around (see Table.tsx).
  function sortBy(key: string) {
    const sort = nextSort({ key: filters.sort, order: filters.order }, key);
    const next = new URLSearchParams(searchParams);
    next.delete('page');
    setSortParams(next, toSort(sort.key), sort.order);
    setSearchParams(next);
  }

  function changePage(page: number) {
    const next = new URLSearchParams(searchParams);
    if (page > 1) {
      next.set('page', String(page));
    } else {
      next.delete('page');
    }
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
        sort={{ key: filters.sort, order: filters.order }}
        onSort={sortBy}
        isEmpty={users.items.length === 0}
        emptyMessage={hasFilters ? 'No users match these filters.' : 'There are no users yet.'}
      >
        {users.items.map((user) => (
          <tr key={user.id}>
            <td>{user.fullName}</td>
            <td>{user.email}</td>
            <td>{ROLE_LABELS[user.role]}</td>
            <td>
              <Badge tone={user.isActive ? 'success' : 'neutral'}>
                {user.isActive ? 'Active' : 'Deactivated'}
              </Badge>
            </td>
            <td>{formatDate(user.createdAt)}</td>
            <td>
              {/* The aria-labels add the person's name, so a screen reader user hears
                  "Edit Ada Lovelace" instead of the same "Edit" in every row. */}
              <div className={styles.rowActions}>
                <Button
                  variant="secondary"
                  aria-label={`Edit ${user.fullName}`}
                  onClick={() => setOpenDialog({ kind: 'edit', user })}
                >
                  Edit
                </Button>
                <Button
                  variant="secondary"
                  aria-label={`Reset password of ${user.fullName}`}
                  onClick={() => setOpenDialog({ kind: 'reset-password', user })}
                >
                  Reset password
                </Button>
                <Button
                  variant="secondary"
                  aria-label={`${user.isActive ? 'Deactivate' : 'Reactivate'} ${user.fullName}`}
                  disabled={toggleFetcher.state !== 'idle'}
                  onClick={() => toggleActive(user)}
                >
                  {user.isActive ? 'Deactivate' : 'Reactivate'}
                </Button>
              </div>
            </td>
          </tr>
        ))}
      </Table>

      <Pagination
        page={users.page}
        pageSize={users.pageSize}
        total={users.total}
        onPageChange={changePage}
      />

      {/* A dialog only exists while it is open, so each opening starts from scratch.
          `key` makes React treat editing two different users as two separate dialogs. */}
      {openDialog?.kind === 'create' && <UserFormDialog onClose={closeDialog} />}
      {openDialog?.kind === 'edit' && (
        <UserFormDialog key={openDialog.user.id} user={openDialog.user} onClose={closeDialog} />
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
