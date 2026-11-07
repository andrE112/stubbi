import { Link, useLoaderData } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { getUserStats } from '../../api/stats.ts';
import { requireUser } from '../../auth/guards.ts';
import { ROLE_LABELS } from '../../auth/roles.ts';
import { UserStatsView } from './UserStats.tsx';
import styles from './ProfilePage.module.scss';

// Every role may open its own profile, so the guard only checks for a login. The page
// shows the account and the person's statistics (F-22).
export async function profileLoader({ request }: LoaderFunctionArgs) {
  const user = await requireUser(request);
  // If the numbers can't be loaded, the rest of the page (and "Change your password")
  // still works: the statistics are left out with a short note instead.
  const stats = await getUserStats(user.id).catch(() => null);
  return { user, stats };
}

export function ProfilePage() {
  const { user, stats } = useLoaderData<typeof profileLoader>();

  return (
    <div className={styles.page}>
      <h1>Your profile</h1>

      {/* A description list (<dl>) pairs a term with its value, which is exactly what
          a "Name: Ada" style list is, and screen readers announce that pairing. */}
      <dl className={styles.details}>
        <dt>Name</dt>
        <dd>{user.fullName}</dd>
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dt>Role</dt>
        <dd>{ROLE_LABELS[user.role]}</dd>
      </dl>

      <p>
        <Link to="/change-password">Change your password</Link>
      </p>

      {stats ? (
        <UserStatsView stats={stats} own />
      ) : (
        <p role="status">Your statistics could not be loaded. Reload the page to try again.</p>
      )}
    </div>
  );
}
