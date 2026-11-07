import { useId } from 'react';
import type { CSSProperties } from 'react';
import styles from './ColumnChart.module.scss';

export type ChartColumn = {
  /** Under the column, short: "2 Nov". */
  label: string;
  /** In the tooltip and the table: "Week of 2 Nov 2026". */
  fullLabel: string;
  value: number;
};

type ColumnChartProps = {
  /** Names the one series, so no legend is needed: "Tickets closed per week". */
  title: string;
  columns: ChartColumn[];
  /** The table view's heading for the numbers: "Tickets closed". */
  valueHeading: string;
  /** The table view's heading for the labels: "Week". */
  labelHeading: string;
};

/**
 * A small column chart for one series of whole numbers (first used for the profile
 * statistics, F-22). Plain HTML and CSS, no chart library:
 *   - one colour (the primary token), columns at most 24px wide with rounded tops on a
 *     common baseline, and one recessive gridline at a round top value;
 *   - hovering or focusing (Tab) a column shows its value and full label; the whole
 *     column slot reacts, not only the painted bar, so even a week with 0 can be read;
 *   - every number is also in a table below ("Show as a table"), so nothing depends on
 *     hovering or on seeing the chart.
 */
export function ColumnChart({ title, columns, valueHeading, labelHeading }: ColumnChartProps) {
  const top = roundUp(Math.max(0, ...columns.map((column) => column.value)));
  // A unique id (React's useId), so the caption names the figure for screen readers.
  const titleId = useId();

  return (
    <figure className={styles.chart} aria-labelledby={titleId}>
      <figcaption id={titleId} className={styles.title}>
        {title}
      </figcaption>

      <div className={styles.plot}>
        {/* The scale, for sighted readers; the table below has every number. */}
        <span className={styles.topTick} aria-hidden="true">
          {top}
        </span>
        <span className={styles.zeroTick} aria-hidden="true">
          0
        </span>

        <ol className={styles.columns}>
          {columns.map((column) => (
            <li
              key={column.fullLabel}
              className={styles.slot}
              // tabIndex 0 lets keyboard users reach each column and see its tooltip.
              tabIndex={0}
              // The column's height as a share of the top value, worked out at runtime:
              // the one kind of inline style the styling rules allow.
              style={{ '--share': `${(column.value / top) * 100}%` } as CSSProperties}
            >
              <span className={styles.srOnly}>{`${column.fullLabel}: ${column.value}`}</span>
              <span className={styles.bar} aria-hidden="true" />
              <span className={styles.tooltip} aria-hidden="true">
                <strong>{column.value}</strong> {column.fullLabel}
              </span>
              <span className={styles.axisLabel} aria-hidden="true">
                {column.label}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <details className={styles.tableView}>
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{labelHeading}</th>
              <th scope="col">{valueHeading}</th>
            </tr>
          </thead>
          <tbody>
            {columns.map((column) => (
              <tr key={column.fullLabel}>
                <td>{column.fullLabel}</td>
                <td>{column.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/**
 * A round top for the scale, at or above the largest value: 1–5 stay as they are (small
 * counts read best exactly), larger ones go up to 10, 20, 50, 100, 200 and so on.
 * Never 0, so an empty chart still has a scale and no division by zero.
 */
export function roundUp(max: number): number {
  if (max <= 5) return Math.max(1, Math.ceil(max));
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 5, 10].find((factor) => factor * power >= max)!;
  return step * power;
}
