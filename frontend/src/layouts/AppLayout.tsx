import { useEffect } from 'react';
import { NavLink, Outlet, useLoaderData, useMatches, useNavigate } from 'react-router';
import type { rootLoader, RootLoaderData } from '../router.tsx';
import { logout } from '../api/auth.ts';
import { AuthProvider, useAuth } from '../auth/AuthContext.tsx';
import { AppIcon } from '../components/AppIcon/AppIcon.tsx';
import { Button } from '../components/Button/Button.tsx';
import { NotificationBell } from '../components/NotificationBell/NotificationBell.tsx';
import { ThemeSwitch } from '../components/ThemeSwitch/ThemeSwitch.tsx';
import { useLiveUpdates } from './useLiveUpdates.ts';
import styles from './AppLayout.module.scss';

// The app shell every page renders inside: a skip link for keyboard and
// screen-reader users, a header with navigation, and the current page's
// content, which React Router renders into <Outlet /> based on the URL.
//
// This is also where AuthProvider (frontend/src/auth/AuthContext.tsx) is mounted,
// seeded with the root loader's result, so every page below can read the current
// user with useAuth() instead of looking up route loader data by id.
export function AppLayout() {
  const { user, notifications } = useLoaderData<typeof rootLoader>();

  return (
    <AuthProvider initialUser={user}>
      <AppShell notifications={notifications} />
    </AuthProvider>
  );
}

/**
 * Sets the browser tab's title to the current page's, e.g. "Tickets · Stubbi" (WCAG 2.4.2:
 * screen readers announce it, and it tells open tabs apart). Each route names its page in
 * `handle.title` (router.tsx): a text, or a function that builds it from the page's loader
 * data (a ticket's page shows its number and title). useMatches() lists the routes that
 * match the address, from the root down to the page, so the last one with a title is the
 * page's.
 */
export type PageTitle = string | ((loaderData: unknown) => string | undefined);

function usePageTitle() {
  const matches = useMatches();
  const title = matches
    .map((match) => {
      const pageTitle = (match.handle as { title?: PageTitle } | undefined)?.title;
      return typeof pageTitle === 'function' ? pageTitle(match.loaderData) : pageTitle;
    })
    .filter(Boolean)
    .at(-1);

  useEffect(() => {
    document.title = title ? `${title} · Stubbi` : 'Stubbi';
  }, [title]);
}

// NavLink calls this with `isActive`, true while the link points at the current page.
function linkClassName({ isActive }: { isActive: boolean }): string {
  return isActive ? `${styles.link} ${styles.linkActive}` : styles.link;
}

// Split out from AppLayout because a component can't read the context value it
// creates itself with <AuthProvider>: only components below it in the tree can,
// which is what this one is.
function AppShell({ notifications }: Pick<RootLoaderData, 'notifications'>) {
  const { user, clearUser } = useAuth();
  const navigate = useNavigate();
  usePageTitle();
  // Whoever can use the app gets live updates: pages and the bell refresh by themselves.
  const canUseApp = user !== null && !user.mustChangePassword && !user.mustSetUpTwoFactor;
  useLiveUpdates(canUseApp ? user.id : null);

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
        <span className={styles.brand}>
          <AppIcon />
          Stubbi
        </span>
        <nav aria-label="Main" className={styles.nav}>
          <NavLink to="/" end className={linkClassName}>
            Dashboard
          </NavLink>
          {/* Requesters only ever see their own tickets, so the list is "My tickets" for them.
              `end` keeps "Tickets" from also lighting up on /tickets/new. */}
          {user && (
            <>
              <NavLink to="/tickets" end className={linkClassName}>
                {user.role === 'REQUESTER' ? 'My tickets' : 'Tickets'}
              </NavLink>
              <NavLink to="/tickets/new" className={linkClassName}>
                New ticket
              </NavLink>
            </>
          )}
          {/* Groups are for Support and Admin (F-21). Like the admin links below, this only
              hides a link: the page and the API check the role themselves. */}
          {(user?.role === 'SUPPORT' || user?.role === 'ADMIN') && (
            <NavLink to="/groups" className={linkClassName}>
              Groups
            </NavLink>
          )}
          {/* The admin screens are only offered to admins. This hides a link, nothing
              more: the pages and the API check the role themselves. */}
          {user?.role === 'ADMIN' && (
            <>
              <NavLink to="/admin/users" className={linkClassName}>
                Users
              </NavLink>
              <NavLink to="/admin/categories" className={linkClassName}>
                Categories
              </NavLink>
              <NavLink to="/admin/reports" className={linkClassName}>
                Reports
              </NavLink>
              <NavLink to="/admin/sla" className={linkClassName}>
                SLA
              </NavLink>
            </>
          )}
          {user && (
            <NavLink to="/help" className={linkClassName}>
              Help
            </NavLink>
          )}
          {user && (
            <NavLink to="/profile" className={linkClassName}>
              Profile
            </NavLink>
          )}
        </nav>

        <div className={styles.headerEnd}>
          {/* Shown to everyone, also on the login page: the theme isn't tied to an account. */}
          <ThemeSwitch />
          {/* The bell is for whoever is logged in; not while a temporary password must be
              replaced, when nothing else in the app can be used either. */}
          {canUseApp && <NotificationBell notifications={notifications} />}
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
        </div>
      </header>

      {/* tabIndex={-1}: the skip link above can move the keyboard focus here (the page's
          content then comes next with Tab), while Tab itself never stops on <main>. */}
      <main id="main" tabIndex={-1} className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
