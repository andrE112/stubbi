import { Button } from '../Button/Button.tsx';
import styles from './Pagination.module.scss';

type PaginationProps = {
  /** The current page, counting from 1. */
  page: number;
  pageSize: number;
  /** How many items there are in all, over every page. */
  total: number;
  onPageChange: (page: number) => void;
};

/** Previous and next buttons with a "Page 2 of 5" label (docs/api-conventions.md §3). */
export function Pagination({ page, pageSize, total, onPageChange }: PaginationProps) {
  // An empty list still counts as one (empty) page, so the label never says "of 0".
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <nav aria-label="Pagination" className={styles.pagination}>
      <Button variant="secondary" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        Previous
      </Button>
      <span className={styles.status}>{`Page ${page} of ${pageCount}`}</span>
      <Button
        variant="secondary"
        disabled={page >= pageCount}
        onClick={() => onPageChange(page + 1)}
      >
        Next
      </Button>
    </nav>
  );
}
