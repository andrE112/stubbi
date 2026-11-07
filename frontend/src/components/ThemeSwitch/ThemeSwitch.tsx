import { useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';
import { applyTheme, loadTheme, saveTheme, STORAGE_KEY, THEMES } from '../../theme/theme.ts';
import type { Theme } from '../../theme/theme.ts';
import styles from './ThemeSwitch.module.scss';

const LABELS: Record<Theme, string> = {
  system: 'System theme',
  light: 'Light theme',
  dark: 'Dark theme',
};

// The theme choice in the header (F-20): System (follow the computer), Light or Dark.
// It switches the page at once and remembers the choice in this browser (theme/theme.ts).
// public/theme-init.js already applied the saved theme before the page was drawn, so this
// only reads it.
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(loadTheme);

  // A choice made in another tab of the app: follow it here too. The browser fires the
  // `storage` event in every other tab when localStorage changes.
  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== STORAGE_KEY) return;
      const next = loadTheme();
      setTheme(next);
      applyTheme(next);
    }
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  function handleChange(event: ChangeEvent<HTMLSelectElement>) {
    const next = THEMES.find((candidate) => candidate === event.target.value) ?? 'system';
    setTheme(next);
    applyTheme(next);
    saveTheme(next);
  }

  return (
    <>
      {/* The label is for screen readers; the options name the theme themselves. */}
      <label htmlFor="theme-switch" className={styles.label}>
        Theme
      </label>
      <select id="theme-switch" className={styles.select} value={theme} onChange={handleChange}>
        {THEMES.map((option) => (
          <option key={option} value={option}>
            {LABELS[option]}
          </option>
        ))}
      </select>
    </>
  );
}
