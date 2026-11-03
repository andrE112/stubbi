import { Link } from 'react-router';
import styles from './ForbiddenPage.module.scss';

// Shown when a loader's requireRole() check (frontend/src/auth/guards.ts) decides the
// logged-in user's role doesn't allow a page — not used by any route yet, since no
// page restricts by role in this step, but ready for later ones (e.g. admin pages).
export function ForbiddenPage() {
  return (
    <div className={styles.page}>
      <h1>You don't have access to this page</h1>
      <p>
        Your account role doesn't allow this action. If you think this is a mistake, contact an
        admin.
      </p>
      <p>
        <Link to="/">Go back home</Link>
      </p>
    </div>
  );
}
