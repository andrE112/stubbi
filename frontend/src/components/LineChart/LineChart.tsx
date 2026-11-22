import { useId, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import { roundUp } from '../ColumnChart/ColumnChart.tsx';
import styles from './LineChart.module.scss';

export type LinePoint = {
  /** Under the chart, short: "2 Nov". */
  label: string;
  /** In the tooltip and the table: "Week of 2 Nov 2026". */
  fullLabel: string;
  /** One number per series, in the order of `series`. */
  values: number[];
};

type LineChartProps = {
  title: string;
  /** The names of the lines, e.g. ["Created", "Resolved"]. One or two (see the colours). */
  series: [string] | [string, string];
  /** The steps along the time line, oldest first. */
  points: LinePoint[];
  /** The table view's heading for the steps: "Day", "Week" or "Month". */
  labelHeading: string;
};

// The class that gives each series its colour (--chart-series-1 and -2 in _tokens.scss).
const SERIES_CLASSES = [styles.series1, styles.series2];

/**
 * A line chart for one or two series of whole numbers over time (reports, F-17). No chart
 * library: the lines are an SVG drawing, everything with text in it is plain HTML laid
 * over it, so the text stays sharp and readable at every width.
 *   - Both lines share one axis that starts at 0 and ends at a round number.
 *   - A legend names the lines, so nobody has to tell them apart by colour alone; the
 *     two colours were also checked to stay apart for colour-blind readers.
 *   - Moving the pointer over the chart (or the arrow keys, once it has the focus) picks
 *     the nearest step: a thin line marks it, and a small box shows every line's number.
 *     Nobody has to hit a 2px line.
 *   - Every number is also in a table below ("Show as a table").
 */
export function LineChart({ title, series, points, labelHeading }: LineChartProps) {
  const titleId = useId();
  // The step the pointer or the keyboard is at; null when the chart is left alone.
  const [active, setActive] = useState<number | null>(null);

  const top = roundUp(Math.max(0, ...points.flatMap((point) => point.values)));
  const lastIndex = points.length - 1;
  // Where a step sits from left (0) to right (100). A single step sits in the middle.
  const xOf = (index: number) => (lastIndex === 0 ? 50 : (index / lastIndex) * 100);
  // Where a value sits from top (0) to bottom (100).
  const yOf = (value: number) => 100 - (value / top) * 100;

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    // The nearest step, never outside the chart.
    setActive(Math.min(lastIndex, Math.max(0, Math.round(share * lastIndex))));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = active ?? lastIndex;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
        next = Math.max(0, current - 1);
        break;
      case 'ArrowRight':
        next = Math.min(lastIndex, current + 1);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = lastIndex;
        break;
      default:
        // Any other key (Tab, for one) keeps doing what it always does.
        return;
    }
    event.preventDefault();
    setActive(next);
  }

  if (points.length === 0) return null;
  const activePoint = active === null ? null : points[active]!;

  return (
    <figure className={styles.chart} aria-labelledby={titleId}>
      <figcaption id={titleId} className={styles.title}>
        {title}
      </figcaption>

      <ul className={styles.legend}>
        {series.map((name, index) => (
          <li key={name}>
            <span className={`${styles.key} ${SERIES_CLASSES[index]}`} aria-hidden="true" />
            {name}
          </li>
        ))}
      </ul>

      <div className={styles.frame}>
        {/* The scale, for sighted readers; the table below has every number. */}
        <span className={styles.topTick} aria-hidden="true">
          {top}
        </span>
        <span className={styles.zeroTick} aria-hidden="true">
          0
        </span>

        <div
          className={styles.plot}
          // tabIndex 0 lets keyboard users reach the chart; the arrow keys then walk
          // through its steps.
          tabIndex={0}
          role="group"
          aria-label={`${title}. Use the left and right arrow keys to read the values.`}
          onPointerMove={handlePointerMove}
          // On a touch screen a tap moves no pointer: pick the step where the finger landed.
          onPointerDown={handlePointerMove}
          // A finger "leaves" as soon as it is lifted; the numbers stay until the chart is
          // tapped elsewhere (blur). A mouse really leaves.
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') setActive(null);
          }}
          onFocus={() => setActive((current) => current ?? lastIndex)}
          onBlur={() => setActive(null)}
          onKeyDown={handleKeyDown}
        >
          {/* The lines. The drawing is 100 wide and 100 high and stretched to the box
              (preserveAspectRatio="none"); `vectorEffect` keeps the lines 2px thick
              however much it is stretched. */}
          <svg
            className={styles.lines}
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {series.map((name, seriesIndex) => (
              <polyline
                key={name}
                className={SERIES_CLASSES[seriesIndex]}
                vectorEffect="non-scaling-stroke"
                points={points
                  .map((point, index) => `${xOf(index)},${yOf(point.values[seriesIndex]!)}`)
                  .join(' ')}
              />
            ))}
          </svg>

          {/* A dot where each line ends, and on both lines at the picked step. */}
          {series.map((name, seriesIndex) =>
            [...new Set([lastIndex, ...(active === null ? [] : [active])])].map((index) => (
              <span
                key={`${name}-${index}`}
                className={`${styles.dot} ${SERIES_CLASSES[seriesIndex]}`}
                aria-hidden="true"
                style={
                  {
                    '--x': `${xOf(index)}%`,
                    '--y': `${yOf(points[index]!.values[seriesIndex]!)}%`,
                  } as CSSProperties
                }
              />
            )),
          )}

          {active !== null && activePoint && (
            <>
              <span
                className={styles.crosshair}
                aria-hidden="true"
                style={{ '--x': `${xOf(active)}%` } as CSSProperties}
              />
              {/* For the eye only: the live region below says the same to a screen reader. */}
              <div
                // In the right half the box opens to the left, so it never leaves the chart.
                className={
                  xOf(active) > 50 ? `${styles.tooltip} ${styles.tooltipLeft}` : styles.tooltip
                }
                aria-hidden="true"
                style={{ '--x': `${xOf(active)}%` } as CSSProperties}
              >
                <span className={styles.tooltipLabel}>{activePoint.fullLabel}</span>
                {series.map((name, seriesIndex) => (
                  <span key={name} className={styles.tooltipRow}>
                    <span
                      className={`${styles.key} ${SERIES_CLASSES[seriesIndex]}`}
                      aria-hidden="true"
                    />
                    <strong>{activePoint.values[seriesIndex]}</strong> {name}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>

        {/* A few labels along the bottom: the first, the last and some in between. */}
        <div className={styles.axis} aria-hidden="true">
          {axisIndexes(points.length).map((index) => (
            <span
              key={index}
              className={styles.axisLabel}
              style={{ '--x': `${xOf(index)}%` } as CSSProperties}
            >
              {points[index]!.label}
            </span>
          ))}
        </div>
      </div>

      {/* A live region (role="status") lets a screen reader say the numbers as the arrow
          keys move. It is always on the page, empty while no step is picked: a region that
          appears together with its text is often not read out. */}
      <p role="status" className={styles.srOnly}>
        {activePoint
          ? `${activePoint.fullLabel}: ${series
              .map((name, index) => `${activePoint.values[index]} ${name}`)
              .join(', ')}`
          : ''}
      </p>

      <details className={styles.tableView}>
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{labelHeading}</th>
              {series.map((name) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.fullLabel}>
                <td>{point.fullLabel}</td>
                {series.map((name, seriesIndex) => (
                  <td key={name}>{point.values[seriesIndex]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/**
 * Which steps get a label under the chart: all of them when there are few, otherwise
 * about five, evenly spread, always with the first and the last.
 */
export function axisIndexes(count: number, most = 5): number[] {
  if (count <= most) return Array.from({ length: count }, (_, index) => index);
  const indexes = Array.from({ length: most }, (_, slot) =>
    Math.round((slot / (most - 1)) * (count - 1)),
  );
  return [...new Set(indexes)];
}
