import dotenv from 'dotenv';

import { z } from './openapi/zod.js';

dotenv.config({ quiet: true });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATABASE_URL: z.string().min(1),
  DATABASE_UNPOOLED_URL: z.string().min(1).optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGIN: z.string().min(1).default('*'),
  UNKEY_REGION: z.string().min(1).default('local'),
  UNKEY_DEPLOYMENT_ID: z.string().min(1).optional(),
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
  const url = process.env.DATABASE_UNPOOLED_URL || process.env.DATABASE_URL;
  if (!url) {
    throw new Error('Set DATABASE_UNPOOLED_URL or DATABASE_URL before running migrations.');
  }
  return url;
}
