import { Link, useLoaderData } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { ACTIVE_STATUSES, TICKET_PRIORITIES } from '@stubbi/shared';
import type {
  HealthResponse,
  Page,
  PublicUser,
  ReportOverview,
  TicketListItem,
} from '@stubbi/shared';
import { getHealth } from '../../api/health.ts';
import { getReportOverview } from '../../api/reports.ts';
import { listTickets } from '../../api/tickets.ts';
import { requireUser } from '../../auth/guards.ts';
import { Badge } from '../../components/Badge/Badge.tsx';
import { BarList } from '../../components/BarList/BarList.tsx';
import { StatTile } from '../../components/StatTile/StatTile.tsx';
import { UserName } from '../../components/UserName/UserName.tsx';
import { PRIORITY_LABELS, STATUS_LABELS } from '../../tickets/labels.ts';
import { TicketShortList } from './TicketShortList.tsx';
import styles from './HomePage.module.scss';

// The dashboard: the page everyone lands on after logging in (F-16). What it shows
// depends on the role:
//   - a requester sees their own tickets: what waits for them, and what changed lately;
//   - Support sees their work: assigned to them, not assigned to anyone, and the oldest;
//   - an admin sees the same, plus an overview of all tickets (from /api/reports/overview).
// The short lists are ordinary ticket lists (GET /api/tickets with a filter), so the API
// decides here as everywhere which tickets a person may see.

/** How many tickets a short list shows before "Show all". */
const LIST_SIZE = 5;

type TicketPage = Page<TicketListItem>;

type RequesterDashboard = {
  kind: 'requester';
  /** Only its `total` is used: how many tickets of theirs are not closed. */
  open: TicketPage;
  waiting: TicketPage;
  recent: TicketPage;
};

type StaffDashboard = {
  kind: 'staff';
  /**
   * Only its `total` is used: how many active tickets are past an SLA deadline. Null when
   * it could not be loaded; the tile is then left out.
   */
  overdue: TicketPage | null;
  assigned: TicketPage;
  /** My teams' queue (F-24): active tickets of my groups that nobody has taken. */
  queue: TicketPage;
  unassigned: TicketPage;
  /** The active tickets, oldest first; its `total` is how many are active in all. */
  oldest: TicketPage;
  /** Admins only; null for everyone else, and for an admin when it could not be loaded. */
  overview: ReportOverview | null;
};

type HomeData = {
  user: PublicUser;
  health: HealthResponse | null;
  dashboard: RequesterDashboard | StaffDashboard;
};

// A route loader: React Router calls this before rendering the page, and hands the result
// to the component through useLoaderData below. That way the page never renders in a
// "still loading" state for its own data. Promise.all sends the requests at the same
// time and waits for all of them.
export async function homeLoader({ request }: LoaderFunctionArgs): Promise<HomeData> {
  const user = await requireUser(request);

  if (user.role === 'REQUESTER') {
    const [health, open, waiting, recent] = await Promise.all([
      getHealth(),
      listTickets({ status: [...ACTIVE_STATUSES, 'RESOLVED'], pageSize: 1 }),
      listTickets({
        status: 'WAITING_ON_REQUESTER',
        sort: 'updatedAt',
        order: 'desc',
        pageSize: LIST_SIZE,
      }),
      listTickets({ sort: 'updatedAt', order: 'desc', pageSize: LIST_SIZE }),
    ]);
    return { user, health, dashboard: { kind: 'requester', open, waiting, recent } };
  }

  const active = { status: ACTIVE_STATUSES, pageSize: LIST_SIZE };
  const [health, overdue, assigned, queue, unassigned, oldest, overview] = await Promise.all([
    getHealth(),
    listTickets({ overdue: true, pageSize: 1 }).catch(() => null),
    // The most urgent first.
    listTickets({ ...active, assignee: 'me', sort: 'priority', order: 'desc' }),
    listTickets({ ...active, assignee: 'queue', sort: 'priority', order: 'desc' }),
    listTickets({ ...active, assignee: 'none', sort: 'createdAt', order: 'asc' }),
    listTickets({ ...active, sort: 'createdAt', order: 'asc' }),
    // If the overview can't be loaded, the admin still gets their dashboard: that part is
    // left out with a short note instead.
    user.role === 'ADMIN' ? getReportOverview().catch(() => null) : null,
  ]);
  return {
    user,
    health,
    dashboard: { kind: 'staff', overdue, assigned, queue, unassigned, oldest, overview },
  };
}

export function HomePage() {
  const { user, health, dashboard } = useLoaderData<typeof homeLoader>();

  return (
    <div className={styles.page}>
      <h1>Dashboard</h1>

      {dashboard.kind === 'requester' ? (
        <RequesterView dashboard={dashboard} />
      ) : (
        <StaffView dashboard={dashboard} isAdmin={user.role === 'ADMIN'} />
      )}

      <ApiStatus health={health} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Requester
// ---------------------------------------------------------------------------

function RequesterView({ dashboard }: { dashboard: RequesterDashboard }) {
  const { open, waiting, recent } = dashboard;

  return (
    <>
      <div className={styles.tiles}>
        <StatTile
          icon="tickets"
          label="Open tickets"
          value={open.total}
          hint="everything not closed yet"
        />
        {/* The one number that asks something of the requester: marked when not 0. */}
        <StatTile
          icon="sla"
          label="Waiting on you"
          value={waiting.total}
          hint={waiting.total > 0 ? 'Support asked you something' : 'nothing to answer'}
          attention={waiting.total > 0 ? { label: 'Your turn', tone: 'warning' } : undefined}
        />
      </div>

      <p className={styles.links}>
        <Link to="/tickets/new">Create a ticket</Link>
        <Link to="/tickets">All my tickets</Link>
      </p>

      <div className={styles.lists}>
        <TicketShortList
          title="Waiting on you"
          tickets={waiting}
          allHref="/tickets?status=WAITING_ON_REQUESTER"
          emptyText="Nothing is waiting for your answer."
          time="updated"
        />
        <TicketShortList
          title="Recently updated"
          tickets={recent}
          allHref="/tickets?sort=updatedAt&order=desc"
          emptyText="You have no tickets yet."
          time="updated"
        />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Support and Admin
// ---------------------------------------------------------------------------

function StaffView({ dashboard, isAdmin }: { dashboard: StaffDashboard; isAdmin: boolean }) {
  const { overdue, assigned, queue, unassigned, oldest, overview } = dashboard;

  return (
    <>
      <div className={styles.tiles}>
        <StatTile
          icon="users"
          label="Assigned to me"
          value={assigned.total}
          hint="active, by name or through a group"
        />
        {/* Tickets nobody looks after: marked when there are any. */}
        <StatTile
          icon="tickets"
          label="Unassigned"
          value={unassigned.total}
          hint={unassigned.total > 0 ? 'active tickets without anyone' : 'every ticket has someone'}
          attention={unassigned.total > 0 ? { label: 'Needs someone', tone: 'warning' } : undefined}
        />
        {/* Waiting in my teams' queue (F-24): marked when there are any. */}
        <StatTile
          icon="groups"
          label="My teams' queue"
          value={queue.total}
          hint={queue.total > 0 ? 'waiting for someone to take them' : 'nothing waiting'}
          attention={queue.total > 0 ? { label: 'Waiting', tone: 'warning' } : undefined}
        />
        <StatTile
          icon="dashboard"
          label="Active tickets"
          value={oldest.total}
          hint="new, in progress or waiting"
        />
        {/* Past an SLA deadline (F-18): marked in red when there are any. */}
        {overdue && (
          <StatTile
            icon="alert"
            label="Overdue"
            value={overdue.total}
            hint={
              overdue.total > 0 ? (
                <Link to="/tickets?overdue=true">{overdueHint(overview)}</Link>
              ) : (
                'every deadline is being kept'
              )
            }
            attention={overdue.total > 0 ? { label: 'Act now', tone: 'danger' } : undefined}
          />
        )}
      </div>

      <div className={styles.lists}>
        <TicketShortList
          title="Assigned to me"
          tickets={assigned}
          allHref="/tickets?assignee=me&status=ACTIVE"
          emptyText="No active ticket is assigned to you."
          time="updated"
        />
        <TicketShortList
          title="My teams' queue"
          tickets={queue}
          allHref="/tickets?assignee=queue&sort=priority&order=desc"
          emptyText="Nothing is waiting in your teams' queue."
          time="created"
        />
        <TicketShortList
          title="Unassigned"
          tickets={unassigned}
          allHref="/tickets?assignee=none&status=ACTIVE"
          emptyText="Every active ticket is assigned."
          time="created"
        />
        <TicketShortList
          title="Oldest active tickets"
          tickets={oldest}
          allHref="/tickets?status=ACTIVE&sort=createdAt&order=asc"
          emptyText="There are no active tickets."
          time="created"
        />
      </div>

      {isAdmin &&
        (overview ? (
          <Overview overview={overview} />
        ) : (
          <p role="status">
            The overview of all tickets could not be loaded. Reload the page to try again.
          </p>
        ))}
    </>
  );
}

/**
 * What the Overdue tile's link says. An admin's overview splits it by deadline (a ticket
 * can be past both); Support gets the short form.
 */
function overdueHint(overview: ReportOverview | null): string {
  if (!overview) return 'past a response or resolution deadline';
  const { response, resolution } = overview.overdue;
  return `${response} past the response deadline, ${resolution} past the resolution deadline`;
}

// Every status but Closed, in the order of the lifecycle.
const OPEN_STATUSES = [...ACTIVE_STATUSES, 'RESOLVED'] as const;

/** The admin's overview of all tickets, as they stand now. */
function Overview({ overview }: { overview: ReportOverview }) {
  return (
    <section aria-labelledby="overview-heading" className={styles.overview}>
      <div className={styles.overviewHeading}>
        <h2 id="overview-heading">All tickets now</h2>
        <Link to="/admin/reports">Reports over time and export</Link>
      </div>

      <div className={styles.charts}>
        <div className={styles.withNote}>
          <BarList
            title="Open tickets by status"
            items={OPEN_STATUSES.map((status) => ({
              key: status,
              label: STATUS_LABELS[status],
              value: overview.byStatus[status],
            }))}
          />
          {/* The closed tickets are a total that only ever grows. As a bar next to the
              others it would soon dwarf them, so it is a line of text instead. */}
          <p className={styles.note}>{`Closed so far: ${overview.byStatus.CLOSED}`}</p>
        </div>
        <BarList
          title="Active tickets by priority"
          // The most urgent on top.
          items={[...TICKET_PRIORITIES].reverse().map((priority) => ({
            key: priority,
            label: PRIORITY_LABELS[priority],
            value: overview.activeByPriority[priority],
          }))}
        />
        <BarList
          title="Active tickets by category"
          items={overview.activeByCategory.map(({ category, count }) => ({
            key: String(category.id),
            label: category.name,
            value: count,
          }))}
          emptyText="There are no active tickets."
        />
        <BarList
          title="Active tickets per person"
          items={[
            ...overview.workload.map(({ user, active }) => ({
              key: String(user.id),
              label: <UserName user={user} />,
              value: active,
            })),
            { key: 'unassigned', label: 'Not assigned to anyone', value: overview.unassigned },
            // Only shown when it happens: tickets that look assigned, but whose people have
            // all been deactivated (or whose group is empty).
            ...(overview.withoutActivePerson > 0
              ? [
                  {
                    key: 'nobody-active',
                    label: 'Assigned, but to nobody active',
                    value: overview.withoutActivePerson,
                  },
                ]
              : []),
          ]}
        />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// API status
// ---------------------------------------------------------------------------

type Status = { label: string; tone: 'success' | 'warning' | 'danger' };

function describeStatus(health: HealthResponse | null): Status {
  if (health === null) {
    return { label: 'API unreachable', tone: 'danger' };
  }
  if (health.status === 'ok' && health.database === 'ok') {
    return { label: 'API healthy', tone: 'success' };
  }
  return { label: 'Database unreachable', tone: 'warning' };
}

/** A small line at the bottom: whether the backend and its database answer. */
function ApiStatus({ health }: { health: HealthResponse | null }) {
  const status = describeStatus(health);
  return (
    <p className={styles.status}>
      System status: <Badge tone={status.tone}>{status.label}</Badge>
    </p>
  );
}
