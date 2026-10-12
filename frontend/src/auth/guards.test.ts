import { describe, expect, it } from 'vitest';
import { safeRedirectTarget } from './guards.ts';

// A crafted login link must not be able to send someone to another site after they
// signed in here (a copy of the login page would be a convincing place to ask for
// the password again).
describe('safeRedirectTarget', () => {
  it('keeps a path on this site, including its query', () => {
    expect(safeRedirectTarget('/tickets?status=NEW')).toBe('/tickets?status=NEW');
  });

  it('falls back to the home page when there is no target', () => {
    expect(safeRedirectTarget(null)).toBe('/');
    expect(safeRedirectTarget('')).toBe('/');
  });

  it('refuses addresses that lead to another site', () => {
    expect(safeRedirectTarget('//evil.example/login')).toBe('/');
    expect(safeRedirectTarget('/\\evil.example/login')).toBe('/');
    expect(safeRedirectTarget('https://evil.example/login')).toBe('/');
    expect(safeRedirectTarget('javascript:alert(1)')).toBe('/');
  });
});
