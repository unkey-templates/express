import { and, desc, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';

import { requireAdmin } from '../auth/middleware.js';
import { generateApiKey } from '../auth/keys.js';
import { db } from '../db/client.js';
import { decodeCursor, olderThan, pageOf } from '../db/pagination.js';
import { apiKeys } from '../db/schema.js';
import { notFound } from '../http/errors.js';
import { presentApiKey } from '../http/present.js';
import { apiKeyIdParams, apiKeyListSchema, createdApiKeySchema, createApiKeySchema, listQuerySchema } from '../http/schemas.js';
import { withValidation } from '../http/validate.js';
import { bearerSecurity, jsonResponse, problemResponse, registry } from '../openapi/registry.js';

export const keysRouter = Router();

registry.registerPath({
  method: 'get',
  path: '/v1/auth/keys',
  tags: ['Auth'],
  summary: 'List API keys',
  operationId: 'listApiKeys',
  security: bearerSecurity,
  request: { query: listQuerySchema },
  responses: {
    200: jsonResponse('Active API keys. The secret itself is never returned.', apiKeyListSchema),
    401: problemResponse('Missing or invalid API key.'),
    403: problemResponse('Only admin keys can list keys.'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/auth/keys',
  tags: ['Auth'],
  summary: 'Create an API key',
  operationId: 'createApiKey',
  security: bearerSecurity,
  request: {
    body: { content: { 'application/json': { schema: createApiKeySchema } } },
  },
  responses: {
    201: jsonResponse('The new key. Copy the key field now. It is not stored or shown again.', createdApiKeySchema),
    401: problemResponse('Missing or invalid API key.'),
    403: problemResponse('Only admin keys can create keys.'),
    422: problemResponse('The body failed validation.'),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/v1/auth/keys/{keyId}',
  tags: ['Auth'],
  summary: 'Revoke an API key',
  operationId: 'revokeApiKey',
  security: bearerSecurity,
  request: { params: apiKeyIdParams },
  responses: {
    204: { description: 'The key was revoked.' },
    401: problemResponse('Missing or invalid API key.'),
    403: problemResponse('Only admin keys can revoke keys.'),
    404: problemResponse('No active key has this id.'),
    422: problemResponse('The key id is not a UUID.'),
  },
});

keysRouter.use(requireAdmin());

keysRouter.get(
  '/',
  withValidation({ query: listQuerySchema }, async (_req, res, { query }) => {
    const filters = [isNull(apiKeys.revokedAt)];
    if (query.cursor) filters.push(olderThan(apiKeys.createdAt, apiKeys.id, decodeCursor(query.cursor)));

    const rows = await db
      .select()
      .from(apiKeys)
      .where(and(...filters))
      .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id))
      .limit(query.limit + 1);

    const page = pageOf(rows, query.limit);
    res.json({
      data: page.data.map((row) => presentApiKey(row)),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    });
  }),
);

keysRouter.post(
  '/',
  withValidation({ body: createApiKeySchema }, async (_req, res, { body }) => {
    const generated = generateApiKey(body.role ?? 'reader');
    const inserted = await db
      .insert(apiKeys)
      .values({
        name: body.name,
        prefix: generated.prefix,
        keyHash: generated.keyHash,
        role: generated.role,
      })
      .returning();

    const row = inserted[0];
    if (!row) throw notFound('API key was not created');

    res.status(201).json({ ...presentApiKey(row), key: generated.key });
  }),
);

keysRouter.delete(
  '/:keyId',
  withValidation({ params: apiKeyIdParams }, async (_req, res, { params }) => {
    const revoked = await db
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.id, params.keyId), isNull(apiKeys.revokedAt)))
      .returning({ id: apiKeys.id });

    if (!revoked[0]) throw notFound('API key not found');
    res.status(204).send();
  }),
);
