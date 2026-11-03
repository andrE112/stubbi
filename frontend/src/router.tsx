import { createBrowserRouter } from 'react-router';
import type { RouteObject } from 'react-router';
import type { PublicUser } from '@stubbi/shared';
import { getCachedUser } from './api/auth.ts';
import { ensureSessionLoaded } from './auth/guards.ts';
import { AppLayout } from './layouts/AppLayout.tsx';
import { HomePage, homeLoader } from './pages/home/HomePage.tsx';
import {
  ChangePasswordPage,
  changePasswordAction,
  changePasswordLoader,
} from './pages/change-password/ChangePasswordPage.tsx';
import { CategoriesPage, categoriesLoader } from './pages/admin/categories/CategoriesPage.tsx';
import { categoriesAction } from './pages/admin/categories/categoriesAction.ts';
import { UsersPage, usersLoader } from './pages/admin/users/UsersPage.tsx';
import { usersAction } from './pages/admin/users/usersAction.ts';
import { ForbiddenPage } from './pages/forbidden/ForbiddenPage.tsx';
import { LoginPage, loginAction, loginLoader } from './pages/login/LoginPage.tsx';
import { NotFoundPage } from './pages/not-found/NotFoundPage.tsx';
import { ProfilePage, profileLoader } from './pages/profile/ProfilePage.tsx';
import { ErrorPage } from './pages/error/ErrorPage.tsx';
import { PageLoader } from './components/PageLoader/PageLoader.tsx';

export type RootLoaderData = { user: PublicUser | null };

// The root route's loader: runs once, when the app first loads in the browser
// (React Router calls every matched route's loader before the first render).
// The access token only ever lives in memory (client.ts), so after a reload
// there isn't one yet — ensureSessionLoaded() asks the server whether the
// httpOnly refresh cookie is still valid, so a returning user doesn't have to
// log in again. AppLayout reads the result to show who's logged in.
export async function rootLoader(): Promise<RootLoaderData> {
  await ensureSessionLoaded();
  return { user: getCachedUser() };
}

// Exported on its own (not just wrapped in `router` below) so tests can feed
// the same route tree into createMemoryRouter instead of the real browser
// history that createBrowserRouter uses.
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
      { index: true, element: <HomePage />, loader: homeLoader },
      { path: 'login', element: <LoginPage />, loader: loginLoader, action: loginAction },
      {
        path: 'change-password',
        element: <ChangePasswordPage />,
        loader: changePasswordLoader,
        action: changePasswordAction,
      },
      // Admin only: the loaders send everybody else to /forbidden.
      { path: 'admin/users', element: <UsersPage />, loader: usersLoader, action: usersAction },
      {
        path: 'admin/categories',
        element: <CategoriesPage />,
        loader: categoriesLoader,
        action: categoriesAction,
      },
      { path: 'profile', element: <ProfilePage />, loader: profileLoader },
      { path: 'forbidden', element: <ForbiddenPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
