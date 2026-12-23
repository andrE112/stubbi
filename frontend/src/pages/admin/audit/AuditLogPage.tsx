import { Form, Link, useLoaderData } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import {
  AUDIT_ACTIONS,
  AUDIT_ACTION_LABELS,
  AUDIT_SEARCH_MAX_LENGTH,
  AUDIT_SORT,
  DEFAULT_PAGE_SIZE,
  auditActionSchema,
  auditLogQuerySchema,
} from '@stubbi/shared';
import type { AuditLogEntry, Page } from '@stubbi/shared';
import { listAuditLog } from '../../../api/audit.ts';
import { requireRole, requireUser } from '../../../auth/guards.ts';
import { Button } from '../../../components/Button/Button.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { LoadMore } from '../../../components/LoadMore/LoadMore.tsx';
import { Select } from '../../../components/Select/Select.tsx';
import { Table } from '../../../components/Table/Table.tsx';
import type { TableColumn } from '../../../components/Table/Table.tsx';
import { TextField } from '../../../components/TextField/TextField.tsx';
import { UserName } from '../../../components/UserName/UserName.tsx';
import { loadPages, readPageCount } from '../../../lists/pages.ts';
import { readSort, sortForApi, useUrlSort, writeSort } from '../../../lists/sorting.ts';
import { formatDateTime } from '../../../tickets/format.ts';
import styles from './AuditLogPage.module.scss';

// The columns with a `sortKey` (a field of AUDIT_SORT) sort the list. The other two are put
// together from several tables, so the database can't sort by them.
const COLUMNS: TableColumn[] = [
  { label: 'When', sortKey: 'createdAt' },
  { label: 'Done by', sortKey: 'actor' },
  { label: 'Action', sortKey: 'action' },
  { label: 'About' },
  { label: 'Details' },
];

/** What the filter form shows: every filter as text, '' when it is not set. */
type Filters = { action: string; q: string; from: string; to: string };

type AuditLogData = {
  filters: Filters;
  /** Why the filters can't be used, e.g. the last day is before the first. */
  problem: string | null;
  /** Null when the filters can't be used. */
  entries: Page<AuditLogEntry> | null;
};

// The filters live in the address, like on the other lists:
//   /admin/audit-log?action=USER_CREATED&q=ada&from=2026-12-01&to=2026-12-31
// An action that doesn't exist counts as "all actions".
function readFilters(params: URLSearchParams): Filters {
  const action = auditActionSchema.safeParse(params.get('action'));
  return {
    action: action.success ? action.data : '',
    q: params.get('q')?.trim() ?? '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
  };
}

// Admins only: requireRole sends everybody else to the "forbidden" page, and the API checks
// the role again.
export async function auditLogLoader({ request }: LoaderFunctionArgs): Promise<AuditLogData> {
  const user = await requireUser(request);
  requireRole(user, ['ADMIN']);

  const params = new URL(request.url).searchParams;
  const filters = readFilters(params);
  // The same check the API makes, so the message appears without a request. An empty field
  // (`|| undefined`) means "no filter".
  const checked = auditLogQuerySchema.safeParse({
    action: filters.action || undefined,
    q: filters.q || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
    ...sortForApi(readSort(params, AUDIT_SORT), AUDIT_SORT),
  });
  if (!checked.success) {
    return {
      filters,
      problem: checked.error.issues[0]?.message ?? 'Check the filters.',
      entries: null,
    };
  }

  // As many pages as the address asks for, as one list that grows while scrolling.
  const entries = await loadPages(readPageCount(params), DEFAULT_PAGE_SIZE, (page, pageSize) =>
    listAuditLog(checked.data, page, pageSize),
  );
  return { filters, problem: null, entries };
}

/**
 * The audit log (F-28): who changed what in the system, and when, the newest first. The page
 * only shows it; entries can't be changed or deleted.
 */
export function AuditLogPage() {
  const { filters, problem, entries } = useLoaderData<typeof auditLogLoader>();
  const { sort, onSort } = useUrlSort(AUDIT_SORT);
  // The sort is not a filter: applying or clearing the filters keeps it.
  const sortParams = new URLSearchParams();
  writeSort(sortParams, sort, AUDIT_SORT);
  const hasFilters = Object.values(filters).some((value) => value !== '');

  return (
    <div className={styles.page}>
      <h1>Audit log</h1>
      <p className={styles.intro}>
        Changes to accounts, logins, groups, categories and SLA times, and deleted tickets and
        articles. Entries can&apos;t be changed or deleted here.
      </p>

      {/* A GET form puts its fields into the address, which loads the list for them. The key
          builds fresh fields when the filters change, so they always show the ones in use. */}
      <Form
        method="get"
        className={styles.filters}
        aria-label="Filter the audit log"
        key={Object.values(filters).join('|')}
      >
        <Select id="audit-action" name="action" label="Action" defaultValue={filters.action}>
          <option value="">All actions</option>
          {AUDIT_ACTIONS.map((action) => (
            <option key={action} value={action}>
              {AUDIT_ACTION_LABELS[action]}
            </option>
          ))}
        </Select>
        <TextField
          id="audit-q"
          name="q"
          type="search"
          label="Done by"
          placeholder="Name or email"
          maxLength={AUDIT_SEARCH_MAX_LENGTH}
          defaultValue={filters.q}
        />
        <TextField
          id="audit-from"
          name="from"
          type="date"
          label="From (UTC)"
          defaultValue={filters.from}
        />
        <TextField id="audit-to" name="to" type="date" label="To (UTC)" defaultValue={filters.to} />
        {[...sortParams].map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <div className={styles.filterButtons}>
          <Button type="submit">Apply filters</Button>
          {hasFilters && (
            <Link to={`?${sortParams.toString()}`} className={styles.clear}>
              Clear
            </Link>
          )}
        </div>
      </Form>

      {problem && <FormError>{problem}</FormError>}

      {entries && (
        <>
          <Table
            caption="Audit log"
            columns={COLUMNS}
            sort={sort}
            onSort={onSort}
            isEmpty={entries.items.length === 0}
            emptyMessage={
              hasFilters ? 'No entries match these filters.' : 'Nothing has been recorded yet.'
            }
          >
            {entries.items.map((entry) => (
              <tr key={entry.id}>
                <td className={styles.when}>
                  <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
                </td>
                <td className={styles.who}>
                  {entry.actor ? (
                    <UserName user={entry.actor} />
                  ) : (
                    <span className={styles.muted}>Deleted account</span>
                  )}
                </td>
                <td className={styles.action}>{AUDIT_ACTION_LABELS[entry.action]}</td>
                <td>
                  <Subject subject={entry.subject} />
                </td>
                <td className={styles.note}>{entry.note}</td>
              </tr>
            ))}
          </Table>
          <LoadMore shown={entries.items.length} total={entries.total} noun="entries" />
        </>
      )}
    </div>
  );
}

/** What an entry is about: a person (a link to their profile), "Category Hardware", ... */
function Subject({ subject }: { subject: AuditLogEntry['subject'] }) {
  const { type, id, name } = subject;
  switch (type) {
    case 'User':
      if (name === null) return <span className={styles.muted}>Deleted account {id}</span>;
      return <UserName user={{ id, fullName: name }} />;
    case 'SlaTarget':
      return <>Default SLA times</>;
    // A deleted ticket is still known by its number.
    case 'Ticket':
      return <>{name === null ? `Ticket #${id}` : `Ticket #${id}: ${name}`}</>;
    default:
      return <>{`${type} ${name ?? id}`}</>;
  }
}
