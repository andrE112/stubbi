import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLoaderData, useSearchParams } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import {
  ACTIVE_STATUSES,
  DEFAULT_PAGE_SIZE,
  idQuerySchema,
  TICKET_PRIORITIES,
  TICKET_SEARCH_MAX_LENGTH,
  TICKET_SORT,
  TICKET_STATUSES,
  ticketListQuerySchema,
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
import { Avatar } from '../../../components/Avatar/Avatar.tsx';
import { Button } from '../../../components/Button/Button.tsx';
import { Icon } from '../../../components/Icon/Icon.tsx';
import { LoadMore } from '../../../components/LoadMore/LoadMore.tsx';
import { Table } from '../../../components/Table/Table.tsx';
import type { TableColumn } from '../../../components/Table/Table.tsx';
import { loadPages, PAGES_PARAM, readPageCount } from '../../../lists/pages.ts';
import { readSort, sortForApi, useUrlSort, writeSort } from '../../../lists/sorting.ts';
import type { Sort } from '../../../lists/sorting.ts';
import { TicketPriorityBadge } from '../../../components/TicketPriorityBadge/TicketPriorityBadge.tsx';
import { TicketStatusBadge } from '../../../components/TicketStatusBadge/TicketStatusBadge.tsx';
import { OverdueBadge } from '../../../components/OverdueBadge/OverdueBadge.tsx';
import { TakeButton } from './TakeButton.tsx';
import { AssigneeCell } from './AssigneeCell.tsx';
import { formatDateTime, formatTimeAgo } from '../../../tickets/format.ts';
import { UserName } from '../../../components/UserName/UserName.tsx';
import { PRIORITY_LABELS, STATUS_LABELS } from '../../../tickets/labels.ts';
import styles from './TicketsPage.module.scss';

// The filters as the address bar holds them, e.g.
//   /tickets?assignee=me&status=NEW&q=printer&sort=priority&order=desc&pages=2
// (`pages` is how many pages of the list are shown: lists/pages.ts.)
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
};

/**
 * The status filter: no filter, one status, or 'ACTIVE' (New, In progress and Waiting on
 * requester together), which the dashboards link to (/tickets?status=ACTIVE).
 */
type StatusFilter = TicketStatus | 'ACTIVE' | '';

// What the filter bar is holding: the same as the filters, minus the tab.
// (The sort is chosen by clicking a column heading: lists/sorting.ts.)
type Draft = Omit<Filters, 'assignee'>;

// How long the search waits after the last key press before it searches (ADR-011: filters
// apply at once, the search after a short pause in typing, or at once with Enter).
const SEARCH_PAUSE_MS = 500;

/**
 * When something happened, as "2 hours ago" or "yesterday" (ADR-011), with the full date
 * and time in the tooltip and in `dateTime` for the browser. Over a week back it is the date.
 */
function RelativeTime({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={formatDateTime(iso)}>
      {formatTimeAgo(iso)}
    </time>
  );
}

// The table's columns. Those with a `sortKey` (a field of TICKET_SORT) sort the list when
// their heading is clicked. Assignees sorts by the first name in the cell.
//
// When the list is narrower than the whole table, the columns with a `className` fold away
// one by one (Updated first, then Category, Created and Requester) and show as a grey line
// under the title instead; on a phone every row becomes a card. The widths are in
// TicketsPage.module.scss, so the list never needs a sideways scroll bar.
const COLUMNS: TableColumn[] = [
  { label: '#', sortKey: 'id' },
  { label: 'Title', sortKey: 'title' },
  { label: 'Status', sortKey: 'status' },
  { label: 'Priority', sortKey: 'priority' },
  { label: 'Category', sortKey: 'category', className: styles.colCategory },
  { label: 'Requester', sortKey: 'requester', className: styles.colRequester },
  { label: 'Assignees', sortKey: 'assignees' },
  { label: 'Created', sortKey: 'createdAt', className: styles.colCreated },
  { label: 'Updated', sortKey: 'updatedAt', className: styles.colUpdated },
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

// The category and the days are checked with the API's own schemas (shared/), so the page
// accepts exactly what the API accepts: a real ID, and real days like "2026-11-03"
// (not 2026-02-31).
function toCategoryId(value: string | null): string {
  const result = idQuerySchema.safeParse(value);
  return result.success ? String(result.data) : '';
}

function toDay(value: string | null): string {
  const result = ticketListQuerySchema.shape.createdFrom.safeParse(value ?? undefined);
  return result.success && result.data ? result.data : '';
}

function readFilters(params: URLSearchParams, isStaff: boolean): Filters {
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
  return Object.values(toDraft(filters)).some(Boolean);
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
  const sort = sortForApi(readSort(params, TICKET_SORT), TICKET_SORT);
  const [tickets, categories] = await Promise.all([
    // As many pages as the address asks for (`pages`), as one list: it grows while the
    // person scrolls (LoadMore).
    loadPages(readPageCount(params), DEFAULT_PAGE_SIZE, (page, pageSize) =>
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
        ...sort,
        page,
        pageSize,
      }),
    ),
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

  // The filter bar's fields show `draft` ("controlled" fields: React holds their values).
  // A choice in a dropdown, a date or the checkbox applies at once; the search box applies
  // after a pause in typing or with Enter.
  const [draft, setDraft] = useState<Draft>(() => toDraft(filters));
  // When the filters in the address change some other way (a link, the back button,
  // "Clear"), the fields start again from them. (Updating state while rendering when a
  // value changed is React's recommended way for this; see NotificationBell.tsx.) The key
  // is made of the values, so reloading the same list (paging, sorting, live updates)
  // keeps a search that was typed but not applied yet.
  const filtersKey = Object.values(toDraft(filters)).join('|');
  const [seenKey, setSeenKey] = useState(filtersKey);
  if (filtersKey !== seenKey) {
    setSeenKey(filtersKey);
    // Keep the search box as typed (with its spaces) if it is the search now applied.
    setDraft((current) => ({
      ...toDraft(filters),
      q: current.q.trim() === filters.q ? current.q : filters.q,
    }));
  }

  // The search waiting for the pause in typing; cancelled by the next key press.
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(searchTimer.current), []);

  const filtered = hasActiveFilters(filters);

  /** Puts these filters into the address, which loads the matching list. */
  function apply(next: Draft) {
    clearTimeout(searchTimer.current);
    // Only filters that are set go into the address, which keeps it short. `page` is left
    // out on purpose: a new search starts on page 1. The view tab stays as it is. The
    // loader checks every value again when it reads the address.
    const params = new URLSearchParams();
    if (filters.assignee) params.set('assignee', filters.assignee);
    const q = next.q.trim();
    if (q) params.set('q', q);
    if (next.status) params.set('status', next.status);
    if (next.priority) params.set('priority', next.priority);
    if (next.categoryId) params.set('categoryId', next.categoryId);
    if (next.createdFrom) params.set('createdFrom', next.createdFrom);
    if (next.createdTo) params.set('createdTo', next.createdTo);
    if (next.overdue) params.set('overdue', 'true');
    writeSort(params, sortForSearch(q, sort), TICKET_SORT);
    // Nothing changed (e.g. only a space typed): no new address, no reload.
    if (params.toString() !== searchParams.toString()) setSearchParams(params);
  }

  // "Apply what the fields show now", kept up to date after every render (a ref, so the
  // search timer can reach the newest one).
  const applyDraft = useRef(() => {});
  useEffect(() => {
    applyDraft.current = () => apply(draft);
  });

  /** A dropdown, a date or the checkbox changed: show it and apply it at once. */
  function change<K extends keyof Draft>(name: K, value: Draft[K]) {
    const next = { ...draft, [name]: value };
    setDraft(next);
    apply(next);
  }

  /** A key typed in the search box: show it, search after a pause. */
  function changeSearch(q: string) {
    setDraft({ ...draft, q });
    clearTimeout(searchTimer.current);
    // Calls the newest `applyDraft` when the time is up, not the one of this key press: if
    // a tab, a sort or another filter changed in the meantime, the search goes with those.
    searchTimer.current = setTimeout(() => applyDraft.current(), SEARCH_PAUSE_MS);
  }

  // Enter in the search box submits the form: search now.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply(draft);
  }

  function clearFilters() {
    clearTimeout(searchTimer.current);
    // Clearing the filters keeps the view tab and the sort: they are other kinds of choice.
    const next = new URLSearchParams();
    if (filters.assignee) next.set('assignee', filters.assignee);
    writeSort(next, sortForSearch('', sort), TICKET_SORT);
    setSearchParams(next);
  }

  // The address a view tab points to: the current filters with another tab, from the top.
  function viewSearch(view: View): string {
    const next = new URLSearchParams(searchParams);
    next.delete(PAGES_PARAM);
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
    // In the queue the columns fold a little earlier: it has the "Take it" column too.
    <div className={inQueue ? `${styles.page} ${styles.queue}` : styles.page}>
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

      {/* The filter bar (ADR-011): compact fields in one row that apply as soon as they are
          changed. The labels are there for screen readers (and the tests); on screen the
          fields say what they are ("All statuses"). A field that filters is highlighted. */}
      <form className={styles.filters} onSubmit={handleSubmit} aria-label="Filter tickets">
        <div className={styles.search}>
          <label htmlFor="filter-q" className={styles.srOnly}>
            Search
          </label>
          <Icon name="search" size="sm" />
          <input
            id="filter-q"
            type="search"
            name="q"
            className={styles.searchInput}
            placeholder="Search title, text or #number"
            maxLength={TICKET_SEARCH_MAX_LENGTH}
            value={draft.q}
            onChange={(event) => changeSearch(event.currentTarget.value)}
          />
        </div>

        <label htmlFor="filter-status" className={styles.srOnly}>
          Status
        </label>
        <select
          id="filter-status"
          className={draft.status ? `${styles.chip} ${styles.chipOn}` : styles.chip}
          value={draft.status}
          onChange={(event) => change('status', toStatus(event.currentTarget.value))}
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active (not resolved or closed)</option>
          {TICKET_STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS_LABELS[status]}
            </option>
          ))}
        </select>

        <label htmlFor="filter-priority" className={styles.srOnly}>
          Priority
        </label>
        <select
          id="filter-priority"
          className={draft.priority ? `${styles.chip} ${styles.chipOn}` : styles.chip}
          value={draft.priority}
          onChange={(event) => change('priority', toPriority(event.currentTarget.value))}
        >
          <option value="">All priorities</option>
          {TICKET_PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {PRIORITY_LABELS[priority]}
            </option>
          ))}
        </select>

        <label htmlFor="filter-category" className={styles.srOnly}>
          Category
        </label>
        <select
          id="filter-category"
          className={draft.categoryId ? `${styles.chip} ${styles.chipOn}` : styles.chip}
          value={draft.categoryId}
          onChange={(event) => change('categoryId', event.currentTarget.value)}
        >
          <option value="">All categories</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.isActive ? category.name : `${category.name} (inactive)`}
            </option>
          ))}
        </select>

        {/* The two days as one group: "Created" on screen, each field named for screen
            readers. */}
        <div
          className={
            draft.createdFrom || draft.createdTo ? `${styles.dates} ${styles.chipOn}` : styles.dates
          }
          role="group"
          aria-label="Created"
        >
          <span aria-hidden="true">Created</span>
          <label htmlFor="filter-created-from" className={styles.srOnly}>
            Created from
          </label>
          <input
            id="filter-created-from"
            type="date"
            className={styles.date}
            value={draft.createdFrom}
            onChange={(event) => change('createdFrom', event.currentTarget.value)}
          />
          <span aria-hidden="true">–</span>
          <label htmlFor="filter-created-to" className={styles.srOnly}>
            Created to
          </label>
          <input
            id="filter-created-to"
            type="date"
            className={styles.date}
            value={draft.createdTo}
            onChange={(event) => change('createdTo', event.currentTarget.value)}
          />
        </div>

        {isStaff && (
          // Past a deadline of the SLA (F-18): only Support and Admin see deadlines.
          <label className={draft.overdue ? `${styles.toggle} ${styles.chipOn}` : styles.toggle}>
            <input
              type="checkbox"
              checked={draft.overdue}
              onChange={(event) => change('overdue', event.currentTarget.checked)}
            />
            Overdue only
          </label>
        )}

        {filtered && (
          <Button variant="quiet" onClick={clearFilters}>
            Clear
          </Button>
        )}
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
          // The title's link covers the whole row (CSS), so a click anywhere opens the
          // ticket; the other links and buttons in it stay on top and keep working.
          <tr key={ticket.id} className={styles.row}>
            <td className={styles.number}>{`#${ticket.id}`}</td>
            <td className={styles.titleCell}>
              <Link to={`/tickets/${ticket.id}`} className={styles.title}>
                {ticket.title}
              </Link>
              {/* What the folded columns hold, each piece shown only while its column is
                  hidden (so a screen reader never hears it twice). */}
              <span className={styles.meta}>
                <span className={styles.metaCategory}>{ticket.category.name}</span>
                <span className={styles.metaRequester}>
                  <UserName user={ticket.requester} />
                </span>
                <span className={styles.metaCreated}>
                  Created <RelativeTime iso={ticket.createdAt} />
                </span>
                <span className={styles.metaUpdated}>
                  Updated <RelativeTime iso={ticket.updatedAt} />
                </span>
              </span>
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
            <td className={styles.colCategory}>{ticket.category.name}</td>
            <td className={styles.colRequester}>
              <span className={styles.person}>
                <Avatar name={ticket.requester.fullName} id={ticket.requester.id} size="sm" />
                <UserName user={ticket.requester} />
              </span>
            </td>
            <td>
              <AssigneeCell assignees={ticket.assignees} groups={ticket.groups} />
            </td>
            <td className={`${styles.when} ${styles.colCreated}`}>
              <RelativeTime iso={ticket.createdAt} />
            </td>
            <td className={`${styles.when} ${styles.colUpdated}`}>
              <RelativeTime iso={ticket.updatedAt} />
            </td>
            {inQueue && (
              <td className={styles.action}>
                <TakeButton ticketId={ticket.id} title={ticket.title} />
              </td>
            )}
          </tr>
        ))}
      </Table>

      {/* More tickets load by themselves near the end of the list. */}
      <LoadMore shown={tickets.items.length} total={tickets.total} noun="tickets" />
    </div>
  );
}
