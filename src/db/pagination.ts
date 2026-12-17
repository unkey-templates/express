import { and, eq, lt, or, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

import { badRequest } from '../http/errors.js';
import { z } from '../openapi/zod.js';

const cursorId = z.uuid();

export type PageCursor = {
  createdAt: Date;
  id: string;
};

export function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(JSON.stringify({ t: row.createdAt.toISOString(), id: row.id }), 'utf8').toString(
    'base64url',
  );
}

export function decodeCursor(value: string): PageCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    throw badRequest('Invalid cursor');
  }

  if (!parsed || typeof parsed !== 'object') throw badRequest('Invalid cursor');
  const record = parsed as { t?: unknown; id?: unknown };
  if (typeof record.t !== 'string' || typeof record.id !== 'string') throw badRequest('Invalid cursor');

  const createdAt = new Date(record.t);
  if (Number.isNaN(createdAt.getTime()) || !cursorId.safeParse(record.id).success) {
    throw badRequest('Invalid cursor');
  }

  return { createdAt, id: record.id };
}

export function olderThan(createdAt: PgColumn, id: PgColumn, cursor: PageCursor): SQL {
  const clause = or(lt(createdAt, cursor.createdAt), and(eq(createdAt, cursor.createdAt), lt(id, cursor.id)));
  if (!clause) throw badRequest('Invalid cursor');
  return clause;
}

export function pageOf<T extends { createdAt: Date; id: string }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const last = data.at(-1);
  return {
    data,
    hasMore,
    nextCursor: hasMore && last ? encodeCursor(last) : null,
  };
}

export function containsPattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}
