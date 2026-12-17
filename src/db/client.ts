import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { loadConfig } from '../config.js';
import * as schema from './schema.js';

const config = loadConfig();

/**
 * Runtime pool. `prepare: false` keeps the client compatible with PgBouncer
 * transaction pooling, which is what PlanetScale Postgres serves on DATABASE_URL.
 */
export const sqlClient = postgres(config.DATABASE_URL, {
  prepare: false,
  max: config.NODE_ENV === 'test' ? 5 : 10,
  idle_timeout: 20,
  connect_timeout: 10,
});

export const db = drizzle(sqlClient, { schema });

export async function closeDb(): Promise<void> {
  await sqlClient.end({ timeout: 5 });
}
