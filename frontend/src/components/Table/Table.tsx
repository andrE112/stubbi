import type { ReactNode } from 'react';
import styles from './Table.module.scss';

type TableProps = {
  /** Names the table for screen readers. It is not shown on screen. */
  caption: string;
  /** The column headings, in order. */
  columns: string[];
  /** True when there is nothing to list: `emptyMessage` is shown instead of rows. */
  isEmpty?: boolean;
  emptyMessage?: string;
  /** The body rows: plain `<tr>` elements with `<td>` cells. */
  children: ReactNode;
};

/**
 * A data table built from the semantic HTML elements (table, caption, th, td), so
 * screen readers can announce which column a cell belongs to. The page supplies
 * the rows; this component supplies the heading row, the look and the empty state.
 */
export function Table({
  caption,
  columns,
  isEmpty = false,
  emptyMessage = 'Nothing to show.',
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
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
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
