import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, loadTheme, saveTheme, shownTheme } from './theme.ts';

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.restoreAllMocks();
});

describe('the theme', () => {
  it('follows the system until something is chosen', () => {
    expect(loadTheme()).toBe('system');
  });

  it('remembers Light or Dark in this browser, and forgets it for System', () => {
    saveTheme('dark');
    expect(loadTheme()).toBe('dark');
    saveTheme('light');
    expect(loadTheme()).toBe('light');
    saveTheme('system');
    expect(loadTheme()).toBe('system');
    expect(localStorage.length).toBe(0);
  });

  it('ignores anything else found in storage', () => {
    localStorage.setItem('stubbi-theme', 'purple');
    expect(loadTheme()).toBe('system');
  });

  it('still works when the browser refuses storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadTheme()).toBe('system');
    expect(() => saveTheme('dark')).not.toThrow();
  });

  it('knows which theme is on screen: the choice, or else what the computer is set to', () => {
    expect(shownTheme('dark')).toBe('dark');
    expect(shownTheme('light')).toBe('light');
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(shownTheme('system')).toBe('dark');
    expect(shownTheme('light')).toBe('light');
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(shownTheme('system')).toBe('light');
    vi.unstubAllGlobals();
  });

  it('puts the choice on <html> for the CSS, and nothing for System', () => {
    applyTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    applyTheme('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    applyTheme('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });
});
