import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import styles from './BarList.module.scss';

export type BarListItem = {
  /** Unique in the list; React needs it to tell the rows apart. */
  key: string;
  /** What the bar stands for: a status, a category, a person's name (may be a link). */
  label: ReactNode;
  value: number;
};

type BarListProps = {
  /** Names the one series, so no legend is needed: "Active tickets by priority". */
  title: string;
  items: BarListItem[];
  /** Shown instead of the bars when there are no items at all. */
  emptyText?: string;
};

/**
 * A horizontal bar chart for a handful of named amounts (dashboards and reports, F-16):
 * one row per item, its bar growing from the left, the number printed at the bar's tip.
 * Plain HTML and CSS, no chart library:
 *   - one colour for the bars (they are one series; the row's label says which bar is
 *     which), thin bars with a rounded end, all starting on the same line;
 *   - every number is printed, so nothing depends on hovering, and a screen reader reads
 *     each row as "label, number";
 *   - a row is lightly highlighted under the pointer, to follow it across.
 */
export function BarList({ title, items, emptyText = 'Nothing to show.' }: BarListProps) {
  const titleId = useId();
  // The longest bar fills the row; the others are drawn as their share of it.
  const max = Math.max(1, ...items.map((item) => item.value));

  return (
    <figure className={styles.chart} aria-labelledby={titleId}>
      <figcaption id={titleId} className={styles.title}>
        {title}
      </figcaption>

      {items.length === 0 ? (
        <p className={styles.empty}>{emptyText}</p>
      ) : (
        <ul className={styles.rows}>
          {items.map((item) => (
            <li key={item.key} className={styles.row}>
              <span className={styles.label}>{item.label}</span>
              <span className={styles.track}>
                <span
                  className={styles.bar}
                  aria-hidden="true"
                  // The bar's length as a share of the longest, worked out at runtime: the
                  // one kind of inline style the styling rules allow.
                  style={{ '--share': item.value / max } as CSSProperties}
                />
                <span className={styles.value}>{item.value}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
