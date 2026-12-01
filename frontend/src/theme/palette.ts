// Colour themes (F-26; docs/architecture.md §6 "Colour themes").
//
// The colours themselves are in styles/_palettes.scss. This file only decides which set
// shows, by putting `data-palette="<id>"` on <html>, or nothing for Legacy Lavender (the
// app's own colours, the default). It works alongside light and dark mode (theme.ts):
// every colour theme has a light and a dark set.
//
// Like light and dark, the choice is kept in this browser's localStorage, so it also
// applies on the login page. On page load, public/theme-init.js applies it before anything
// is drawn; it uses the same storage key and ids, so keep the two in step.

/** The colour themes in the order the picker shows them, with three swatch colours each. */
export const PALETTES = [
  { id: 'blue-serenity', name: 'Blue Serenity', swatch: ['#2f55d4', '#abc4ff', '#e2eafc'] },
  { id: 'berry-twilight', name: 'Berry Twilight', swatch: ['#52366f', '#c23e73', '#ede9f1'] },
  {
    id: 'cool-coastal-vibes',
    name: 'Cool Coastal Vibes',
    swatch: ['#2b2d42', '#c00325', '#e6ebee'],
  },
  { id: 'dusk-harbor', name: 'Dusk Harbor', swatch: ['#555273', '#cf2f48', '#e2eff1'] },
  { id: 'deep-sea', name: 'Deep Sea', swatch: ['#1b263b', '#415a77', '#e0e1dd'] },
  { id: 'lavender', name: 'Legacy Lavender', swatch: ['#4f46e5', '#7c3aed', '#e6e6f2'] },
  { id: 'vintage-vibes', name: 'Vintage Vibes', swatch: ['#161b33', '#474973', '#f1dac4'] },
] as const;

/** One of the ids above, e.g. 'deep-sea'. */
export type PaletteId = (typeof PALETTES)[number]['id'];

/** The app's own colours: nothing stored, no attribute on <html>. */
export const DEFAULT_PALETTE: PaletteId = 'lavender';

export const PALETTE_STORAGE_KEY = 'stubbi-palette';

function isPaletteId(value: string | null): value is PaletteId {
  return PALETTES.some((palette) => palette.id === value);
}

/** The colour theme saved in this browser, or Legacy Lavender if there is none. */
export function loadPalette(): PaletteId {
  try {
    const saved = localStorage.getItem(PALETTE_STORAGE_KEY);
    return isPaletteId(saved) ? saved : DEFAULT_PALETTE;
  } catch {
    // Storage can be switched off (e.g. some private windows): the app's own colours.
    return DEFAULT_PALETTE;
  }
}

/** Remembers the choice in this browser. Legacy Lavender needs nothing stored. */
export function savePalette(palette: PaletteId): void {
  try {
    if (palette === DEFAULT_PALETTE) localStorage.removeItem(PALETTE_STORAGE_KEY);
    else localStorage.setItem(PALETTE_STORAGE_KEY, palette);
  } catch {
    // Not remembered, but the page still changes.
  }
}

/** Shows the colour theme now: sets or removes `data-palette` on <html>, which the CSS reads. */
export function applyPalette(palette: PaletteId): void {
  const html = document.documentElement;
  if (palette === DEFAULT_PALETTE) delete html.dataset.palette;
  else html.dataset.palette = palette;
}
