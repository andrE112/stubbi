import styles from './PageLoader.module.scss';

// Shown while the first page's loader is still fetching data (React Router calls this the
// "hydrate fallback"). role="status" lets screen readers announce it politely.
export function PageLoader() {
  return (
    <div className={styles.loader} role="status">
      Loading…
    </div>
  );
}
