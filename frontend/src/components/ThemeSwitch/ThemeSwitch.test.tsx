import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeSwitch } from './ThemeSwitch.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('ThemeSwitch', () => {
  it('starts on System, then switches the page and remembers the choice', () => {
    render(<ThemeSwitch />);
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Theme' });
    expect(select.value).toBe('system');

    fireEvent.change(select, { target: { value: 'dark' } });
    expect(select.value).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('stubbi-theme')).toBe('dark');

    fireEvent.change(select, { target: { value: 'system' } });
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem('stubbi-theme')).toBeNull();
  });

  it('follows a choice made in another tab', () => {
    render(<ThemeSwitch />);
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Theme' });

    // What the browser does when another tab saves Dark.
    localStorage.setItem('stubbi-theme', 'dark');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'stubbi-theme', newValue: 'dark' }));
    });

    expect(select.value).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('shows the theme saved earlier', () => {
    localStorage.setItem('stubbi-theme', 'light');
    render(<ThemeSwitch />);
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Theme' }).value).toBe('light');
  });
});
