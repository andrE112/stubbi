import { Link } from 'react-router';
import type { CloseBreakdown, RequesterStats, StaffStats, UserStats } from '@stubbi/shared';
import { ColumnChart } from '../../components/ColumnChart/ColumnChart.tsx';
import { StatTile } from '../../components/StatTile/StatTile.tsx';
import { Stars } from '../../components/Stars/Stars.tsx';
import { joinNodes } from '../../components/UserName/joinNodes.tsx';
import { formatAge, formatHours } from '../../tickets/format.ts';
import styles from './UserStats.module.scss';

// The statistics part of a profile (F-22): on "Your profile" for everyone, and on another
// person's profile for an admin (/users/:id). The API decides which kind comes back from
// the person's role: Support and Admin get the "staff" numbers, requesters their own.

type UserStatsViewProps = {
  stats: UserStats;
  /** True on one's own profile: then the numbers link to the matching ticket list. */
  own: boolean;
};

export function UserStatsView({ stats, own }: UserStatsViewProps) {
  return (
    <section aria-labelledby="stats-heading" className={styles.stats}>
      <h2 id="stats-heading">Statistics</h2>
      {stats.kind === 'staff' ? (
        <StaffStatsView stats={stats} own={own} />
      ) : (
        <RequesterStatsView stats={stats} own={own} />
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Support and Admin
// ---------------------------------------------------------------------------

// The statuses of an active ticket, as the "Active tickets" tile names them.
const ACTIVE_STATUSES = [
  ['NEW', 'new'],
  ['IN_PROGRESS', 'in progress'],
  ['WAITING_ON_REQUESTER', 'waiting on requester'],
] as const;

function StaffStatsView({ stats, own }: { stats: StaffStats; own: boolean }) {
  const { active, resolved, closed, speed, satisfaction, activity } = stats;

  return (
    <>
      <h3>Now</h3>
      <div className={styles.tiles}>
        <StatTile
          label="Active tickets"
          value={active.total}
          hint={joinNodes(
            ACTIVE_STATUSES.map(([status, text]) => {
              const label = `${active[status]} ${text}`;
              // On one's own profile each part opens exactly those tickets in the list.
              return own && active[status] > 0 ? (
                <Link key={status} to={`/tickets?assignee=me&status=${status}`}>
                  {label}
                </Link>
              ) : (
                label
              );
            }),
            ' · ',
          )}
        />
        <StatTile
          label="Oldest active ticket"
          value={active.oldestCreatedAt ? formatAge(active.oldestCreatedAt) : '–'}
          hint={active.oldestCreatedAt ? 'since it was created' : 'no active tickets'}
        />
      </div>

      <h3>Results</h3>
      <p className={styles.note}>
        Counted for everyone who was on the ticket when it was resolved or closed (assigned
        personally or through a group), whoever pressed the button.
      </p>
      <div className={styles.tiles}>
        <StatTile
          label="Resolved"
          value={resolved.total}
          hint={`${resolved.reopened} reopened by the requester afterwards`}
        />
        <StatTile label="Closed" value={closed.total} hint="how they ended: see below" />
      </div>
      <CloseBreakdownList closed={closed} />

      <h3>Speed</h3>
      <div className={styles.tiles}>
        <StatTile
          label="Average time to the first reply"
          value={speed.firstReplyHours === null ? '–' : formatHours(speed.firstReplyHours)}
          hint="from creation to the first public reply by Support or Admin"
        />
        <StatTile
          label="Average time to resolve"
          value={speed.resolutionHours === null ? '–' : formatHours(speed.resolutionHours)}
          hint="from creation to being resolved"
        />
      </div>

      <h3>Satisfaction</h3>
      <div className={styles.tiles}>
        <StatTile
          label="Average rating"
          value={
            satisfaction.average === null ? (
              '–'
            ) : (
              <>
                <Stars value={satisfaction.average} /> {`${satisfaction.average} of 5`}
              </>
            )
          }
          hint={
            satisfaction.count === 0
              ? 'no ratings yet for the tickets resolved while on them'
              : `from ${satisfaction.count} ${satisfaction.count === 1 ? 'rating' : 'ratings'} of the tickets resolved while on them`
          }
        />
      </div>

      <h3>Activity</h3>
      <div className={styles.tiles}>
        <StatTile label="Public replies written" value={activity.publicReplies} />
        <StatTile label="Internal notes written" value={activity.internalNotes} />
      </div>
      <ColumnChart
        title="Tickets closed per week, last 12 weeks"
        labelHeading="Week"
        valueHeading="Tickets closed"
        columns={activity.closedPerWeek.map((week) => ({
          label: formatWeek(week.weekStart, false),
          fullLabel: `Week of ${formatWeek(week.weekStart, true)}`,
          value: week.count,
        }))}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Requester
// ---------------------------------------------------------------------------

function RequesterStatsView({ stats, own }: { stats: RequesterStats; own: boolean }) {
  const { open, outcomes } = stats;
  const waiting = open.WAITING_ON_REQUESTER;

  return (
    <>
      <h3>{own ? 'Your tickets now' : 'Their tickets now'}</h3>
      <div className={styles.tiles}>
        <StatTile
          label="Open tickets"
          value={open.total}
          hint={`${open.NEW} new · ${open.IN_PROGRESS} in progress · ${open.RESOLVED} resolved, waiting for confirmation`}
        />
        {/* The one number that asks something of the requester: highlighted when not 0. */}
        <div className={waiting > 0 ? styles.attention : undefined}>
          <StatTile
            label={own ? 'Waiting on you' : 'Waiting on them'}
            value={waiting}
            hint={
              waiting > 0 ? (
                own ? (
                  <Link to="/tickets?status=WAITING_ON_REQUESTER">Answer Support's questions</Link>
                ) : (
                  'Support asked them something'
                )
              ) : (
                'nothing to answer'
              )
            }
          />
        </div>
      </div>

      <h3>Outcomes</h3>
      <div className={styles.tiles}>
        <StatTile label="Tickets raised" value={outcomes.raised} hint="open and closed" />
        <StatTile label="Closed" value={outcomes.closed.total} hint="how they ended: see below" />
        <StatTile
          label="Reopened"
          value={outcomes.reopened}
          hint="times a resolved ticket was sent back"
        />
      </div>
      <CloseBreakdownList closed={outcomes.closed} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

/** How the closed tickets ended, one line each. */
function CloseBreakdownList({ closed }: { closed: CloseBreakdown }) {
  const rows: [label: string, value: number][] = [
    ['Solved, confirmed by the requester', closed.solvedConfirmed],
    ['Solved, closed automatically after 7 days', closed.solvedAutomatically],
    ['Duplicate', closed.duplicate],
    ['Invalid', closed.invalid],
    ['Cancelled', closed.cancelled],
  ];
  return (
    <dl className={styles.breakdown} aria-label="Closed tickets by how they ended">
      {rows.map(([label, value]) => (
        <div key={label} className={styles.row}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A week's Monday ("2026-11-02") for the chart: "2 Nov", or "2 Nov 2026" in full. The
 * date is read as UTC, as the API counts weeks in UTC, so it never shifts by a day.
 */
function formatWeek(weekStart: string, withYear: boolean): string {
  return new Date(`${weekStart}T00:00:00Z`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: withYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  });
}
