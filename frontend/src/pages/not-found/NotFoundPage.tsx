import { Link } from 'react-router';
import styles from './NotFoundPage.module.scss';

// Rendered for any URL that doesn't match a route (the router's `*` path).
export function NotFoundPage() {
  return (
    <div className={styles.page}>
      <h1>Page not found</h1>
      <p>
        <Link to="/">Go back home</Link>
      </p>
    </div>
  );
}
