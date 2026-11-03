import { NavLink, Outlet, useLoaderData, useNavigate } from 'react-router';
import type { rootLoader } from '../router.tsx';
import { logout } from '../api/auth.ts';
import { AuthProvider, useAuth } from '../auth/AuthContext.tsx';
import { Button } from '../components/Button/Button.tsx';
import styles from './AppLayout.module.scss';

// The app shell every page renders inside: a skip link for keyboard and
// screen-reader users, a header with navigation, and the current page's
// content, which React Router renders into <Outlet /> based on the URL.
//
// This is also where AuthProvider (frontend/src/auth/AuthContext.tsx) is mounted,
// seeded with the root loader's result, so every page below can read the current
// user with useAuth() instead of looking up route loader data by id.
export function AppLayout() {
  const { user } = useLoaderData<typeof rootLoader>();

  return (
    <AuthProvider initialUser={user}>
      <AppShell />
    </AuthProvider>
  );
}

// Split out from AppLayout because a component can't read the context value it
// creates itself with <AuthProvider>: only components below it in the tree can,
// which is what this one is.
function AppShell() {
  const { user, clearUser } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    // Clear the local state and navigate away even if the request itself fails
    // (e.g. the network is down) — the user still wants to leave.
    await logout().catch(() => {});
    clearUser();
    await navigate('/login');
  }

  return (
    <div className={styles.layout}>
      <a href="#main" className={styles.skipLink}>
        Skip to main content
      </a>

      <header className={styles.header}>
        <span className={styles.brand}>Stubbi</span>
        <nav aria-label="Main" className={styles.nav}>
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              isActive ? `${styles.link} ${styles.linkActive}` : styles.link
            }
          >
            Home
          </NavLink>
        </nav>

        {user && (
          <div className={styles.account}>
            <span className={styles.accountInfo}>
              {user.fullName} <span className={styles.role}>({user.role})</span>
            </span>
            <Button variant="secondary" onClick={handleLogout}>
              Log out
            </Button>
          </div>
        )}
      </header>

      <main id="main" className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
