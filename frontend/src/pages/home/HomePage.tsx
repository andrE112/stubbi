import { Link, useLoaderData } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import type { HealthResponse } from '@stubbi/shared';
import { getHealth } from '../../api/health.ts';
import { requireUser } from '../../auth/guards.ts';
import { Badge } from '../../components/Badge/Badge.tsx';
import styles from './HomePage.module.scss';

// A route loader: React Router calls this before rendering the page, and
// hands the result to the component through useLoaderData below. That way
// the page never renders in a "still loading" state for its own data.
// Home is a protected page, so this checks login first (requireUser throws a
// redirect to /login or /change-password when that's needed).
export async function homeLoader({ request }: LoaderFunctionArgs): Promise<HealthResponse | null> {
  await requireUser(request);
  return getHealth();
}

type Status = { label: string; tone: 'success' | 'warning' | 'danger' };

function describeStatus(health: HealthResponse | null): Status {
  if (health === null) {
    return { label: 'API unreachable', tone: 'danger' };
  }
  if (health.status === 'ok' && health.database === 'ok') {
    return { label: 'API healthy', tone: 'success' };
  }
  return { label: 'Database unreachable', tone: 'warning' };
}

export function HomePage() {
  const health = useLoaderData<typeof homeLoader>();
  const status = describeStatus(health);

  return (
    <div className={styles.page}>
      <h1>Stubbi: ticket management</h1>
      <p>
        Stubbi helps requesters, support staff and admins create, assign, track and resolve support
        tickets. Features are added step by step, following the project roadmap.
      </p>

      <p className={styles.links}>
        <Link to="/tickets">Go to the tickets</Link>
        <Link to="/tickets/new">Create a ticket</Link>
      </p>

      <section className={styles.statusCard} aria-label="API status">
        <h2 className={styles.statusHeading}>API status</h2>
        <Badge tone={status.tone}>{status.label}</Badge>
      </section>
    </div>
  );
}
