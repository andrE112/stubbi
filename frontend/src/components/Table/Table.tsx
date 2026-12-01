import type { ReactNode } from 'react';
import styles from './Table.module.scss';

/**
 * A column heading. With a `sortKey`, clicking the heading sorts the list by it. A
 * `className` goes on the heading, so a page can style a column (e.g. hide it on a narrow
 * screen, together with the column's cells, which the page writes itself).
 */
export type TableColumn = { label: string; sortKey?: string; className?: string };

export type SortOrder = 'asc' | 'desc';

/** Which column the list is sorted by, and in which direction. */
export type SortState = { key: string; order: SortOrder };

/**
 * The sort after a click on a column heading: the same column again flips the direction,
 * another column starts ascending (A to Z, oldest first, lowest first).
 */
export function nextSort(current: SortState, key: string): SortState {
  if (current.key === key) return { key, order: current.order === 'asc' ? 'desc' : 'asc' };
  return { key, order: 'asc' };
}

type TableProps = {
  /** Names the table for screen readers. It is not shown on screen. */
  caption: string;
  /** The column headings, in order: plain text, or a TableColumn that can sort. */
  columns: (string | TableColumn)[];
  /** True when there is nothing to list: `emptyMessage` is shown instead of rows. */
  isEmpty?: boolean;
  emptyMessage?: string;
  /** The current sort, to mark its heading. Only needed when columns can sort. */
  sort?: SortState;
  /** Called with a column's `sortKey` when its heading is clicked. */
  onSort?: (key: string) => void;
  /** The body rows: plain `<tr>` elements with `<td>` cells. */
  children: ReactNode;
};

/**
 * A data table built from the semantic HTML elements (table, caption, th, td), so
 * screen readers can announce which column a cell belongs to. The page supplies
 * the rows; this component supplies the heading row, the look and the empty state.
 *
 * A heading that can sort is a button. `aria-sort` on the heading tells screen readers
 * which column the list is sorted by and in which direction; the arrow shows the same.
 */
export function Table({
  caption,
  columns,
  isEmpty = false,
  emptyMessage = 'Nothing to show.',
  sort,
  onSort,
  children,
}: TableProps) {
  return (
    // A wide table scrolls sideways on a narrow screen instead of breaking the page
    // layout. tabIndex={0} lets keyboard users focus it and scroll with the arrow keys.
    <div className={styles.scroll} role="region" aria-label={caption} tabIndex={0}>
      <table className={styles.table}>
        <caption className={styles.caption}>{caption}</caption>
        <thead>
          <tr>
            {columns.map((entry) => {
              const column = typeof entry === 'string' ? { label: entry } : entry;
              const { label, sortKey, className } = column;
              if (sortKey === undefined || !onSort) {
                return (
                  <th key={label} scope="col" className={className}>
                    {label}
                  </th>
                );
              }
              const active = sort?.key === sortKey;
              const direction = sort?.order === 'asc' ? 'ascending' : 'descending';
              return (
                <th
                  key={label}
                  scope="col"
                  className={className}
                  aria-sort={active ? direction : 'none'}
                >
                  <button
                    type="button"
                    className={active ? `${styles.sortButton} ${styles.active}` : styles.sortButton}
                    onClick={() => onSort(sortKey)}
                    title={`Sort by ${label.toLowerCase()}`}
                  >
                    {label}
                    {/* ▲ ascending, ▼ descending, ↕ "can sort". aria-sort says it in words. */}
                    <span aria-hidden="true" className={styles.arrow}>
                      {active ? (sort?.order === 'asc' ? '▲' : '▼') : '↕'}
                    </span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {isEmpty ? (
            <tr>
              <td colSpan={columns.length} className={styles.empty}>
                {emptyMessage}
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}
