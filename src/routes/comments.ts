import { and, desc, eq, ilike, type SQL } from 'drizzle-orm';
import { Router } from 'express';

import { commentAuthor, requirePermission, TASKS_READ, TASKS_WRITE } from '../auth/middleware.js';
import { db } from '../db/client.js';
import { containsPattern, decodeCursor, olderThan, pageOf } from '../db/pagination.js';
import { requireComment, requireTask } from '../db/reads.js';
import { comments } from '../db/schema.js';
import { notFound, serverError } from '../http/errors.js';
import { presentComment } from '../http/present.js';
import {
  commentListQuerySchema,
  commentListSchema,
  commentParams,
  commentSchema,
  createCommentSchema,
  taskIdParams,
  updateCommentSchema,
} from '../http/schemas.js';
import { withValidation } from '../http/validate.js';
import { bearerSecurity, jsonResponse, problemResponse, registry } from '../openapi/registry.js';

export const commentsRouter = Router({ mergeParams: true, caseSensitive: true });

registry.registerPath({
  method: 'get',
  path: '/v1/tasks/{taskId}/comments',
  tags: ['Comments'],
  summary: 'List comments on a task',
  operationId: 'listComments',
  security: bearerSecurity,
  request: { params: taskIdParams, query: commentListQuerySchema },
  responses: {
    200: jsonResponse('A page of comments.', commentListSchema),
    400: problemResponse('The cursor is not valid.'),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    404: problemResponse('No task has this id.'),
    422: problemResponse('A parameter failed validation.'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/tasks/{taskId}/comments',
  tags: ['Comments'],
  summary: 'Add a comment',
  operationId: 'createComment',
  security: bearerSecurity,
  request: {
    params: taskIdParams,
    body: { content: { 'application/json': { schema: createCommentSchema } } },
  },
  responses: {
    201: jsonResponse('The created comment.', commentSchema),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    404: problemResponse('No task has this id.'),
    415: problemResponse('The request body is not application/json.'),
    422: problemResponse('The request failed validation.'),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/v1/tasks/{taskId}/comments/{commentId}',
  tags: ['Comments'],
  summary: 'Update a comment',
  operationId: 'updateComment',
  security: bearerSecurity,
  request: {
    params: commentParams,
    body: { content: { 'application/json': { schema: updateCommentSchema } } },
  },
  responses: {
    200: jsonResponse('The updated comment.', commentSchema),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    404: problemResponse('No comment has this id on this task.'),
    415: problemResponse('The request body is not application/json.'),
    422: problemResponse('The request failed validation.'),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/v1/tasks/{taskId}/comments/{commentId}',
  tags: ['Comments'],
  summary: 'Delete a comment',
  operationId: 'deleteComment',
  security: bearerSecurity,
  request: { params: commentParams },
  responses: {
    204: { description: 'The comment was deleted.' },
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    404: problemResponse('No comment has this id on this task.'),
    422: problemResponse('An id is not a UUID.'),
  },
});

commentsRouter.get(
  '/',
  requirePermission(TASKS_READ),
  withValidation({ params: taskIdParams, query: commentListQuerySchema }, async (_req, res, { params, query }) => {
    await requireTask(params.taskId);
    const filters: SQL[] = [eq(comments.taskId, params.taskId)];
    if (query.q) {
      const search = ilike(comments.body, containsPattern(query.q));
      filters.push(search);
    }
    if (query.cursor) filters.push(olderThan(comments.createdAt, comments.id, decodeCursor(query.cursor)));

    const rows = await db
      .select()
      .from(comments)
      .where(and(...filters))
      .orderBy(desc(comments.createdAt), desc(comments.id))
      .limit(query.limit + 1);
    const page = pageOf(rows, query.limit);
    res.json({
      data: page.data.map((row) => presentComment(row)),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    });
  }),
);

commentsRouter.post(
  '/',
  requirePermission(TASKS_WRITE),
  withValidation({ params: taskIdParams, body: createCommentSchema }, async (req, res, { params, body }) => {
    await requireTask(params.taskId);
    const inserted = await db
      .insert(comments)
      .values({ taskId: params.taskId, body: body.body, authorName: commentAuthor(req, body.authorName) })
      .returning();
    const row = inserted[0];
    if (!row) throw serverError('Comment was not created');
    res.status(201).json(presentComment(row));
  }),
);

commentsRouter.patch(
  '/:commentId',
  requirePermission(TASKS_WRITE),
  withValidation({ params: commentParams, body: updateCommentSchema }, async (_req, res, { params, body }) => {
    await requireComment(params.taskId, params.commentId);
    const updated = await db
      .update(comments)
      .set({
        ...(body.body !== undefined ? { body: body.body } : {}),
        ...(body.authorName !== undefined ? { authorName: body.authorName } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(comments.id, params.commentId), eq(comments.taskId, params.taskId)))
      .returning();
    const row = updated[0];
    if (!row) throw notFound('Comment not found');
    res.json(presentComment(row));
  }),
);

commentsRouter.delete(
  '/:commentId',
  requirePermission(TASKS_WRITE),
  withValidation({ params: commentParams }, async (_req, res, { params }) => {
    const deleted = await db
      .delete(comments)
      .where(and(eq(comments.id, params.commentId), eq(comments.taskId, params.taskId)))
      .returning({ id: comments.id });
    if (!deleted[0]) throw notFound('Comment not found');
    res.status(204).send();
  }),
);
