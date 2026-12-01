// Colour themes (F-26; docs/architecture.md §6 "Colour themes").
//
// The colours themselves are in styles/_palettes.scss. This file only decides which set
// shows, by putting `data-palette="<id>"` on <html>, or nothing for Legacy Lavender (the
// app's own colours in _tokens.scss). Blue Serenity is the default. It works alongside
// light and dark mode (theme.ts): every colour theme has a light and a dark set.
//
// Like light and dark, the choice is kept in this browser's localStorage, so it also
// applies on the login page. On page load, public/theme-init.js applies it before anything
// is drawn; it uses the same storage key and ids, so keep the two in step.

/**
 * The colour themes in the order the picker shows them, each with its whole palette (the
 * colours it was chosen from, darkest or strongest first), which the picker draws as
 * stripes.
 */
export const PALETTES = [
  {
    id: 'blue-serenity',
    name: 'Blue Serenity',
    // Its own palette is all pastels; the deeper blue its buttons use comes first.
    colours: ['#2f55d4', '#abc4ff', '#c1d3fe', '#d7e3fc', '#edf2fb'],
  },
  {
    id: 'berry-twilight',
    name: 'Berry Twilight',
    colours: ['#1d356d', '#52366f', '#86396e', '#c23e73'],
  },
  {
    id: 'cool-coastal-vibes',
    name: 'Cool Coastal Vibes',
    colours: ['#2b2d42', '#8d99ae', '#edf2f4', '#ef233c', '#d90429'],
  },
  {
    id: 'dusk-harbor',
    name: 'Dusk Harbor',
    colours: ['#e2eff1', '#65799b', '#555273', '#e23e57'],
  },
  {
    id: 'deep-sea',
    name: 'Deep Sea',
    colours: ['#0d1b2a', '#1b263b', '#415a77', '#778da9', '#e0e1dd'],
  },
  {
    id: 'lavender',
    name: 'Legacy Lavender',
    colours: ['#4f46e5', '#7c3aed', '#a5a6fb', '#eef0ff', '#e6e6f2'],
  },
  {
    id: 'vintage-vibes',
    name: 'Vintage Vibes',
    colours: ['#0d0c1d', '#161b33', '#474973', '#a69cac', '#f1dac4'],
  },
] as const;

/** One of the ids above, e.g. 'deep-sea'. */
export type PaletteId = (typeof PALETTES)[number]['id'];

/**
 * What everyone sees until they choose (the author's choice, 2026-12-01): Blue Serenity.
 * Nothing is stored for it.
 */
export const DEFAULT_PALETTE: PaletteId = 'blue-serenity';

/** Legacy Lavender is the app's own colours from _tokens.scss: no attribute on <html>. */
const OWN_COLOURS: PaletteId = 'lavender';

/** The palette as CSS stripes, one per colour, for a swatch. */
export function paletteStripes(colours: readonly string[]): string {
  const width = 100 / colours.length;
  const stops = colours.map(
    (colour, index) => `${colour} ${index * width}% ${(index + 1) * width}%`,
  );
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

export const PALETTE_STORAGE_KEY = 'stubbi-palette';

function isPaletteId(value: string | null): value is PaletteId {
  return PALETTES.some((palette) => palette.id === value);
}

/** The colour theme saved in this browser, or the default (Blue Serenity) if there is none. */
export function loadPalette(): PaletteId {
  try {
    const saved = localStorage.getItem(PALETTE_STORAGE_KEY);
    return isPaletteId(saved) ? saved : DEFAULT_PALETTE;
  } catch {
    // Storage can be switched off (e.g. some private windows): the default.
    return DEFAULT_PALETTE;
  }
}

/** Remembers the choice in this browser. The default needs nothing stored. */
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
  if (palette === OWN_COLOURS) delete html.dataset.palette;
  else html.dataset.palette = palette;
}
