import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLoaderData, useSearchParams } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import {
  ACTIVE_STATUSES,
  MAX_ID,
  TICKET_PRIORITIES,
  TICKET_SEARCH_MAX_LENGTH,
  TICKET_SORT,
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
import { Table } from '../../../components/Table/Table.tsx';
import type { TableColumn } from '../../../components/Table/Table.tsx';
import { readSort, sortForApi, useUrlSort, writeSort } from '../../../lists/sorting.ts';
import type { Sort } from '../../../lists/sorting.ts';
import { TextField } from '../../../components/TextField/TextField.tsx';
import { TicketPriorityBadge } from '../../../components/TicketPriorityBadge/TicketPriorityBadge.tsx';
import { TicketStatusBadge } from '../../../components/TicketStatusBadge/TicketStatusBadge.tsx';
import { OverdueBadge } from '../../../components/OverdueBadge/OverdueBadge.tsx';
import { TakeButton } from './TakeButton.tsx';
import { formatDate } from '../../../tickets/format.ts';
import { AssigneeNames } from '../../../components/UserName/AssigneeNames.tsx';
import { UserName } from '../../../components/UserName/UserName.tsx';
import { PRIORITY_LABELS, STATUS_LABELS } from '../../../tickets/labels.ts';
import styles from './TicketsPage.module.scss';

// The filters as the address bar holds them, e.g.
//   /tickets?assignee=me&status=NEW&q=printer&sort=priority&order=desc&page=2
// Everything is a string here (an empty string means "no filter"), because that is what
// the text boxes and the dropdowns work with. Keeping the filters in the URL means a
// reload, the back button and a shared link all show the same list (same idea as UsersPage).
type View = 'me' | 'none' | 'queue' | '';

type Filters = {
  /** The view tab: '' = all tickets, 'me' = assigned to me, 'none' = unassigned. */
  assignee: View;
  q: string;
  /** One status, or 'ACTIVE' for every status still to be worked on. */
  status: StatusFilter;
  priority: TicketPriority | '';
  categoryId: string;
  createdFrom: string;
  createdTo: string;
  /** Only tickets past an SLA deadline (staff only; F-18). */
  overdue: boolean;
  page: number;
};

/**
 * The status filter: no filter, one status, or 'ACTIVE' (New, In progress and Waiting on
 * requester together), which the dashboards link to (/tickets?status=ACTIVE).
 */
type StatusFilter = TicketStatus | 'ACTIVE' | '';

// What the filter form is holding: the same as the filters, minus the tab and the page.
// (The sort is chosen by clicking a column heading: lists/sorting.ts.)
type Draft = Omit<Filters, 'assignee' | 'page'>;

// The table's columns. Those with a `sortKey` (a field of TICKET_SORT) sort the list when
// their heading is clicked. Assignees sorts by the first name in the cell.
const COLUMNS: TableColumn[] = [
  { label: '#', sortKey: 'id' },
  { label: 'Title', sortKey: 'title' },
  { label: 'Status', sortKey: 'status' },
  { label: 'Priority', sortKey: 'priority' },
  { label: 'Category', sortKey: 'category' },
  { label: 'Requester', sortKey: 'requester' },
  { label: 'Assignees', sortKey: 'assignees' },
  { label: 'Created', sortKey: 'createdAt' },
  { label: 'Updated', sortKey: 'updatedAt' },
];

const VIEW_TABS: { view: View; label: string }[] = [
  { view: '', label: 'All' },
  { view: 'me', label: 'Assigned to me' },
  { view: 'none', label: 'Unassigned' },
  // F-24: the active tickets of my teams that nobody has taken yet.
  { view: 'queue', label: "My teams' queue" },
];

// Values that make no sense (an unknown status, a page like "abc") are turned into "no
// filter" instead of causing an error: anyone can type anything into the address bar.
function toView(value: string | null): View {
  return value === 'me' || value === 'none' || value === 'queue' ? value : '';
}

function toStatus(value: string | null): StatusFilter {
  if (value === 'ACTIVE') return value;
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
    // Requesters don't see deadlines, so they have no such filter either.
    overdue: isStaff && params.get('overdue') === 'true',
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
    overdue: filters.overdue,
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
    filters.createdTo !== '' ||
    filters.overdue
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

  const params = new URL(request.url).searchParams;
  const filters = readFilters(params, isStaff);
  const [tickets, categories] = await Promise.all([
    listTickets({
      assignee: filters.assignee || undefined,
      q: filters.q || undefined,
      // "Active" is not a status of its own: it asks for the three that are.
      status: filters.status === 'ACTIVE' ? ACTIVE_STATUSES : filters.status || undefined,
      priority: filters.priority || undefined,
      categoryId: filters.categoryId ? Number(filters.categoryId) : undefined,
      createdFrom: filters.createdFrom || undefined,
      createdTo: filters.createdTo || undefined,
      overdue: filters.overdue || undefined,
      ...sortForApi(readSort(params, TICKET_SORT), TICKET_SORT),
      page: filters.page,
    }),
    // Staff may filter by a deactivated category too: older tickets keep their category.
    listCategories({ includeInactive: isStaff }),
  ]);
  return { tickets, categories, filters, isStaff };
}

/**
 * The sort that goes with a newly applied search. Searched tickets are listed best match
 * first (`sort=relevance` in the address, so no column heading shows as sorted), unless a
 * column was chosen. Without search words there is nothing to be relevant to, so the list
 * goes back to the usual order. A click on a heading replaces relevance like any sort.
 */
function sortForSearch(q: string, sort: Sort<TicketSortField>): Sort<TicketSortField> {
  const usual = { key: TICKET_SORT.defaults.sort, order: TICKET_SORT.defaults.order };
  const columnChosen =
    sort.key !== 'relevance' && (sort.key !== usual.key || sort.order !== usual.order);
  if (q && !columnChosen) return { key: 'relevance', order: 'desc' };
  if (!q && sort.key === 'relevance') return usual;
  return sort;
}

export function TicketsPage() {
  const { tickets, categories, filters, isStaff } = useLoaderData<typeof ticketsLoader>();
  const [searchParams, setSearchParams] = useSearchParams();
  // The column the list is sorted by, and what a click on a heading does (lists/sorting.ts).
  const { sort, onSort } = useUrlSort(TICKET_SORT);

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
    if (draft.overdue) next.set('overdue', 'true');
    writeSort(next, sortForSearch(draft.q.trim(), sort), TICKET_SORT);
    setSearchParams(next);
  }

  function clearFilters() {
    // Clearing the filters keeps the view tab and the sort: they are other kinds of choice.
    const next = new URLSearchParams();
    if (filters.assignee) next.set('assignee', filters.assignee);
    writeSort(next, sortForSearch('', sort), TICKET_SORT);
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
    // The queue starts with the most urgent tickets, unless a column was chosen already.
    // Leaving it drops that sort again, so the other tabs keep their own (newest first).
    const queueSort = next.get('sort') === 'priority' && next.get('order') === 'desc';
    if (view === 'queue' && !next.has('sort')) {
      next.set('sort', 'priority');
      next.set('order', 'desc');
    } else if (view !== 'queue' && filters.assignee === 'queue' && queueSort) {
      next.delete('sort');
      next.delete('order');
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
  const inQueue = filters.assignee === 'queue';
  const emptyMessage = inQueue
    ? "Your teams' queue is empty: every ticket of your teams has been taken."
    : filtered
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
          <option value="ACTIVE">Active (not resolved or closed)</option>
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
        {isStaff && (
          // Past a deadline of the SLA (F-18): only Support and Admin see deadlines.
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={draft.overdue}
              onChange={(event) => setDraft({ ...draft, overdue: event.target.checked })}
            />
            Overdue only
          </label>
        )}
        <div className={styles.filterButtons}>
          <Button type="submit">Apply filters</Button>
          {filtered && (
            <Button variant="secondary" onClick={clearFilters}>
              Clear
            </Button>
          )}
        </div>
      </form>

      {inQueue && (
        <p className={styles.hint}>
          Active tickets of the groups you are in that no one has taken yet. <em>Take it</em>{' '}
          assigns you; the group stays on the ticket.
        </p>
      )}

      <Table
        caption={heading}
        // In the queue each row has a "Take it" button.
        columns={inQueue ? [...COLUMNS, { label: 'Action' }] : COLUMNS}
        sort={sort}
        onSort={onSort}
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
              <span className={styles.badges}>
                <TicketStatusBadge status={ticket.status} />
                <OverdueBadge sla={ticket.sla} />
              </span>
            </td>
            <td>
              <TicketPriorityBadge priority={ticket.priority} />
            </td>
            <td>{ticket.category.name}</td>
            <td>
              <UserName user={ticket.requester} />
            </td>
            <td>
              <AssigneeNames assignees={ticket.assignees} groups={ticket.groups} />
            </td>
            <td>{formatDate(ticket.createdAt)}</td>
            <td>{formatDate(ticket.updatedAt)}</td>
            {inQueue && (
              <td>
                <TakeButton ticketId={ticket.id} title={ticket.title} />
              </td>
            )}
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
