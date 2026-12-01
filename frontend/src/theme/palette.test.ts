import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyPalette, loadPalette, PALETTES, paletteStripes, savePalette } from './palette.ts';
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

  it('shows Blue Serenity until something is chosen', () => {
    expect(loadPalette()).toBe('blue-serenity');
  });

  it('remembers a theme in this browser, Legacy Lavender too, and nothing for the default', () => {
    savePalette('deep-sea');
    expect(loadPalette()).toBe('deep-sea');
    savePalette('lavender');
    expect(loadPalette()).toBe('lavender');
    savePalette('blue-serenity');
    expect(loadPalette()).toBe('blue-serenity');
    expect(localStorage.length).toBe(0);
  });

  it('ignores anything else found in storage', () => {
    localStorage.setItem('stubbi-palette', 'neon');
    expect(loadPalette()).toBe('blue-serenity');
  });

  it('still works when the browser refuses storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadPalette()).toBe('blue-serenity');
    expect(() => savePalette('deep-sea')).not.toThrow();
  });

  it('shows a theme with data-palette on <html>, and Legacy Lavender with none', () => {
    applyPalette('berry-twilight');
    expect(document.documentElement.dataset.palette).toBe('berry-twilight');
    applyPalette('blue-serenity');
    expect(document.documentElement.dataset.palette).toBe('blue-serenity');
    applyPalette('lavender');
    expect(document.documentElement.dataset.palette).toBeUndefined();
  });

  it('knows the same themes as the script that applies them before the page is drawn', () => {
    // public/theme-init.js can't import this file, so it has its own list: keep them equal.
    for (const palette of PALETTES) expect(initScript).toContain(`'${palette.id}'`);
    // And the same default.
    expect(initScript).toContain(": 'blue-serenity'");
  });

  it('draws a palette as equal stripes, one per colour', () => {
    expect(paletteStripes(['#000000', '#ffffff'])).toBe(
      'linear-gradient(90deg, #000000 0% 50%, #ffffff 50% 100%)',
    );
  });
});
