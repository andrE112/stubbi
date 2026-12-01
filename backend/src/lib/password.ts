// Password hashing with Argon2id, built into Node.js 24 (ADR-006, ADR-002).
// Parameters follow the OWASP Password Storage Cheat Sheet: 19 MiB of memory,
// 2 passes, 1 thread. Hashing one password takes roughly 20 ms.
import { argon2Sync, randomBytes, timingSafeEqual } from 'node:crypto';

const ALGORITHM = 'argon2id';
const MEMORY_KIB = 19456;
const PASSES = 2;
const PARALLELISM = 1;
const TAG_LENGTH = 32;
const SALT_LENGTH = 16;

/**
 * The stored string keeps the parameters next to the hash, in the same layout the
 * Argon2 tools use:
 *   $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>
 * That way old passwords can still be checked after the parameters are raised.
 */
function encode(salt: Buffer, hash: Buffer): string {
  const parameters = `m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}`;
  return `$${ALGORITHM}$v=19$${parameters}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

type StoredHash = {
  memory: number;
  passes: number;
  parallelism: number;
  salt: Buffer;
  hash: Buffer;
};

function decode(stored: string): StoredHash | null {
  // Fields: ['', 'argon2id', 'v=19', 'm=...,t=...,p=...', salt, hash]
  const fields = stored.split('$');
  if (fields.length !== 6 || fields[1] !== ALGORITHM) return null;

  const parameters = new Map(
    fields[3]!.split(',').map((pair) => {
      const [key, value] = pair.split('=');
      return [key, Number(value)] as const;
    }),
  );
  const memory = parameters.get('m');
  const passes = parameters.get('t');
  const parallelism = parameters.get('p');
  if (!memory || !passes || !parallelism) return null;

  return {
    memory,
    passes,
    parallelism,
    salt: Buffer.from(fields[4]!, 'base64url'),
    hash: Buffer.from(fields[5]!, 'base64url'),
  };
}

/** Hashes a password for storage. Each call uses a new random salt. */
export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_LENGTH);
  const hash = argon2Sync(ALGORITHM, {
    message: Buffer.from(password, 'utf8'),
    nonce: salt,
    memory: MEMORY_KIB,
    passes: PASSES,
    parallelism: PARALLELISM,
    tagLength: TAG_LENGTH,
  });

  return encode(salt, Buffer.from(hash));
}

/**
 * Checks a password against a stored hash. The comparison is timing-safe, so an
 * attacker learns nothing from how long it takes.
 */
export function verifyPassword(password: string, stored: string): boolean {
  const parsed = decode(stored);
  if (!parsed) return false;

  const hash = Buffer.from(
    argon2Sync(ALGORITHM, {
      message: Buffer.from(password, 'utf8'),
      nonce: parsed.salt,
      memory: parsed.memory,
      passes: parsed.passes,
      parallelism: parsed.parallelism,
      tagLength: parsed.hash.length,
    }),
  );

  return hash.length === parsed.hash.length && timingSafeEqual(hash, parsed.hash);
}

/**
 * Hashing a throwaway password, used when no account matches the email. It makes a
 * failed login take about as long as a successful one, so the response time doesn't
 * reveal which email addresses exist.
 */
export function hashDummyPassword(): void {
  hashPassword('stubbi-dummy-password');
}

// Characters a temporary password is built from. Look-alikes (0/O, 1/l/I) are left
// out, because an admin usually reads this password out or copies it by hand.
/**
 * A password hash nobody can log in with (ADR-012): the hash of 32 random bytes that are
 * thrown away at once. For a new account until its owner chooses a password with the
 * emailed link, and after an admin's reset, so the old password stops working at once.
 */
export function unusablePasswordHash(): string {
  return hashPassword(randomBytes(32).toString('base64url'));
}
