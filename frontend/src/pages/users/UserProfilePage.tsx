import { Link, useLoaderData } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { getUserStats } from '../../api/stats.ts';
import { requireRole, requireUser } from '../../auth/guards.ts';
import { ROLE_LABELS } from '../../auth/roles.ts';
import { UserStatsView } from '../profile/UserStats.tsx';
import styles from '../profile/ProfilePage.module.scss';

// /users/:id: another person's profile with their statistics (F-22). Only admins come
// here, by clicking a name anywhere in the app (UserName). The API checks this as well.
export async function userProfileLoader({ request, params }: LoaderFunctionArgs) {
  const viewer = await requireUser(request);
  requireRole(viewer, ['ADMIN']);
  // The same check as a ticket's page: anything but a positive whole number is not a user.
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Response('Not Found', { status: 404, statusText: 'Not Found' });
  }
  const stats = await getUserStats(id);
  return { stats, own: stats.user.id === viewer.id };
}

export function UserProfilePage() {
  const { stats, own } = useLoaderData<typeof userProfileLoader>();
  const { user } = stats;

  return (
    <div className={styles.page}>
      <p>
        <Link to="/admin/users">Back to the users</Link>
      </p>
      <h1>{user.fullName}</h1>

      <dl className={styles.details}>
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dt>Role</dt>
        <dd>{ROLE_LABELS[user.role]}</dd>
        <dt>Account</dt>
        <dd>{user.isActive ? 'Active' : 'Deactivated'}</dd>
      </dl>

      <UserStatsView stats={stats} own={own} />
    </div>
  );
}
