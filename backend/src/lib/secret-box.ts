// Encrypts the two-factor secrets before they are stored (ADR-010), so a copy of the
// database alone can't make login codes. AES-256-GCM from Node's crypto module: it hides
// the secret and also notices any change to the stored text (the "auth tag").
//
// Stored as "v1.<iv>.<tag>.<ciphertext>", each part in base64url. The "v1" leaves room
// for a different scheme later. The key is TOTP_ENCRYPTION_KEY (config.ts).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from '../config.ts';

const ALGORITHM = 'aes-256-gcm';
const key = Buffer.from(config.totpEncryptionKey, 'hex');

export function encryptSecret(plain: string): string {
  // A new random IV (12 bytes, as GCM expects) every time: the same secret never looks
  // the same twice.
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv, tag, data]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join('.');
}

/** Throws if the text was changed or was encrypted with another key. */
export function decryptSecret(stored: string): string {
  const [version, iv, tag, data] = stored.split('.');
  if (version !== 'v1' || !iv || !tag || data === undefined) {
    throw new Error('The stored secret has an unknown format.');
  }
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
