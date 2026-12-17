import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate as runMigrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

import { migrationDatabaseUrl } from '../config.js';

export function migrationsFolder(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '../../drizzle');
}

export async function migrate(): Promise<void> {
  const sql = postgres(migrationDatabaseUrl(), {
    prepare: false,
    max: 1,
    onnotice: () => undefined,
  });
  try {
    await runMigrate(drizzle(sql), { migrationsFolder: migrationsFolder() });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const entry = process.argv[1] ?? '';
if (entry.endsWith('migrate.ts') || entry.endsWith('migrate.js')) {
  migrate().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
