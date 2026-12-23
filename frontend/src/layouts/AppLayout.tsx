import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { NavLink, Outlet, useLoaderData, useLocation, useMatches, useNavigate } from 'react-router';
import type { rootLoader, RootLoaderData } from '../router.tsx';
import { logout } from '../api/auth.ts';
import { AuthProvider, useAuth } from '../auth/AuthContext.tsx';
import { AppIcon } from '../components/AppIcon/AppIcon.tsx';
import { Icon } from '../components/Icon/Icon.tsx';
import type { IconName } from '../components/Icon/Icon.tsx';
import { NotificationBell } from '../components/NotificationBell/NotificationBell.tsx';
import { ThemeSwitch } from '../components/ThemeSwitch/ThemeSwitch.tsx';
import { AccountMenu } from './AccountMenu.tsx';
import { useLiveUpdates } from './useLiveUpdates.ts';
import styles from './AppLayout.module.scss';

// The app shell every page renders inside (ADR-011): a skip link for keyboard and
// screen-reader users, the sidebar with the navigation, a top bar with the page's name, the
// bell and the account menu, and the current page's content, which React Router renders
// into <Outlet /> based on the URL. Before login there is only a slim header.
//
// This is also where AuthProvider (frontend/src/auth/AuthContext.tsx) is mounted,
// seeded with the root loader's result, so every page below can read the current
// user with useAuth() instead of looking up route loader data by id.
// The login page and the two password pages of ADR-012 bring their own frame.
const PUBLIC_FRAME_PATHS = ['/login', '/forgot-password', '/set-password'];

export function AppLayout() {
  const { user, notifications, activeTickets } = useLoaderData<typeof rootLoader>();

  return (
    <AuthProvider initialUser={user}>
      <AppShell notifications={notifications} activeTickets={activeTickets} />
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

function usePageTitle(): string | undefined {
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
  return title;
}

// NavLink calls this with `isActive`, true while the link points at the current page.
function linkClassName({ isActive }: { isActive: boolean }): string {
  return isActive ? `${styles.link} ${styles.linkActive}` : styles.link;
}

/** One link in the sidebar: an icon and a name, highlighted on its own page. */
function SideLink({
  to,
  icon,
  end,
  children,
}: {
  to: string;
  icon: IconName;
  end?: boolean;
  children: ReactNode;
}) {
  return (
    <li>
      <NavLink to={to} end={end} className={linkClassName}>
        <Icon name={icon} />
        {children}
      </NavLink>
    </li>
  );
}

// The sidebar turns into a drawer below this width (the "lg" breakpoint in
// _breakpoints.scss): it slides in from the menu button in the top bar.
const DRAWER_QUERY = '(max-width: 1023.98px)';

// Split out from AppLayout because a component can't read the context value it
// creates itself with <AuthProvider>: only components below it in the tree can,
// which is what this one is.
function AppShell({
  notifications,
  activeTickets,
}: Pick<RootLoaderData, 'notifications' | 'activeTickets'>) {
  const { user, clearUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const title = usePageTitle();
  // Whoever can use the app gets live updates: pages and the bell refresh by themselves.
  const canUseApp = user !== null && !user.mustChangePassword && !user.mustSetUpTwoFactor;
  useLiveUpdates(canUseApp ? user.id : null);

  // The drawer on narrow screens: open or not.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const sidebarId = useId();

  function closeDrawer() {
    setDrawerOpen(false);
    // Back to the menu button, so a keyboard user isn't left on something that vanished.
    menuButtonRef.current?.focus();
  }

  // Following a link closes the drawer: the new page should be in view. (Updating state
  // while rendering when a value changed is React's recommended way for this, as in
  // NotificationBell.tsx.)
  const [shownPath, setShownPath] = useState(location.pathname);
  if (location.pathname !== shownPath) {
    setShownPath(location.pathname);
    setDrawerOpen(false);
  }

  useEffect(() => {
    if (!drawerOpen) return;
    // Into the drawer: the focus moves to its first link or button.
    sidebarRef.current?.querySelector<HTMLElement>('a, button')?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setDrawerOpen(false);
      menuButtonRef.current?.focus();
    }
    // Made wide enough for the sidebar to show by itself: the drawer is no longer needed.
    const narrow = typeof window.matchMedia === 'function' ? window.matchMedia(DRAWER_QUERY) : null;
    function handleResize() {
      if (narrow && !narrow.matches) setDrawerOpen(false);
    }
    document.addEventListener('keydown', handleKeyDown);
    narrow?.addEventListener('change', handleResize);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      narrow?.removeEventListener('change', handleResize);
    };
  }, [drawerOpen]);

  async function handleLogout() {
    // Clear the local state and navigate away even if the request itself fails
    // (e.g. the network is down) — the user still wants to leave.
    await logout().catch(() => {});
    clearUser();
    await navigate('/login');
  }

  const skipLink = (
    <a href="#main" className={styles.skipLink}>
      Skip to main content
    </a>
  );
  // tabIndex={-1}: the skip link can move the keyboard focus here (the page's content then
  // comes next with Tab), while Tab itself never stops on <main>.
  const main = (
    <main id="main" tabIndex={-1} className={styles.main}>
      <Outlet />
    </main>
  );

  // The login page brings its own frame (the indigo panel with the name, and the theme
  // switch), so it gets the whole window (ADR-011).
  // The page an emailed link opens gets it even for someone who is still logged in here:
  // choosing the password logs them out everywhere anyway.
  if (
    (!user && PUBLIC_FRAME_PATHS.includes(location.pathname)) ||
    location.pathname === '/set-password'
  ) {
    return (
      <div className={styles.public}>
        {skipLink}
        <main id="main" tabIndex={-1} className={styles.bare}>
          <Outlet />
        </main>
      </div>
    );
  }

  // Anything else before login (an error page): a slim header with the name, a link to
  // the start and the theme switch, nothing else.
  if (!user) {
    return (
      <div className={styles.public}>
        {skipLink}
        <header className={styles.publicHeader}>
          <span className={styles.brand}>
            <AppIcon />
            Stubbi
          </span>
          <nav aria-label="Main" className={styles.publicNav}>
            <NavLink to="/" end className={linkClassName}>
              Dashboard
            </NavLink>
          </nav>
          {/* The theme isn't tied to an account, so it can be chosen before logging in. */}
          <ThemeSwitch />
        </header>
        {main}
      </div>
    );
  }

  const isStaff = user.role === 'SUPPORT' || user.role === 'ADMIN';
  const adminHeadingId = `${sidebarId}-admin`;

  return (
    <div className={`${styles.app} ${drawerOpen ? styles.drawerOpen : ''}`}>
      {skipLink}

      <aside id={sidebarId} ref={sidebarRef} className={styles.sidebar}>
        <div className={styles.sidebarTop}>
          <span className={styles.brand}>
            <AppIcon />
            Stubbi
          </span>
          <button
            type="button"
            className={styles.closeButton}
            onClick={closeDrawer}
            aria-label="Close navigation"
          >
            <Icon name="close" />
          </button>
        </div>

        <nav aria-label="Main" className={styles.nav}>
          <NavLink to="/tickets/new" className={styles.newTicket}>
            <Icon name="plus" />
            New ticket
          </NavLink>

          <ul className={styles.links}>
            <SideLink to="/" end icon="dashboard">
              Dashboard
            </SideLink>
            {/* Requesters only ever see their own tickets, so the list is "My tickets" for
                them. `end` keeps it from also lighting up on /tickets/new. */}
            <SideLink to="/tickets" end icon="tickets">
              {user.role === 'REQUESTER' ? 'My tickets' : 'Tickets'}
              {activeTickets !== null && activeTickets > 0 && (
                <>
                  {/* The number is for the eye; a screen reader reads the words. */}
                  <span className={styles.count} aria-hidden="true">
                    {activeTickets}
                  </span>
                  <span className={styles.srOnly}>, {activeTickets} active</span>
                </>
              )}
            </SideLink>
            {/* Groups are for Support and Admin (F-21). Like the admin links below, this
                only hides a link: the page and the API check the role themselves. */}
            {isStaff && (
              <SideLink to="/groups" icon="groups">
                Groups
              </SideLink>
            )}
            <SideLink to="/help" icon="help">
              Help
            </SideLink>
          </ul>

          {/* The admin screens are only offered to admins. This hides links, nothing
              more: the pages and the API check the role themselves. */}
          {user.role === 'ADMIN' && (
            <>
              <p className={styles.navHeading} id={adminHeadingId}>
                Admin
              </p>
              <ul className={styles.links} aria-labelledby={adminHeadingId}>
                <SideLink to="/admin/users" icon="users">
                  Users
                </SideLink>
                <SideLink to="/admin/categories" icon="categories">
                  Categories
                </SideLink>
                <SideLink to="/admin/reports" icon="reports">
                  Reports
                </SideLink>
                <SideLink to="/admin/sla" icon="sla">
                  SLA
                </SideLink>
                <SideLink to="/admin/audit-log" icon="audit">
                  Audit log
                </SideLink>
              </ul>
            </>
          )}
        </nav>
      </aside>

      {/* The dimmed page behind the open drawer; a click on it closes the drawer. */}
      {drawerOpen && <div className={styles.scrim} onClick={closeDrawer} aria-hidden="true" />}

      {/* `inert` while the drawer is open: the page behind it can't be clicked or reached
          with Tab, so the keyboard stays in the drawer. */}
      <div className={styles.column} inert={drawerOpen}>
        <header className={styles.topbar}>
          <button
            type="button"
            ref={menuButtonRef}
            className={styles.menuButton}
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
            aria-expanded={drawerOpen}
            aria-controls={sidebarId}
          >
            <Icon name="menu" />
          </button>
          {/* Where you are: the page's name, as in the browser tab. The page's own heading
              is the real one, so this is plain text. */}
          {title && <p className={styles.where}>{title}</p>}
          <div className={styles.headerEnd}>
            {/* Not while a temporary password must be replaced or two-factor login set up,
                when nothing else in the app can be used either. */}
            {canUseApp && <NotificationBell notifications={notifications} />}
            <AccountMenu user={user} onLogout={handleLogout} />
          </div>
        </header>
        {main}
      </div>
    </div>
  );
}
