import { and, eq, isNull } from 'drizzle-orm';
import type { Request, RequestHandler, Response } from 'express';

import { db } from '../db/client.js';
import { apiKeys, type ApiKeyRole } from '../db/schema.js';
import { forbidden, unauthorized } from '../http/errors.js';
import { dummyKeyHash, extractPrefix, hashApiKey, hashesEqual } from './keys.js';

export type ApiKeyPrincipal = {
  id: string;
  name: string;
  role: ApiKeyRole;
  prefix: string;
};

export async function requireAuth(req: Request, _res: Response, next: (error?: unknown) => void): Promise<void> {
  try {
    const header = req.header('authorization');
    if (!header) {
      next(unauthorized('A bearer API key is required'));
      return;
    }

    const match = /^Bearer\s+(\S+)$/i.exec(header);
    const token = match?.[1];
    if (!token) {
      next(unauthorized('Authorization must use the Bearer scheme'));
      return;
    }

    const prefix = extractPrefix(token);
    const actual = hashApiKey(token);
    if (!prefix) {
      hashesEqual(actual, dummyKeyHash());
      next(unauthorized('Invalid API key'));
      return;
    }

    const rows = await db
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        role: apiKeys.role,
        prefix: apiKeys.prefix,
        keyHash: apiKeys.keyHash,
      })
      .from(apiKeys)
      .where(and(eq(apiKeys.prefix, prefix), isNull(apiKeys.revokedAt)))
      .limit(1);

    const row = rows[0];
    const matches = hashesEqual(actual, row?.keyHash ?? dummyKeyHash());
    if (!row || !matches) {
      next(unauthorized('Invalid API key'));
      return;
    }

    req.apiKey = { id: row.id, name: row.name, role: row.role, prefix: row.prefix };
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAdmin(): RequestHandler {
  return (req, _res, next) => {
    if (!req.apiKey) {
      next(unauthorized('A bearer API key is required'));
      return;
    }
    if (req.apiKey.role !== 'admin') {
      next(forbidden('This API key is not allowed to change data'));
      return;
    }
    next();
  };
}
