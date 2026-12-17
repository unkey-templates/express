import { defineConfig } from 'drizzle-kit';

const url = process.env.DATABASE_UNPOOLED_URL ?? process.env.DATABASE_URL;

if (!url) {
  throw new Error('Set DATABASE_UNPOOLED_URL or DATABASE_URL before running Drizzle Kit.');
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: { url },
});
