// Unit tests for Argon2id password hashing (docs/architecture.md §11 "unit tests").
import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password.ts';

describe('hashPassword / verifyPassword', () => {
  it('verifies a password against its own hash', () => {
    const hash = hashPassword('correct horse battery staple');
    expect(verifyPassword('correct horse battery staple', hash)).toBe(true);
  });

  it('rejects a wrong password', () => {
    const hash = hashPassword('correct horse battery staple');
    expect(verifyPassword('wrong password', hash)).toBe(false);
  });

  it('hashes the same password differently each time (random salt)', () => {
    const first = hashPassword('correct horse battery staple');
    const second = hashPassword('correct horse battery staple');
    expect(first).not.toBe(second);
    // Both still verify, proving the salt alone caused the difference.
    expect(verifyPassword('correct horse battery staple', first)).toBe(true);
    expect(verifyPassword('correct horse battery staple', second)).toBe(true);
  });

  it('treats a malformed stored hash as a failed check, not a crash', () => {
    expect(verifyPassword('anything', 'not-a-real-hash')).toBe(false);
    expect(verifyPassword('anything', '')).toBe(false);
  });
});
