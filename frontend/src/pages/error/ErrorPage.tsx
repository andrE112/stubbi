import { Link, Navigate, isRouteErrorResponse, useRouteError } from 'react-router';
import { ApiRequestError } from '../../api/client.ts';
import styles from './ErrorPage.module.scss';

// Turns whatever was thrown into a message that is safe and helpful to show a user.
function describeError(error: unknown): string {
  if (isRouteErrorResponse(error)) {
    return `${error.status} ${error.statusText}`;
  }
  // Messages from the API are written for users (docs/api-conventions.md §4).
  if (error instanceof ApiRequestError) {
    return error.message;
  }
  // Anything else is a bug whose message is technical, so show a friendly text instead.
  return 'An unexpected error occurred. Please reload the page or try again later.';
}

// Used as the router's `errorElement`: React Router renders this in place
// of the page whenever a loader, action, or a component underneath throws.
export function ErrorPage() {
  const error = useRouteError();

  // A login that ended while the page was open (the refresh token expired or was
  // revoked) surfaces here as a 401. Showing "something went wrong" would be
  // confusing: send the user to the login page instead.
  if (error instanceof ApiRequestError && error.status === 401) {
    return <Navigate to="/login" replace />;
  }

  // "Not found" is an ordinary answer (a mistyped number, or a ticket this person may not
  // see), not a failure, so it gets a calmer heading.
  const notFound =
    (isRouteErrorResponse(error) || error instanceof ApiRequestError) && error.status === 404;

  return (
    <div className={styles.page}>
      <h1>{notFound ? 'Not found' : 'Something went wrong'}</h1>
      <p>{describeError(error)}</p>
      <p>
        <Link to="/">Go back home</Link>
      </p>
    </div>
  );
}
