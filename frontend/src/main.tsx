import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import './styles/global.scss';
import { router } from './router.tsx';
import { applyTheme, loadTheme } from './theme/theme.ts';

// The theme saved in this browser (Light or Dark), set before React draws anything, so
// the page doesn't first show in the other theme. "System" needs nothing: the CSS follows
// the computer's setting by itself.
applyTheme(loadTheme());

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in index.html.');
}

createRoot(rootElement).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
