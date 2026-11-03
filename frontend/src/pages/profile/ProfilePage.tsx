import { Link, useLoaderData } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import type { PublicUser } from '@stubbi/shared';
import { requireUser } from '../../auth/guards.ts';
import { ROLE_LABELS } from '../../auth/roles.ts';
import styles from './ProfilePage.module.scss';

// Every role may open its own profile, so the guard only checks for a login.
export async function profileLoader({ request }: LoaderFunctionArgs): Promise<PublicUser> {
  return requireUser(request);
}

export function ProfilePage() {
  const user = useLoaderData<typeof profileLoader>();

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
    </div>
  );
}
