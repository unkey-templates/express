import { and, desc, eq, ilike, type SQL } from 'drizzle-orm';
import { Router } from 'express';

import { requirePermission, TASKS_READ, TASKS_WRITE } from '../auth/middleware.js';
import { db } from '../db/client.js';
import { containsPattern, decodeCursor, olderThan, pageOf } from '../db/pagination.js';
import { requireLabel } from '../db/reads.js';
import { labels } from '../db/schema.js';
import { conflict, isUniqueViolation, notFound, serverError } from '../http/errors.js';
import { presentLabel } from '../http/present.js';
import {
  createLabelSchema,
  labelIdParams,
  labelListQuerySchema,
  labelListSchema,
  labelSchema,
  updateLabelSchema,
} from '../http/schemas.js';
import { withValidation } from '../http/validate.js';
import { bearerSecurity, jsonResponse, problemResponse, registry } from '../openapi/registry.js';

export const labelsRouter = Router({ caseSensitive: true });

registry.registerPath({
  method: 'get',
  path: '/v1/labels',
  tags: ['Labels'],
  summary: 'List labels',
  operationId: 'listLabels',
  security: bearerSecurity,
  request: { query: labelListQuerySchema },
  responses: {
    200: jsonResponse('A page of labels.', labelListSchema),
    400: problemResponse('The cursor is not valid.'),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    422: problemResponse('A query parameter failed validation.'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/labels',
  tags: ['Labels'],
  summary: 'Create a label',
  operationId: 'createLabel',
  security: bearerSecurity,
  request: { body: { content: { 'application/json': { schema: createLabelSchema } } } },
  responses: {
    201: jsonResponse('The created label.', labelSchema),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    409: problemResponse('A label with this name already exists.'),
    415: problemResponse('The request body is not application/json.'),
    422: problemResponse('The body failed validation.'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/labels/{labelId}',
  tags: ['Labels'],
  summary: 'Get a label',
  operationId: 'getLabel',
  security: bearerSecurity,
  request: { params: labelIdParams },
  responses: {
    200: jsonResponse('The label.', labelSchema),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    404: problemResponse('No label has this id.'),
    422: problemResponse('The label id is not a UUID.'),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/v1/labels/{labelId}',
  tags: ['Labels'],
  summary: 'Update a label',
  operationId: 'updateLabel',
  security: bearerSecurity,
  request: {
    params: labelIdParams,
    body: { content: { 'application/json': { schema: updateLabelSchema } } },
  },
  responses: {
    200: jsonResponse('The updated label.', labelSchema),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    404: problemResponse('No label has this id.'),
    409: problemResponse('A label with this name already exists.'),
    415: problemResponse('The request body is not application/json.'),
    422: problemResponse('The request failed validation.'),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/v1/labels/{labelId}',
  tags: ['Labels'],
  summary: 'Delete a label',
  operationId: 'deleteLabel',
  description: 'Removes the label from any tasks that use it. Tasks themselves stay.',
  security: bearerSecurity,
  request: { params: labelIdParams },
  responses: {
    204: { description: 'The label was deleted.' },
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    404: problemResponse('No label has this id.'),
    422: problemResponse('The label id is not a UUID.'),
  },
});

labelsRouter.get(
  '/',
  requirePermission(TASKS_READ),
  withValidation({ query: labelListQuerySchema }, async (_req, res, { query }) => {
    const filters: SQL[] = [];
    if (query.q) filters.push(ilike(labels.name, containsPattern(query.q)));
    if (query.cursor) filters.push(olderThan(labels.createdAt, labels.id, decodeCursor(query.cursor)));

    const rows = await db
      .select()
      .from(labels)
      .where(filters.length > 0 ? and(...filters) : undefined)
      .orderBy(desc(labels.createdAt), desc(labels.id))
      .limit(query.limit + 1);
    const page = pageOf(rows, query.limit);
    res.json({
      data: page.data.map((row) => presentLabel(row)),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    });
  }),
);

labelsRouter.post(
  '/',
  requirePermission(TASKS_WRITE),
  withValidation({ body: createLabelSchema }, async (_req, res, { body }) => {
    try {
      const inserted = await db.insert(labels).values({ name: body.name, color: body.color }).returning();
      const row = inserted[0];
      if (!row) throw serverError('Label was not created');
      res.status(201).json(presentLabel(row));
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict(`A label named "${body.name}" already exists`);
      throw error;
    }
  }),
);

labelsRouter.get(
  '/:labelId',
  requirePermission(TASKS_READ),
  withValidation({ params: labelIdParams }, async (_req, res, { params }) => {
    res.json(presentLabel(await requireLabel(params.labelId)));
  }),
);

labelsRouter.patch(
  '/:labelId',
  requirePermission(TASKS_WRITE),
  withValidation({ params: labelIdParams, body: updateLabelSchema }, async (_req, res, { params, body }) => {
    await requireLabel(params.labelId);
    try {
      const updated = await db
        .update(labels)
        .set({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.color !== undefined ? { color: body.color } : {}),
        })
        .where(eq(labels.id, params.labelId))
        .returning();
      const row = updated[0];
      if (!row) throw notFound('Label not found');
      res.json(presentLabel(row));
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict(`A label named "${body.name ?? 'that'}" already exists`);
      throw error;
    }
  }),
);

labelsRouter.delete(
  '/:labelId',
  requirePermission(TASKS_WRITE),
  withValidation({ params: labelIdParams }, async (_req, res, { params }) => {
    const deleted = await db.delete(labels).where(eq(labels.id, params.labelId)).returning({ id: labels.id });
    if (!deleted[0]) throw notFound('Label not found');
    res.status(204).send();
  }),
);
