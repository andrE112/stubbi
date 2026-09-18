import { isRouteErrorResponse, useRouteError } from 'react-router';
import styles from './ErrorPage.module.scss';

// Used as the router's `errorElement`: React Router renders this in place
// of the page whenever a loader, action, or a component underneath throws.
export function ErrorPage() {
  const error = useRouteError();

  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'Something went wrong.';

  return (
    <div className={styles.page}>
      <h1>Something went wrong</h1>
      <p>{message}</p>
    </div>
  );
}
