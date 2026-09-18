import { createBrowserRouter } from 'react-router';
import type { RouteObject } from 'react-router';
import { AppLayout } from './layouts/AppLayout.tsx';
import { HomePage, homeLoader } from './pages/home/HomePage.tsx';
import { NotFoundPage } from './pages/not-found/NotFoundPage.tsx';
import { ErrorPage } from './pages/error/ErrorPage.tsx';

// Exported on its own (not just wrapped in `router` below) so tests can feed
// the same route tree into createMemoryRouter instead of the real browser
// history that createBrowserRouter uses.
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppLayout />,
    errorElement: <ErrorPage />,
    children: [
      { index: true, element: <HomePage />, loader: homeLoader },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
