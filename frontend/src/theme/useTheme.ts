import { useEffect, useState } from 'react';
import {
  applyTheme,
  loadTheme,
  saveTheme,
  shownTheme,
  STORAGE_KEY,
  watchSystemTheme,
} from './theme.ts';
import type { Theme } from './theme.ts';

/**
 * The theme for a control that changes it (the sun/moon button before login, the theme
 * choice in the account menu): what is chosen, what shows, and a function to choose.
 *
 * A custom hook (a function whose name starts with `use` and that calls React's hooks) is
 * React's way to share this between the two controls instead of writing it twice.
 */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  // Bumped when the computer switches theme, only to draw the control again (see below).
  const [, setSystemChanges] = useState(0);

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
    // control only has to draw itself again (the sun/moon shows the other icon).
    const stopWatching = watchSystemTheme(() => setSystemChanges((count) => count + 1));
    return () => {
      window.removeEventListener('storage', handleStorage);
      stopWatching();
    };
  }, []);

  function choose(next: Theme) {
    setTheme(next);
    applyTheme(next);
    saveTheme(next);
  }

  return { theme, shown: shownTheme(theme), choose };
}
