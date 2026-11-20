// The TOTP functions (ADR-010), checked against the test values of the standard itself.
import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  matchingStep,
  otpauthUri,
  stepAt,
  totpCode,
} from './totp.ts';
import { decryptSecret, encryptSecret } from './secret-box.ts';

// RFC 6238, appendix B: the SHA-1 secret is the ASCII text "12345678901234567890", the
// codes have 8 digits, and the moments are seconds since 1970.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890', 'ascii'));
const RFC_VALUES: [number, string][] = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

describe('totpCode', () => {
  it('matches the test values of RFC 6238', () => {
    for (const [seconds, expected] of RFC_VALUES) {
      expect(totpCode(RFC_SECRET, stepAt(seconds * 1000), 8)).toBe(expected);
    }
  });

  it('makes 6-digit codes by default, with leading zeros kept', () => {
    // The 6-digit code is the last 6 digits of the 8-digit one.
    expect(totpCode(RFC_SECRET, stepAt(1111111109 * 1000))).toBe('081804');
  });
});

describe('Base32', () => {
  it('turns bytes into text and back, ignoring spaces, dashes and case', () => {
    const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 42]);
    const text = base32Encode(bytes);
    expect(text).toMatch(/^[A-Z2-7]+$/);
    expect(base32Decode(text)).toEqual(bytes);
    expect(base32Decode(text.toLowerCase().replace(/(.{4})/g, '$1 '))).toEqual(bytes);
    expect(() => base32Decode('NOT-BASE32-1')).toThrow();
  });

  it('gives every new secret 20 random bytes (32 characters)', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
    expect(generateTotpSecret()).not.toBe(secret);
  });
});

describe('matchingStep', () => {
  const secret = generateTotpSecret();
  const now = new Date('2026-11-20T10:00:15Z');
  const step = stepAt(now);

  it('accepts the current code and the one before and after (30 s of drift)', () => {
    expect(matchingStep(secret, totpCode(secret, step), now, null)).toBe(step);
    expect(matchingStep(secret, totpCode(secret, step - 1), now, null)).toBe(step - 1);
    expect(matchingStep(secret, totpCode(secret, step + 1), now, null)).toBe(step + 1);
    expect(matchingStep(secret, totpCode(secret, step - 2), now, null)).toBeNull();
    expect(matchingStep(secret, totpCode(secret, step + 2), now, null)).toBeNull();
  });

  it('never accepts a code of a step that was used already, or an older one', () => {
    expect(matchingStep(secret, totpCode(secret, step), now, step)).toBeNull();
    expect(matchingStep(secret, totpCode(secret, step - 1), now, step - 1)).toBeNull();
    // The next step is still fine.
    expect(matchingStep(secret, totpCode(secret, step + 1), now, step)).toBe(step + 1);
  });

  it('refuses anything but 6 digits', () => {
    expect(matchingStep(secret, '12345', now, null)).toBeNull();
    expect(matchingStep(secret, 'abcdef', now, null)).toBeNull();
  });
});

describe('otpauthUri', () => {
  it('is the link the authenticator apps read from the QR code', () => {
    expect(otpauthUri('JBSWY3DPEHPK3PXP', 'ada@example.com')).toBe(
      'otpauth://totp/Stubbi%3Aada%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Stubbi' +
        '&algorithm=SHA1&digits=6&period=30',
    );
  });
});

describe('the encrypted secret', () => {
  it('comes back as it went in, and looks different every time it is stored', () => {
    const first = encryptSecret('JBSWY3DPEHPK3PXP');
    const second = encryptSecret('JBSWY3DPEHPK3PXP');
    expect(first).not.toBe(second);
    expect(first).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(first)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('is refused when the stored text was changed', () => {
    const [version, iv, tag, data] = encryptSecret('JBSWY3DPEHPK3PXP').split('.');
    const changed = data!.startsWith('A') ? `B${data!.slice(1)}` : `A${data!.slice(1)}`;
    expect(() => decryptSecret([version, iv, tag, changed].join('.'))).toThrow();
    expect(() => decryptSecret('not a stored secret')).toThrow();
  });
});
