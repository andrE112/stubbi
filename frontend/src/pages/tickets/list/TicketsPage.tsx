import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLoaderData, useSearchParams } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import {
  MAX_ID,
  TICKET_PRIORITIES,
  TICKET_SEARCH_MAX_LENGTH,
  TICKET_SORT_FIELDS,
  TICKET_STATUSES,
} from '@stubbi/shared';
import type {
  Category,
  Page,
  TicketListItem,
  TicketPriority,
  TicketSortField,
  TicketStatus,
} from '@stubbi/shared';
import { listCategories } from '../../../api/categories.ts';
import { listTickets } from '../../../api/tickets.ts';
import { requireUser } from '../../../auth/guards.ts';
import { Button } from '../../../components/Button/Button.tsx';
import { Pagination } from '../../../components/Pagination/Pagination.tsx';
import { Select } from '../../../components/Select/Select.tsx';
import { Table, nextSort } from '../../../components/Table/Table.tsx';
import type { SortOrder, TableColumn } from '../../../components/Table/Table.tsx';
import { TextField } from '../../../components/TextField/TextField.tsx';
import { TicketPriorityBadge } from '../../../components/TicketPriorityBadge/TicketPriorityBadge.tsx';
import { TicketStatusBadge } from '../../../components/TicketStatusBadge/TicketStatusBadge.tsx';
import { formatAssignees, formatDate } from '../../../tickets/format.ts';
import { PRIORITY_LABELS, STATUS_LABELS } from '../../../tickets/labels.ts';
import styles from './TicketsPage.module.scss';

// The filters as the address bar holds them, e.g.
//   /tickets?assignee=me&status=NEW&q=printer&sort=priority&order=desc&page=2
// Everything is a string here (an empty string means "no filter"), because that is what
// the text boxes and the dropdowns work with. Keeping the filters in the URL means a
// reload, the back button and a shared link all show the same list (same idea as UsersPage).
type View = 'me' | 'none' | '';

type Filters = {
  /** The view tab: '' = all tickets, 'me' = assigned to me, 'none' = unassigned. */
  assignee: View;
  q: string;
  status: TicketStatus | '';
  priority: TicketPriority | '';
  categoryId: string;
  createdFrom: string;
  createdTo: string;
  sort: TicketSortField;
  order: SortOrder;
  page: number;
};

// What the filter form is holding: the same as the filters, minus the tab, the page and
// the sort (the sort is chosen by clicking a column heading, not in the form).
type Draft = Omit<Filters, 'assignee' | 'page' | 'sort' | 'order'>;

// These are what the API uses when `sort` and `order` are left out.
const DEFAULT_SORT: TicketSortField = 'createdAt';
const DEFAULT_ORDER: SortOrder = 'desc';

// The table's columns. Those with a `sortKey` sort the list when their heading is clicked;
// the assignees can be several people and groups, so that column has no clear order.
const COLUMNS: TableColumn[] = [
  { label: '#', sortKey: 'id' },
  { label: 'Title', sortKey: 'title' },
  { label: 'Status', sortKey: 'status' },
  { label: 'Priority', sortKey: 'priority' },
  { label: 'Category', sortKey: 'category' },
  { label: 'Requester', sortKey: 'requester' },
  { label: 'Assignees' },
  { label: 'Created', sortKey: 'createdAt' },
  { label: 'Updated', sortKey: 'updatedAt' },
];

const VIEW_TABS: { view: View; label: string }[] = [
  { view: '', label: 'All' },
  { view: 'me', label: 'Assigned to me' },
  { view: 'none', label: 'Unassigned' },
];

// Values that make no sense (an unknown status, a page like "abc") are turned into "no
// filter" instead of causing an error: anyone can type anything into the address bar.
function toView(value: string | null): View {
  return value === 'me' || value === 'none' ? value : '';
}

function toStatus(value: string | null): TicketStatus | '' {
  return TICKET_STATUSES.find((status) => status === value) ?? '';
}

function toPriority(value: string | null): TicketPriority | '' {
  return TICKET_PRIORITIES.find((priority) => priority === value) ?? '';
}

function toCategoryId(value: string | null): string {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= MAX_ID ? String(id) : '';
}

// A day as "2026-11-03". Reading it back through Date weeds out impossible days like 2026-02-31.
function toDay(value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : '';
}

function toSort(value: string | null): TicketSortField {
  return TICKET_SORT_FIELDS.find((field) => field === value) ?? DEFAULT_SORT;
}

function toOrder(value: string | null): SortOrder {
  return value === 'asc' || value === 'desc' ? value : DEFAULT_ORDER;
}

function readFilters(params: URLSearchParams, isStaff: boolean): Filters {
  const page = Number(params.get('page'));

  return {
    // Requesters only ever see their own tickets, so they have no view tabs to read.
    assignee: isStaff ? toView(params.get('assignee')) : '',
    // Cut to the length the API accepts; a longer one (e.g. in a pasted link) would be refused.
    q: params.get('q')?.trim().slice(0, TICKET_SEARCH_MAX_LENGTH) ?? '',
    status: toStatus(params.get('status')),
    priority: toPriority(params.get('priority')),
    categoryId: toCategoryId(params.get('categoryId')),
    createdFrom: toDay(params.get('createdFrom')),
    createdTo: toDay(params.get('createdTo')),
    sort: toSort(params.get('sort')),
    order: toOrder(params.get('order')),
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

function toDraft(filters: Filters): Draft {
  return {
    q: filters.q,
    status: filters.status,
    priority: filters.priority,
    categoryId: filters.categoryId,
    createdFrom: filters.createdFrom,
    createdTo: filters.createdTo,
  };
}

// True when something narrows the list down (the sort order does not).
function hasActiveFilters(filters: Filters): boolean {
  return (
    filters.q !== '' ||
    filters.status !== '' ||
    filters.priority !== '' ||
    filters.categoryId !== '' ||
    filters.createdFrom !== '' ||
    filters.createdTo !== ''
  );
}

type TicketsLoaderData = {
  tickets: Page<TicketListItem>;
  categories: Category[];
  filters: Filters;
  isStaff: boolean;
};

// Every logged-in role may open this page. What each one sees is decided by the API:
// requesters automatically get only their own tickets.
export async function ticketsLoader({ request }: LoaderFunctionArgs): Promise<TicketsLoaderData> {
  const user = await requireUser(request);
  const isStaff = user.role !== 'REQUESTER';

  const filters = readFilters(new URL(request.url).searchParams, isStaff);
  const [tickets, categories] = await Promise.all([
    listTickets({
      assignee: filters.assignee || undefined,
      q: filters.q || undefined,
      status: filters.status || undefined,
      priority: filters.priority || undefined,
      categoryId: filters.categoryId ? Number(filters.categoryId) : undefined,
      createdFrom: filters.createdFrom || undefined,
      createdTo: filters.createdTo || undefined,
      sort: filters.sort,
      order: filters.order,
      page: filters.page,
    }),
    // Staff may filter by a deactivated category too: older tickets keep their category.
    listCategories({ includeInactive: isStaff }),
  ]);
  return { tickets, categories, filters, isStaff };
}

// Puts the sort into the address, leaving out what the API does anyway (newest first).
function setSortParams(params: URLSearchParams, sort: TicketSortField, order: SortOrder) {
  if (sort !== DEFAULT_SORT) params.set('sort', sort);
  else params.delete('sort');
  if (order !== DEFAULT_ORDER) params.set('order', order);
  else params.delete('order');
}

export function TicketsPage() {
  const { tickets, categories, filters, isStaff } = useLoaderData<typeof ticketsLoader>();
  const [searchParams, setSearchParams] = useSearchParams();

  // What the person has typed into the filter form but not applied yet.
  const [draft, setDraft] = useState(toDraft(filters));
  // The form should show the filters of the address again whenever those filters change
  // (a link, the back button, "Clear"). Comparing with the last ones we saw and updating
  // during the render is React's way to do that without an effect; see "Adjusting some
  // state when a prop changes" in the React docs.
  //
  // The comparison is on the values, not on the object: the loader builds a new object
  // every time the list reloads, and comparing objects would throw away whatever the
  // person had typed into the search box but not applied yet.
  const draftFilters = toDraft(filters);
  const filtersKey = Object.values(draftFilters).join('|');
  const [seenFiltersKey, setSeenFiltersKey] = useState(filtersKey);
  if (filtersKey !== seenFiltersKey) {
    setSeenFiltersKey(filtersKey);
    setDraft(draftFilters);
  }

  const filtered = hasActiveFilters(filters);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Only filters that are set go into the address, which keeps it short. `page` is
    // left out on purpose: a new search starts on page 1. The view tab stays as it is.
    const next = new URLSearchParams();
    if (filters.assignee) next.set('assignee', filters.assignee);
    if (draft.q.trim()) next.set('q', draft.q.trim());
    if (draft.status) next.set('status', draft.status);
    if (draft.priority) next.set('priority', draft.priority);
    if (draft.categoryId) next.set('categoryId', draft.categoryId);
    if (draft.createdFrom) next.set('createdFrom', draft.createdFrom);
    if (draft.createdTo) next.set('createdTo', draft.createdTo);
    setSortParams(next, filters.sort, filters.order);
    setSearchParams(next);
  }

  function clearFilters() {
    // Clearing the filters keeps the view tab and the sort: they are other kinds of choice.
    const next = new URLSearchParams();
    if (filters.assignee) next.set('assignee', filters.assignee);
    setSortParams(next, filters.sort, filters.order);
    setSearchParams(next);
  }

  // A click on a column heading: sort by it, or turn the direction around if the list is
  // sorted by it already. The other filters stay; the list starts again on page 1.
  function sortBy(key: string) {
    const sort = nextSort({ key: filters.sort, order: filters.order }, key);
    const next = new URLSearchParams(searchParams);
    next.delete('page');
    setSortParams(next, toSort(sort.key), sort.order);
    setSearchParams(next);
  }

  // The address a view tab points to: the current filters with another tab, on page 1.
  function viewSearch(view: View): string {
    const next = new URLSearchParams(searchParams);
    next.delete('page');
    if (view) {
      next.set('assignee', view);
    } else {
      next.delete('assignee');
    }
    return next.toString();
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

  const heading = isStaff ? 'Tickets' : 'My tickets';
  const emptyMessage = filtered
    ? 'No tickets match these filters.'
    : isStaff
      ? 'There are no tickets here yet.'
      : 'You have not created any tickets yet.';

  return (
    <div className={styles.page}>
      <h1>{heading}</h1>

      {/* The view tabs are only for Support and Admin. They are plain links, so the
          chosen view is part of the address like every other filter. */}
      {isStaff && (
        <nav aria-label="Ticket views" className={styles.tabs}>
          {VIEW_TABS.map(({ view, label }) => (
            <Link
              key={label}
              to={{ search: viewSearch(view) }}
              aria-current={filters.assignee === view ? 'page' : undefined}
              className={
                filters.assignee === view ? `${styles.tab} ${styles.tabActive}` : styles.tab
              }
            >
              {label}
            </Link>
          ))}
        </nav>
      )}

      <form className={styles.filters} onSubmit={applyFilters} aria-label="Filter tickets">
        <TextField
          id="filter-q"
          label="Search"
          type="search"
          placeholder="Title or number"
          value={draft.q}
          onChange={(event) => setDraft({ ...draft, q: event.target.value })}
        />
        <Select
          id="filter-status"
          label="Status"
          value={draft.status}
          onChange={(event) => setDraft({ ...draft, status: toStatus(event.target.value) })}
        >
          <option value="">All statuses</option>
          {TICKET_STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS_LABELS[status]}
            </option>
          ))}
        </Select>
        <Select
          id="filter-priority"
          label="Priority"
          value={draft.priority}
          onChange={(event) => setDraft({ ...draft, priority: toPriority(event.target.value) })}
        >
          <option value="">All priorities</option>
          {TICKET_PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {PRIORITY_LABELS[priority]}
            </option>
          ))}
        </Select>
        <Select
          id="filter-category"
          label="Category"
          value={draft.categoryId}
          onChange={(event) => setDraft({ ...draft, categoryId: toCategoryId(event.target.value) })}
        >
          <option value="">All categories</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.isActive ? category.name : `${category.name} (inactive)`}
            </option>
          ))}
        </Select>
        <TextField
          id="filter-created-from"
          label="Created from"
          type="date"
          value={draft.createdFrom}
          onChange={(event) => setDraft({ ...draft, createdFrom: toDay(event.target.value) })}
        />
        <TextField
          id="filter-created-to"
          label="Created to"
          type="date"
          value={draft.createdTo}
          onChange={(event) => setDraft({ ...draft, createdTo: toDay(event.target.value) })}
        />
        <div className={styles.filterButtons}>
          <Button type="submit">Apply filters</Button>
          {filtered && (
            <Button variant="secondary" onClick={clearFilters}>
              Clear
            </Button>
          )}
        </div>
      </form>

      <Table
        caption={heading}
        columns={COLUMNS}
        sort={{ key: filters.sort, order: filters.order }}
        onSort={sortBy}
        isEmpty={tickets.items.length === 0}
        emptyMessage={emptyMessage}
      >
        {tickets.items.map((ticket) => (
          <tr key={ticket.id}>
            <td>{`#${ticket.id}`}</td>
            <td>
              <Link to={`/tickets/${ticket.id}`}>{ticket.title}</Link>
            </td>
            <td>
              <TicketStatusBadge status={ticket.status} />
            </td>
            <td>
              <TicketPriorityBadge priority={ticket.priority} />
            </td>
            <td>{ticket.category.name}</td>
            <td>{ticket.requester.fullName}</td>
            <td>{formatAssignees(ticket.assignees, ticket.groups)}</td>
            <td>{formatDate(ticket.createdAt)}</td>
            <td>{formatDate(ticket.updatedAt)}</td>
          </tr>
        ))}
      </Table>

      <Pagination
        page={tickets.page}
        pageSize={tickets.pageSize}
        total={tickets.total}
        onPageChange={changePage}
      />
    </div>
  );
}
