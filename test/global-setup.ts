export default async function setup(): Promise<void> {
  process.env.NODE_ENV ??= 'test';
  process.env.LOG_LEVEL ??= 'silent';
  process.env.DATABASE_URL ??= 'postgres://postgres:postgres@127.0.0.1:5432/projects';
  process.env.DATABASE_UNPOOLED_URL ??= process.env.DATABASE_URL;

  const { migrate } = await import('../src/db/migrate.js');
  await migrate();
}
