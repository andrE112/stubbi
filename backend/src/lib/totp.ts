// Time-based one-time codes (TOTP, RFC 6238), the codes an authenticator app shows
// (ADR-010). No package: an HMAC from Node's own crypto module is all it takes.
//
//   - Server and app share a secret (20 random bytes, written in Base32 for the app).
//   - Time is cut into 30-second steps: step = seconds since 1970 / 30.
//   - The code for a step is an HMAC-SHA1 of the step number, made with the secret,
//     shortened to 6 digits ("dynamic truncation", RFC 4226 §5.3).
//
// This file only uses node:crypto, so the end-to-end tests import it too, to type the
// codes a phone would show.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Steps before and after the current one that are accepted too: ±30 s of clock drift. */
const ALLOWED_DRIFT_STEPS = 1;
const SECRET_BYTES = 20;

/** Bytes as Base32 (RFC 4648, without padding): the form apps and QR codes use. */
export function base32Encode(bytes: Uint8Array): string {
  let output = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
  return output;
}

/** Base32 text back to bytes. Spaces, dashes and lower case are allowed (people type it). */
export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=-]/g, '').toUpperCase();
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    const value = BASE32_ALPHABET.indexOf(char);
    if (value === -1) throw new Error('The text is not Base32.');
    buffer = ((buffer << 5) | value) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** A new random secret, in Base32. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(SECRET_BYTES));
}

/** The 30-second step a moment falls into. */
export function stepAt(moment: Date | number): number {
  const ms = typeof moment === 'number' ? moment : moment.getTime();
  return Math.floor(ms / 1000 / TOTP_STEP_SECONDS);
}

/** The code for one step (RFC 6238 with HMAC-SHA1). `digits` is 6 except in tests. */
export function totpCode(secret: string, step: number, digits = TOTP_DIGITS): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  // The last 4 bits pick where to read 4 bytes; the top bit is dropped (RFC 4226 §5.3).
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const number = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 10 ** digits).padStart(digits, '0');
}

/**
 * The step a typed code belongs to, or null if it fits none. The current step and the
 * one before and after are tried, but never a step at or before `lastStep`: a code that
 * was accepted once (or an older one) never works again.
 */
export function matchingStep(
  secret: string,
  code: string,
  now: Date,
  lastStep: number | null,
): number | null {
  if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(code)) return null;
  const current = stepAt(now);
  for (let step = current - ALLOWED_DRIFT_STEPS; step <= current + ALLOWED_DRIFT_STEPS; step++) {
    if (lastStep !== null && step <= lastStep) continue;
    // Compared in constant time, so the answer's timing says nothing about the digits.
    if (timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code))) return step;
  }
  return null;
}

/**
 * The link an authenticator app reads from the QR code (the "Key Uri Format" every app
 * understands): otpauth://totp/Stubbi:ada@example.com?secret=…&issuer=Stubbi
 */
export function otpauthUri(secret: string, accountName: string): string {
  const label = encodeURIComponent(`Stubbi:${accountName}`);
  const params = new URLSearchParams({
    secret,
    issuer: 'Stubbi',
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
