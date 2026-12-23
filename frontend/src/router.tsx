import { createBrowserRouter } from 'react-router';
import type { RouteObject } from 'react-router';
import { ACTIVE_STATUSES, BELL_PAGE_SIZE } from '@stubbi/shared';
import type { NotificationList, PublicUser } from '@stubbi/shared';
import { getCachedUser } from './api/auth.ts';
import { getNotifications } from './api/notifications.ts';
import { listTickets } from './api/tickets.ts';
import { ensureSessionLoaded } from './auth/guards.ts';
import { AppLayout } from './layouts/AppLayout.tsx';
import { HomePage, homeLoader } from './pages/home/HomePage.tsx';
import {
  ChangePasswordPage,
  changePasswordAction,
  changePasswordLoader,
} from './pages/change-password/ChangePasswordPage.tsx';
import { AuditLogPage, auditLogLoader } from './pages/admin/audit/AuditLogPage.tsx';
import { CategoriesPage, categoriesLoader } from './pages/admin/categories/CategoriesPage.tsx';
import { categoriesAction } from './pages/admin/categories/categoriesAction.ts';
import { skipReloadOnSort } from './lists/sorting.ts';
import { UsersPage, usersLoader } from './pages/admin/users/UsersPage.tsx';
import { usersAction } from './pages/admin/users/usersAction.ts';
import { ReportsPage, reportsLoader } from './pages/admin/reports/ReportsPage.tsx';
import {
  SlaTargetsPage,
  slaTargetsAction,
  slaTargetsLoader,
} from './pages/admin/sla/SlaTargetsPage.tsx';
import { GroupsPage, groupsLoader } from './pages/groups/GroupsPage.tsx';
import { groupsAction } from './pages/groups/groupsAction.ts';
import { TicketsPage, ticketsLoader } from './pages/tickets/list/TicketsPage.tsx';
import {
  TwoFactorSetupPage,
  twoFactorSetupAction,
  twoFactorSetupLoader,
  twoFactorSetupShouldRevalidate,
} from './pages/two-factor/TwoFactorSetupPage.tsx';
import { ticketsAction } from './pages/tickets/list/ticketsAction.ts';
import { NewTicketPage, newTicketLoader } from './pages/tickets/new/NewTicketPage.tsx';
import { newTicketAction } from './pages/tickets/new/newTicketAction.ts';
import { TicketDetailPage, ticketLoader } from './pages/tickets/detail/TicketDetailPage.tsx';
import { ticketAction } from './pages/tickets/detail/ticketAction.ts';
import { ForbiddenPage } from './pages/forbidden/ForbiddenPage.tsx';
import {
  ForgotPasswordPage,
  forgotPasswordAction,
  forgotPasswordLoader,
} from './pages/login/ForgotPasswordPage.tsx';
import { SetPasswordPage, setPasswordAction } from './pages/login/SetPasswordPage.tsx';
import { LoginPage, loginAction, loginLoader } from './pages/login/LoginPage.tsx';
import { NotFoundPage } from './pages/not-found/NotFoundPage.tsx';
import {
  NotificationsPage,
  notificationsAction,
  notificationsLoader,
} from './pages/notifications/NotificationsPage.tsx';
import { ProfilePage, profileAction, profileLoader } from './pages/profile/ProfilePage.tsx';
import { HelpPage, helpLoader } from './pages/help/HelpPage.tsx';
import { ArticlePage, articleAction, articleLoader } from './pages/help/ArticlePage.tsx';
import {
  ArticleEditPage,
  articleEditAction,
  articleEditLoader,
} from './pages/help/ArticleEditPage.tsx';
import { UserProfilePage, userProfileLoader } from './pages/users/UserProfilePage.tsx';
import { ErrorPage } from './pages/error/ErrorPage.tsx';
import { PageLoader } from './components/PageLoader/PageLoader.tsx';

export type RootLoaderData = {
  user: PublicUser | null;
  /** The newest notifications and the unread count for the bell; null if not loaded. */
  notifications: NotificationList | null;
  /**
   * How many active tickets (new, in progress, waiting) the person may see: the number next
   * to *Tickets* or *My tickets* in the sidebar (ADR-011). Null if not loaded.
   */
  activeTickets: number | null;
};

// The root route's loader: runs when the app first loads in the browser (React Router
// calls every matched route's loader before the first render), and again after every
// action and every live update, like all loaders.
// The access token only ever lives in memory (client.ts), so after a reload
// there isn't one yet — ensureSessionLoaded() asks the server whether the
// httpOnly refresh cookie is still valid, so a returning user doesn't have to
// log in again. AppLayout reads the result to show who's logged in.
export async function rootLoader(): Promise<RootLoaderData> {
  await ensureSessionLoaded();
  const user = getCachedUser();
  // The bell in the header (F-14). Not while a temporary password must be replaced: the
  // API refuses everything else until then. If loading fails, the bell just stays empty;
  // the page itself must still show.
  const canUseApp = user !== null && !user.mustChangePassword && !user.mustSetUpTwoFactor;
  // The sidebar's count asks the ticket list for one ticket and reads its total, so the API
  // decides what is counted: a requester's own tickets, everything for Support and Admin.
  // Both requests run at the same time (Promise.all).
  const [notifications, activeTickets] = canUseApp
    ? await Promise.all([
        getNotifications(1, BELL_PAGE_SIZE).catch(() => null),
        listTickets({ status: [...ACTIVE_STATUSES], pageSize: 1 })
          .then((page) => page.total)
          .catch(() => null),
      ])
    : [null, null];
  return { user, notifications, activeTickets };
}

// Exported on its own (not just wrapped in `router` below) so tests can feed
// the same route tree into createMemoryRouter instead of the real browser
// history that createBrowserRouter uses.
//
// `handle` is a place React Router keeps free for our own data about a route. Each page
// puts its title there; AppLayout reads it and sets the browser tab's title
// ("Tickets · Stubbi"), so every page has its own name (WCAG 2.4.2).
export const routes: RouteObject[] = [
  {
    path: '/',
    id: 'root',
    element: <AppLayout />,
    errorElement: <ErrorPage />,
    // Rendered on the very first page load, until the matching route's loader has finished.
    hydrateFallbackElement: <PageLoader />,
    loader: rootLoader,
    children: [
      {
        // A route without a path only groups the pages below. Its errorElement shows a
        // page's error (e.g. a ticket that doesn't exist) inside the layout, so the menu and
        // "Log out" stay on screen. The root's errorElement above is for the rare case
        // that the layout itself fails.
        errorElement: <ErrorPage />,
        children: [
          {
            index: true,
            element: <HomePage />,
            loader: homeLoader,
            handle: { title: 'Dashboard' },
          },
          {
            path: 'login',
            element: <LoginPage />,
            loader: loginLoader,
            action: loginAction,
            handle: { title: 'Log in' },
          },
          {
            // ADR-012: "Forgot your password?" and the page the emailed link opens.
            path: 'forgot-password',
            element: <ForgotPasswordPage />,
            loader: forgotPasswordLoader,
            action: forgotPasswordAction,
            handle: { title: 'Forgot your password?' },
          },
          {
            path: 'set-password',
            element: <SetPasswordPage />,
            action: setPasswordAction,
            handle: { title: 'Choose your password' },
          },
          {
            path: 'change-password',
            element: <ChangePasswordPage />,
            handle: { title: 'Change password' },
            loader: changePasswordLoader,
            action: changePasswordAction,
          },
          // Two-factor login (ADR-010): forced for Support and Admin, from the profile for others.
          {
            path: 'two-factor/setup',
            element: <TwoFactorSetupPage />,
            handle: { title: 'Two-factor login' },
            loader: twoFactorSetupLoader,
            action: twoFactorSetupAction,
            shouldRevalidate: twoFactorSetupShouldRevalidate,
          },
          // Tickets: every logged-in role. The API decides which tickets a person sees and
          // what they may do with them. React Router ranks the fixed path "new" above ":id".
          {
            path: 'tickets',
            element: <TicketsPage />,
            handle: { title: 'Tickets' },
            loader: ticketsLoader,
            action: ticketsAction,
          },
          {
            path: 'tickets/new',
            element: <NewTicketPage />,
            handle: { title: 'New ticket' },
            loader: newTicketLoader,
            action: newTicketAction,
          },
          {
            path: 'tickets/:id',
            element: <TicketDetailPage />,
            // "#12 Printer jams · Stubbi": several open tickets can be told apart by their tabs.
            handle: {
              title: (data: unknown) => {
                const ticket = (data as { ticket?: { id: number; title: string } } | undefined)
                  ?.ticket;
                return ticket ? `#${ticket.id} ${ticket.title}` : 'Ticket';
              },
            },
            loader: ticketLoader,
            action: ticketAction,
          },
          // Support and Admin: the loader sends requesters to /forbidden.
          {
            path: 'groups',
            element: <GroupsPage />,
            loader: groupsLoader,
            action: groupsAction,
            handle: { title: 'Groups' },
          },
          // Admin only: the loaders send everybody else to /forbidden.
          {
            path: 'admin/users',
            element: <UsersPage />,
            loader: usersLoader,
            action: usersAction,
            handle: { title: 'Users' },
          },
          {
            path: 'admin/reports',
            element: <ReportsPage />,
            loader: reportsLoader,
            handle: { title: 'Reports' },
          },
          {
            path: 'admin/sla',
            element: <SlaTargetsPage />,
            handle: { title: 'SLA targets' },
            loader: slaTargetsLoader,
            action: slaTargetsAction,
          },
          {
            path: 'admin/categories',
            element: <CategoriesPage />,
            handle: { title: 'Categories' },
            loader: categoriesLoader,
            action: categoriesAction,
            // The categories are sorted on the page: a new sort needs no reload.
            shouldRevalidate: skipReloadOnSort,
          },
          {
            path: 'admin/audit-log',
            element: <AuditLogPage />,
            loader: auditLogLoader,
            handle: { title: 'Audit log' },
          },
          // Every logged-in role: a person's own notifications. Its action marks them as
          // read, also for the bell in the header.
          {
            path: 'notifications',
            element: <NotificationsPage />,
            handle: { title: 'Notifications' },
            loader: notificationsLoader,
            action: notificationsAction,
          },
          {
            path: 'profile',
            element: <ProfilePage />,
            handle: { title: 'Your profile' },
            loader: profileLoader,
            action: profileAction,
          },
          // Admin only: another person's profile and statistics, opened from their name.
          {
            path: 'users/:id',
            element: <UserProfilePage />,
            loader: userProfileLoader,
            handle: { title: 'Profile' },
          },
          // The knowledge base (F-19): every role reads; Support and Admin write. The fixed
          // path "new" ranks above ":id".
          { path: 'help', element: <HelpPage />, loader: helpLoader, handle: { title: 'Help' } },
          {
            path: 'help/new',
            element: <ArticleEditPage />,
            handle: { title: 'New article' },
            loader: articleEditLoader,
            action: articleEditAction,
          },
          {
            path: 'help/:id',
            element: <ArticlePage />,
            handle: { title: 'Help article' },
            loader: articleLoader,
            action: articleAction,
          },
          {
            path: 'help/:id/edit',
            element: <ArticleEditPage />,
            handle: { title: 'Edit article' },
            loader: articleEditLoader,
            action: articleEditAction,
          },
          { path: 'forbidden', element: <ForbiddenPage />, handle: { title: 'No access' } },
          { path: '*', element: <NotFoundPage />, handle: { title: 'Page not found' } },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
