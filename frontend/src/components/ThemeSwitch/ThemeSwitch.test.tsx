import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeSwitch } from './ThemeSwitch.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.unstubAllGlobals();
});

// Pretends the computer is set to dark (or light), as window.matchMedia reports it.
function stubSystemDark(dark: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: dark,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe('ThemeSwitch', () => {
  it('offers dark in the light theme, then light, flipping the page and remembering it', () => {
    render(<ThemeSwitch />);

    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('stubbi-theme')).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('stubbi-theme')).toBe('light');
  });

  it('follows the computer until clicked: offers light when it is set to dark', () => {
    stubSystemDark(true);
    render(<ThemeSwitch />);

    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeTruthy();
    // Nothing chosen yet, so nothing is stored or set on the page.
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem('stubbi-theme')).toBeNull();
  });

  it('shows the theme saved earlier, whatever the computer is set to', () => {
    stubSystemDark(true);
    localStorage.setItem('stubbi-theme', 'light');
    render(<ThemeSwitch />);
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeTruthy();
  });

  it('follows a choice made in another tab', () => {
    render(<ThemeSwitch />);

    // What the browser does when another tab saves Dark.
    localStorage.setItem('stubbi-theme', 'dark');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'stubbi-theme', newValue: 'dark' }));
    });

    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
