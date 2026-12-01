import { useEffect, useState } from 'react';
import { applyPalette, loadPalette, PALETTE_STORAGE_KEY, savePalette } from './palette.ts';
import type { PaletteId } from './palette.ts';

/**
 * The colour theme for the control that changes it (the colour choice in the account
 * menu): what is chosen, and a function to choose. The same idea as useTheme.
 */
export function usePalette() {
  const [palette, setPalette] = useState<PaletteId>(loadPalette);

  useEffect(() => {
    // A choice made in another tab of the app: follow it here too.
    function handleStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== PALETTE_STORAGE_KEY) return;
      const next = loadPalette();
      setPalette(next);
      applyPalette(next);
    }
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  function choose(next: PaletteId) {
    setPalette(next);
    applyPalette(next);
    savePalette(next);
  }

  return { palette, choose };
}
