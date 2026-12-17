import { sql } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { decodeCursor, encodeCursor } from '../src/db/pagination.js';

const app = createApp();

const auth = {
  'X-Unkey-Principal': JSON.stringify({
    version: 'v1',
    subject: 'user_123',
    type: 'API_KEY',
    source: { key: { keyId: 'key_test', keySpaceId: 'ks_test', permissions: ['tasks.read', 'tasks.write'] } },
  }),
};

async function pageThrough(path: string, limit: number): Promise<string[]> {
  const names: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const response = await request(app)
      .get(path)
      .query({ limit, ...(cursor ? { cursor } : {}) })
      .set(auth)
      .expect(200);
    names.push(...(response.body.data as { name: string }[]).map((row) => row.name));
    expect(response.body.hasMore).toBe(Boolean(response.body.nextCursor));
    cursor = (response.body.nextCursor as string | null) ?? undefined;
    if (!cursor) return names;
  }
  throw new Error('pagination did not terminate');
}

describe('cursor pagination', () => {
  it('round-trips a cursor', () => {
    const createdAt = new Date('2026-12-17T16:00:00.123Z');
    const id = '11111111-1111-4111-8111-111111111111';
    expect(decodeCursor(encodeCursor({ createdAt, id }))).toEqual({ createdAt, id });
  });

  it('reaches every row when timestamps land inside one millisecond', async () => {
    // Postgres `now()` has microsecond resolution while a cursor can only carry
    // milliseconds, so the columns are declared `timestamptz(3)`. Writing
    // microseconds here proves the column rounds them away instead of hiding rows
    // behind a cursor that can never match them.
    await db.execute(sql`
      insert into projects (name, created_at, updated_at)
      select 'p' || g,
             timestamptz '2026-01-01 00:00:00.500000+00' + (g * interval '100 microseconds'),
             timestamptz '2026-01-01 00:00:00.500000+00'
      from generate_series(0, 6) g
    `);

    const names = await pageThrough('/v1/projects', 2);
    expect(new Set(names).size).toBe(7);
    expect([...names].sort()).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
  });

  it('pages newest first and never repeats a row', async () => {
    await db.execute(sql`
      insert into projects (name, created_at, updated_at)
      select 'p' || g,
             timestamptz '2026-01-01 00:00:00+00' + (g * interval '1 second'),
             timestamptz '2026-01-01 00:00:00+00'
      from generate_series(0, 4) g
    `);

    expect(await pageThrough('/v1/projects', 2)).toEqual(['p4', 'p3', 'p2', 'p1', 'p0']);
  });

  it('keeps a filter applied across pages', async () => {
    await db.execute(sql`
      insert into projects (name, status, created_at, updated_at)
      select 'p' || g,
             (case when g % 2 = 0 then 'active' else 'archived' end)::project_status,
             timestamptz '2026-01-01 00:00:00+00' + (g * interval '1 second'),
             timestamptz '2026-01-01 00:00:00+00'
      from generate_series(0, 5) g
    `);

    const response = await request(app)
      .get('/v1/projects')
      .query({ limit: 2, status: 'archived' })
      .set(auth)
      .expect(200);
    const next = await request(app)
      .get('/v1/projects')
      .query({ limit: 2, status: 'archived', cursor: response.body.nextCursor })
      .set(auth)
      .expect(200);

    const names = [
      ...(response.body.data as { name: string }[]),
      ...(next.body.data as { name: string }[]),
    ].map((row) => row.name);
    expect(names).toEqual(['p5', 'p3', 'p1']);
  });
});
