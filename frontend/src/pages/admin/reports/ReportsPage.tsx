import { useState } from 'react';
import { Form, Link, useLoaderData, useNavigation } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { TICKET_PRIORITIES, daysInRange } from '@stubbi/shared';
import type { ReportSummary } from '@stubbi/shared';
import { downloadTicketsCsv, getReportSummary } from '../../../api/reports.ts';
import { requireRole, requireUser } from '../../../auth/guards.ts';
import { BarList } from '../../../components/BarList/BarList.tsx';
import { Button } from '../../../components/Button/Button.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { LineChart } from '../../../components/LineChart/LineChart.tsx';
import { StatTile } from '../../../components/StatTile/StatTile.tsx';
import { Stars } from '../../../components/Stars/Stars.tsx';
import { TextField } from '../../../components/TextField/TextField.tsx';
import { formatHours } from '../../../tickets/format.ts';
import { PRIORITY_LABELS } from '../../../tickets/labels.ts';
import { PRESETS, STEP_HEADINGS, formatDay, formatStep, readSelection } from './reportRange.ts';
import type { RangeSelection } from './reportRange.ts';
import styles from './ReportsPage.module.scss';

type ReportsData = {
  selection: RangeSelection;
  /** Null when the typed range can't be used; the page then shows why. */
  report: ReportSummary | null;
};

// Admins only: requireRole sends everybody else to the "forbidden" page, and the API
// checks the role again. The range of days lives in the address (see reportRange.ts), so
// a reload, the back button and a shared link all show the same report.
export async function reportsLoader({ request }: LoaderFunctionArgs): Promise<ReportsData> {
  const user = await requireUser(request);
  requireRole(user, ['ADMIN']);

  const selection = readSelection(new URL(request.url).searchParams);
  if (selection.problem) return { selection, report: null };
  return { selection, report: await getReportSummary(selection.range) };
}

/**
 * The Reports page (F-17): what happened with the tickets in a range of days. One row of
 * filters at the top decides the range for everything below it, so all numbers on the
 * page always belong together.
 */
export function ReportsPage() {
  const { selection, report } = useLoaderData<typeof reportsLoader>();
  // While another range is loading, the old report stays on screen, dimmed.
  const loading = useNavigation().state === 'loading';

  return (
    <div className={styles.page}>
      <h1>Reports</h1>

      <div className={styles.filters}>
        <nav aria-label="Range" className={styles.presets}>
          {PRESETS.map((preset) => (
            <Link
              key={preset.key}
              to={`?range=${preset.key}`}
              className={
                preset.key === selection.preset
                  ? `${styles.preset} ${styles.presetActive}`
                  : styles.preset
              }
              // Marks the chosen range for screen readers, as the colour does for the eye.
              aria-current={preset.key === selection.preset ? 'true' : undefined}
            >
              {preset.label}
            </Link>
          ))}
        </nav>

        {/* A GET form puts its fields into the address (?from=…&to=…) and loads the page
            for them. The key builds fresh fields whenever the range changes, so they
            always show the range in use. */}
        <Form
          method="get"
          className={styles.custom}
          key={`${selection.range.from}|${selection.range.to}`}
        >
          <TextField
            id="report-from"
            name="from"
            type="date"
            label="From"
            defaultValue={selection.range.from}
            required
          />
          <TextField
            id="report-to"
            name="to"
            type="date"
            label="To"
            defaultValue={selection.range.to}
            required
          />
          <Button type="submit" variant="secondary">
            Show
          </Button>
        </Form>
      </div>

      {selection.problem && <FormError>{selection.problem}</FormError>}

      {report && (
        <div
          className={loading ? `${styles.report} ${styles.loading}` : styles.report}
          aria-busy={loading}
        >
          <Report report={report} />
        </div>
      )}
    </div>
  );
}

function Report({ report }: { report: ReportSummary }) {
  const { totals, averages, step } = report;
  const days = daysInRange(report.from, report.to);

  return (
    <>
      <p className={styles.range}>
        {`${formatDay(report.from)} to ${formatDay(report.to)} (${days} ${days === 1 ? 'day' : 'days'}). `}
        Days are counted in UTC.
      </p>

      <div className={styles.tiles}>
        <StatTile label="Created" value={totals.created} hint="tickets created in this range" />
        <StatTile
          label="Resolved"
          value={totals.resolved}
          hint="resolved in this range and not reopened"
        />
        <StatTile
          label="Closed without a solution"
          value={totals.closedWithoutSolution}
          hint="duplicate, invalid or cancelled"
        />
        <StatTile
          label="Average time to the first reply"
          value={averages.firstReplyHours === null ? '–' : formatHours(averages.firstReplyHours)}
          hint="for the tickets created in this range"
        />
        <StatTile
          label="Average time to resolve"
          value={averages.resolutionHours === null ? '–' : formatHours(averages.resolutionHours)}
          hint="for the tickets resolved in this range"
        />
      </div>

      <SlaCompliance sla={report.sla} />
      <Satisfaction satisfaction={report.satisfaction} />

      <LineChart
        title={`Tickets created and resolved per ${STEP_HEADINGS[step].toLowerCase()}`}
        series={['Created', 'Resolved']}
        labelHeading={STEP_HEADINGS[step]}
        points={report.series.map((entry) => ({
          ...formatStep(entry.start, step),
          values: [entry.created, entry.resolved],
        }))}
      />

      {step !== 'day' && (
        <p className={styles.hint}>
          {`The first and the last ${step} can cover fewer days than the others: the range may start or end in the middle of one.`}
        </p>
      )}

      <div className={styles.charts}>
        <BarList
          title="Created tickets by priority"
          // The most urgent on top.
          items={[...TICKET_PRIORITIES].reverse().map((priority) => ({
            key: priority,
            label: PRIORITY_LABELS[priority],
            value: report.createdByPriority[priority],
          }))}
        />
        <BarList
          title="Created tickets by category"
          items={report.createdByCategory.map(({ category, count }) => ({
            key: String(category.id),
            label: category.name,
            value: count,
          }))}
          emptyText="No tickets were created in this range."
        />
      </div>

      <ExportButton report={report} />
    </>
  );
}

/** "85% (17 of 20)", or a dash when there is nothing to count. */
export function formatShare(part: number, total: number): string {
  return total === 0 ? '–' : `${Math.round((part / total) * 100)}% (${part} of ${total})`;
}

/** How many tickets kept their SLA deadlines (F-18), for the range. */
function SlaCompliance({ sla }: { sla: ReportSummary['sla'] }) {
  const responded = sla.response.onTime + sla.response.late;
  const resolved = sla.resolution.onTime + sla.resolution.late;
  return (
    <section aria-labelledby="sla-heading" className={styles.section}>
      <h2 id="sla-heading" className={styles.sectionHeading}>
        SLA
      </h2>
      <div className={styles.tiles}>
        <StatTile
          label="First response on time"
          value={formatShare(sla.response.onTime, responded)}
          hint={`of the tickets created in this range; ${sla.response.late} late`}
        />
        <StatTile
          label="Resolved on time"
          value={formatShare(sla.resolution.onTime, resolved)}
          hint={`of the tickets resolved in this range; ${sla.resolution.late} late`}
        />
      </div>
    </section>
  );
}

/** The requesters' ratings given in the range (F-23): the average and how many per star. */
function Satisfaction({ satisfaction }: { satisfaction: ReportSummary['satisfaction'] }) {
  const { count, average, byStars } = satisfaction;
  return (
    <section aria-labelledby="satisfaction-heading" className={styles.section}>
      <h2 id="satisfaction-heading" className={styles.sectionHeading}>
        Satisfaction
      </h2>
      <div className={styles.charts}>
        <StatTile
          label="Average rating"
          value={
            average === null ? (
              '–'
            ) : (
              <>
                <Stars value={average} /> {`${average} of 5`}
              </>
            )
          }
          hint={`from ${count} ${count === 1 ? 'rating' : 'ratings'} given in this range`}
        />
        <BarList
          title="Ratings by stars"
          // Five stars on top, like the priorities above.
          items={[5, 4, 3, 2, 1].map((stars) => ({
            key: String(stars),
            label: stars === 1 ? '1 star' : `${stars} stars`,
            value: byStars[stars - 1]!,
          }))}
        />
      </div>
    </section>
  );
}

/** Saves the range's tickets as a CSV file, which Excel and other spreadsheets open. */
function ExportButton({ report }: { report: ReportSummary }) {
  const [state, setState] = useState<'idle' | 'working' | 'failed'>('idle');

  async function handleExport() {
    setState('working');
    try {
      await downloadTicketsCsv({ from: report.from, to: report.to });
      setState('idle');
    } catch {
      setState('failed');
    }
  }

  return (
    <div className={styles.export}>
      <Button variant="secondary" onClick={handleExport} disabled={state === 'working'}>
        {state === 'working' ? 'Preparing the file…' : 'Export these tickets (CSV)'}
      </Button>
      <p className={styles.hint}>
        One row per ticket created in this range, with its status, people and dates.
      </p>
      {state === 'failed' && <FormError>The file could not be created. Try again.</FormError>}
    </div>
  );
}
