// Reads and validates the environment variables the backend needs (docs/architecture.md §5.3).
// process.env values are always strings, so Zod both checks and converts them.
import path from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // z.coerce.number() turns the string from process.env into a number before validating it.
  PORT: z.coerce.number().int().positive().default(3000),
  // The network address the backend listens on. 127.0.0.1 means "this computer only":
  // nobody else on the network can reach it, even though development uses the public
  // example secrets from .env.example. The Docker demo sets 0.0.0.0, so the nginx
  // container can reach it inside Docker's own network (the port isn't published).
  HOST: z.string().min(1, 'HOST must not be empty.').default('127.0.0.1'),
  DATABASE_URL: z
    .string({ error: 'DATABASE_URL is required.' })
    .min(1, 'DATABASE_URL is required.'),
  // Signs the access tokens (ADR-006). A short secret would be easy to guess.
  JWT_SECRET: z
    .string({ error: 'JWT_SECRET is required.' })
    .min(32, 'JWT_SECRET must be at least 32 characters long.'),
  // Encrypts the two-factor secrets in the database (ADR-010): 32 random bytes written as
  // 64 hexadecimal characters. Losing or changing it makes every stored secret unreadable,
  // so it belongs in the same backup as the database.
  TOTP_ENCRYPTION_KEY: z
    .string({ error: 'TOTP_ENCRYPTION_KEY is required.' })
    .regex(
      /^[0-9a-fA-F]{64}$/,
      'TOTP_ENCRYPTION_KEY must be 64 hexadecimal characters (32 bytes).',
    ),
  // The address the browser uses. Requests to /api/auth must come from it (CSRF check).
  // In development that is the Vite dev server, in the demo the nginx container.
  APP_ORIGIN: z
    .url('APP_ORIGIN must be a full URL, e.g. http://localhost:5173.')
    .default('http://localhost:5173'),
  // Failed logins allowed per 15 minutes, per IP address and per email (a successful
  // login doesn't count). The end-to-end tests raise it, because they sign in many times
  // from one address.
  LOGIN_RATE_LIMIT: z.coerce.number().int().positive().max(1000).default(10),
  ACCESS_TOKEN_MINUTES: z.coerce.number().int().positive().max(60).default(10),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().positive().max(90).default(7),
  // Send cookies only over HTTPS. False for http://localhost.
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  // The folder uploaded files are stored in (F-13). A relative path is taken from the folder
  // the backend is started in, so the default ends up as backend/uploads.
  UPLOAD_DIR: z.string().min(1, 'UPLOAD_DIR must not be empty.').default('uploads'),
  // Where notification emails are handed over (F-15). In development and the demo that is
  // Mailpit, which shows every email in a web page instead of delivering it. Without
  // SMTP_HOST no emails are sent at all, and everything else works as usual.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().max(65535).default(1025),
  // The sender shown in the email, e.g. "Stubbi <stubbi@example.com>".
  MAIL_FROM: z.string().min(1, 'MAIL_FROM must not be empty.').default('Stubbi <stubbi@localhost>'),
});

function loadConfig() {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    // Turn Zod's issues into one plain-English message, one problem per line.
    const problems = result.error.issues
      .map((issue) => `- ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }

  return {
    nodeEnv: result.data.NODE_ENV,
    port: result.data.PORT,
    host: result.data.HOST,
    databaseUrl: result.data.DATABASE_URL,
    jwtSecret: result.data.JWT_SECRET,
    totpEncryptionKey: result.data.TOTP_ENCRYPTION_KEY,
    appOrigin: result.data.APP_ORIGIN,
    loginRateLimit: result.data.LOGIN_RATE_LIMIT,
    accessTokenMinutes: result.data.ACCESS_TOKEN_MINUTES,
    refreshTokenDays: result.data.REFRESH_TOKEN_DAYS,
    cookieSecure: result.data.COOKIE_SECURE,
    // path.resolve turns a relative folder into a full path, so it never depends on
    // which folder a later piece of code happens to run in.
    uploadDir: path.resolve(result.data.UPLOAD_DIR),
    // An empty SMTP_HOST= line in .env counts as "not set".
    smtpHost: result.data.SMTP_HOST || undefined,
    smtpPort: result.data.SMTP_PORT,
    mailFrom: result.data.MAIL_FROM,
  };
}

export const config = loadConfig();
export type Config = ReturnType<typeof loadConfig>;
