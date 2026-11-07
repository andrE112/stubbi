// Light and dark mode (F-20; docs/architecture.md §6 "Dark mode").
//
// The colours themselves are in styles/_tokens.scss. This file only decides which set
// shows, by putting `data-theme="light"` or `"dark"` on <html>, or nothing for "System"
// (then the CSS follows the computer's own light/dark setting).
//
// The choice is kept in this browser's localStorage, so it also applies on the login
// page, before anyone has signed in. Another browser or computer starts on "System".
// On page load, public/theme-init.js applies it before anything is drawn; it uses the
// same storage key and values, so keep the two in step.

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const STORAGE_KEY = 'stubbi-theme';

/** The theme saved in this browser, or "System" if there is none. */
export function loadTheme(): Theme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    // Storage can be switched off (e.g. some private windows): just follow the system.
    return 'system';
  }
}

/** Remembers the choice in this browser. "System" needs nothing stored. */
export function saveTheme(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Not remembered, but the page still switches.
  }
}

/** Shows the theme now: sets or removes `data-theme` on <html>, which the CSS reads. */
export function applyTheme(theme: Theme): void {
  const html = document.documentElement;
  if (theme === 'system') delete html.dataset.theme;
  else html.dataset.theme = theme;
}
