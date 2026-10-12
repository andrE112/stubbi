// Reads and validates the environment variables the backend needs (docs/architecture.md §5.3).
// process.env values are always strings, so Zod both checks and converts them.
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // z.coerce.number() turns the string from process.env into a number before validating it.
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z
    .string({ error: 'DATABASE_URL is required.' })
    .min(1, 'DATABASE_URL is required.'),
  // Signs the access tokens (ADR-006). A short secret would be easy to guess.
  JWT_SECRET: z
    .string({ error: 'JWT_SECRET is required.' })
    .min(32, 'JWT_SECRET must be at least 32 characters long.'),
  ACCESS_TOKEN_MINUTES: z.coerce.number().int().positive().max(60).default(10),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().positive().max(90).default(7),
  // Send cookies only over HTTPS. False for http://localhost.
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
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
    databaseUrl: result.data.DATABASE_URL,
    jwtSecret: result.data.JWT_SECRET,
    accessTokenMinutes: result.data.ACCESS_TOKEN_MINUTES,
    refreshTokenDays: result.data.REFRESH_TOKEN_DAYS,
    cookieSecure: result.data.COOKIE_SECURE,
  };
}

export const config = loadConfig();
export type Config = ReturnType<typeof loadConfig>;
