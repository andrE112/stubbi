// Dark mode (F-20) and colour themes (F-26): applies what is saved in this browser before
// the page is drawn.
//
// index.html loads this as a plain (not module) script in <head>. A plain script runs at
// once, before the browser paints anything; the app's own code (main.tsx) runs later, so
// setting the theme there would show the other theme for a moment on every page load.
// It is a separate file, not inline in index.html, because the security headers only
// allow scripts from the site's own files.
//
// Keep in step with frontend/src/theme/theme.ts and palette.ts (same storage keys and
// values).

/* global localStorage, document -- tells ESLint this plain file runs in the browser */
try {
  const saved = localStorage.getItem('stubbi-theme');
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
  // The colour theme (F-26): the saved one, otherwise the default, Blue Serenity. Legacy
  // Lavender is the app's own colours and needs no attribute.
  const savedPalette = localStorage.getItem('stubbi-palette');
  const palettes = [
    'blue-serenity',
    'berry-twilight',
    'cool-coastal-vibes',
    'dusk-harbor',
    'deep-sea',
    'lavender',
    'vintage-vibes',
  ];
  const palette = palettes.includes(savedPalette) ? savedPalette : 'blue-serenity';
  if (palette !== 'lavender') document.documentElement.dataset.palette = palette;
} catch {
  // Storage blocked: nothing saved, so the page follows the computer's setting and shows
  // the default colours.
  document.documentElement.dataset.palette = 'blue-serenity';
}
