import { useEffect, useState } from 'react';
import {
  applyTheme,
  loadTheme,
  saveTheme,
  shownTheme,
  STORAGE_KEY,
  watchSystemTheme,
} from '../../theme/theme.ts';
import type { Theme } from '../../theme/theme.ts';
import styles from './ThemeSwitch.module.scss';

// The sun/moon button in the header (F-20). It shows what a click switches to: a moon in
// the light theme, a sun in the dark one. Until it is first clicked, the page follows the
// computer's light/dark setting; after that, the choice is remembered in this browser
// (theme/theme.ts). public/theme-init.js already applied a saved choice before the page
// was drawn, so this only reads it.
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  // Bumped when the computer switches theme, only to draw the button again (see below).
  const [, setSystemChanges] = useState(0);
  const shown = shownTheme(theme);

  useEffect(() => {
    // A choice made in another tab of the app: follow it here too. The browser fires the
    // `storage` event in every other tab when localStorage changes.
    function handleStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== STORAGE_KEY) return;
      const next = loadTheme();
      setTheme(next);
      applyTheme(next);
    }
    window.addEventListener('storage', handleStorage);
    // While following the computer, its switch changes the page by itself (CSS); the
    // button only has to draw the other icon.
    const stopWatching = watchSystemTheme(() => setSystemChanges((count) => count + 1));
    return () => {
      window.removeEventListener('storage', handleStorage);
      stopWatching();
    };
  }, []);

  function toggle() {
    const next = shown === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyTheme(next);
    saveTheme(next);
  }

  const label = shown === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    // The label names what a click does, for screen readers and as a tooltip.
    <button
      type="button"
      className={styles.button}
      onClick={toggle}
      aria-label={label}
      title={label}
    >
      {shown === 'dark' ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}

// Small line icons drawn with SVG, in the text colour (`currentColor`). aria-hidden: the
// button's label already says what it does.
function SunIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}
