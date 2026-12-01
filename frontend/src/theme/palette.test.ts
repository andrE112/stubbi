import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyPalette, loadPalette, PALETTES, savePalette } from './palette.ts';
// The text of the early script (Vite's `?raw` gives a file's content as a string).
import initScript from '../../public/theme-init.js?raw';

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.palette;
  vi.restoreAllMocks();
});

describe('the colour theme', () => {
  it('offers the seven themes in the order the author chose', () => {
    expect(PALETTES.map((palette) => palette.name)).toEqual([
      'Blue Serenity',
      'Berry Twilight',
      'Cool Coastal Vibes',
      'Dusk Harbor',
      'Deep Sea',
      'Legacy Lavender',
      'Vintage Vibes',
    ]);
  });

  it("keeps the app's own colours until something is chosen", () => {
    expect(loadPalette()).toBe('lavender');
  });

  it('remembers a theme in this browser, and forgets it for Legacy Lavender', () => {
    savePalette('deep-sea');
    expect(loadPalette()).toBe('deep-sea');
    savePalette('lavender');
    expect(loadPalette()).toBe('lavender');
    expect(localStorage.length).toBe(0);
  });

  it('ignores anything else found in storage', () => {
    localStorage.setItem('stubbi-palette', 'neon');
    expect(loadPalette()).toBe('lavender');
  });

  it('still works when the browser refuses storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadPalette()).toBe('lavender');
    expect(() => savePalette('deep-sea')).not.toThrow();
  });

  it('shows a theme with data-palette on <html>, and Legacy Lavender with none', () => {
    applyPalette('berry-twilight');
    expect(document.documentElement.dataset.palette).toBe('berry-twilight');
    applyPalette('lavender');
    expect(document.documentElement.dataset.palette).toBeUndefined();
  });

  it('knows the same themes as the script that applies them before the page is drawn', () => {
    // public/theme-init.js can't import this file, so it has its own list: keep them equal.
    for (const palette of PALETTES) {
      if (palette.id === 'lavender') continue;
      expect(initScript).toContain(`'${palette.id}'`);
    }
  });
});
