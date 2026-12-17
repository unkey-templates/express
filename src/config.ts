import dotenv from 'dotenv';

import { z } from './openapi/zod.js';

dotenv.config({ quiet: true });

/**
 * An unset variable and a variable set to the empty string mean the same thing here.
 * Hosts, CI, and `.env` files all hand over `KEY=` for "no value", so an empty string
 * has to fall through to the default instead of failing the whole boot.
 */
function blankAsMissing<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim().length === 0 ? undefined : value),
    schema,
  );
}

const envSchema = z.object({
  NODE_ENV: blankAsMissing(z.enum(['development', 'test', 'production']).default('development')),
  PORT: blankAsMissing(z.coerce.number().int().min(1).max(65535).default(8080)),
  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL is required'),
  DATABASE_UNPOOLED_URL: blankAsMissing(z.string().min(1).optional()),
  LOG_LEVEL: blankAsMissing(
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  ),
  CORS_ORIGIN: blankAsMissing(z.string().min(1).default('*')),
  UNKEY_REGION: blankAsMissing(z.string().min(1).default('local')),
  UNKEY_DEPLOYMENT_ID: blankAsMissing(z.string().min(1).optional()),
});

export type AppConfig = z.infer<typeof envSchema>;

let cached: AppConfig | undefined;

export function loadConfig(): AppConfig {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment: ${detail}`);
  }
  cached = parsed.data;
  return cached;
}

export function migrationDatabaseUrl(): string {
  const url = process.env.DATABASE_UNPOOLED_URL?.trim() || process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('Set DATABASE_UNPOOLED_URL or DATABASE_URL before running migrations.');
  }
  return url;
}
