import { NavLink, Outlet } from 'react-router';
import styles from './AppLayout.module.scss';

// The app shell every page renders inside: a skip link for keyboard and
// screen-reader users, a header with navigation, and the current page's
// content, which React Router renders into <Outlet /> based on the URL.
export function AppLayout() {
  return (
    <div className={styles.layout}>
      <a href="#main" className={styles.skipLink}>
        Skip to main content
      </a>

      <header className={styles.header}>
        <span className={styles.brand}>Stubbi</span>
        <nav aria-label="Main">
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
      </header>

      <main id="main" className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
