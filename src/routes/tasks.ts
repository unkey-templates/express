import { and, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { Router } from 'express';

import { requirePermission, TASKS_READ, TASKS_WRITE } from '../auth/middleware.js';
import { db } from '../db/client.js';
import { containsPattern, decodeCursor, olderThan, pageOf } from '../db/pagination.js';
import { requireProject, requireTask } from '../db/reads.js';
import { labels, taskLabels, tasks } from '../db/schema.js';
import { notFound, serverError, unprocessable } from '../http/errors.js';
import { labelsForTasks, presentTask, presentTaskRow } from '../http/present.js';
import {
  createTaskSchema,
  nullableText,
  projectIdParams,
  taskIdParams,
  taskListQuerySchema,
  taskListSchema,
  taskSchema,
  updateTaskSchema,
} from '../http/schemas.js';
import { withValidation } from '../http/validate.js';
import { bearerSecurity, jsonResponse, problemResponse, registry } from '../openapi/registry.js';
import { commentsRouter } from './comments.js';

export const tasksRouter = Router({ caseSensitive: true });

registry.registerPath({
  method: 'get',
  path: '/v1/projects/{projectId}/tasks',
  tags: ['Tasks'],
  summary: 'List tasks in a project',
  operationId: 'listTasks',
  security: bearerSecurity,
  request: {
    params: projectIdParams,
    query: taskListQuerySchema,
  },
  responses: {
    200: jsonResponse('A page of tasks.', taskListSchema),
    400: problemResponse('The cursor is not valid.'),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    404: problemResponse('No project has this id.'),
    422: problemResponse('A parameter failed validation.'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/projects/{projectId}/tasks',
  tags: ['Tasks'],
  summary: 'Create a task',
  operationId: 'createTask',
  security: bearerSecurity,
  request: {
    params: projectIdParams,
    body: { content: { 'application/json': { schema: createTaskSchema } } },
  },
  responses: {
    201: jsonResponse('The created task.', taskSchema),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    404: problemResponse('No project has this id.'),
    415: problemResponse('The request body is not application/json.'),
    422: problemResponse('The request failed validation, or a label id does not exist.'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/tasks/{taskId}',
  tags: ['Tasks'],
  summary: 'Get a task',
  operationId: 'getTask',
  security: bearerSecurity,
  request: { params: taskIdParams },
  responses: {
    200: jsonResponse('The task.', taskSchema),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    404: problemResponse('No task has this id.'),
    422: problemResponse('The task id is not a UUID.'),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/v1/tasks/{taskId}',
  tags: ['Tasks'],
  summary: 'Update a task',
  operationId: 'updateTask',
  security: bearerSecurity,
  request: {
    params: taskIdParams,
    body: { content: { 'application/json': { schema: updateTaskSchema } } },
  },
  responses: {
    200: jsonResponse('The updated task.', taskSchema),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    404: problemResponse('No task has this id.'),
    415: problemResponse('The request body is not application/json.'),
    422: problemResponse('The request failed validation, or a label id does not exist.'),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/v1/tasks/{taskId}',
  tags: ['Tasks'],
  summary: 'Delete a task',
  operationId: 'deleteTask',
  description: 'Deletes the task and its comments.',
  security: bearerSecurity,
  request: { params: taskIdParams },
  responses: {
    204: { description: 'The task was deleted.' },
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    404: problemResponse('No task has this id.'),
    422: problemResponse('The task id is not a UUID.'),
  },
});

async function uniqueLabelIds(labelIds: string[]): Promise<string[]> {
  const unique = [...new Set(labelIds)];
  if (unique.length === 0) return unique;
  const found = await db.select({ id: labels.id }).from(labels).where(inArray(labels.id, unique));
  if (found.length !== unique.length) {
    throw unprocessable('One or more labels do not exist', [
      { path: 'body.labelIds', message: 'Unknown label id' },
    ]);
  }
  return unique;
}

export const listTasksHandler = withValidation(
  { params: projectIdParams, query: taskListQuerySchema },
  async (_req, res, { params, query }) => {
    await requireProject(params.projectId);

    const filters: SQL[] = [eq(tasks.projectId, params.projectId)];
    if (query.status) filters.push(eq(tasks.status, query.status));
    if (query.priority) filters.push(eq(tasks.priority, query.priority));
    if (query.label) {
      filters.push(sql`exists (
        select 1 from ${taskLabels}
        where ${taskLabels.taskId} = ${tasks.id}
          and ${taskLabels.labelId} = ${query.label}
      )`);
    }
    if (query.q) {
      const pattern = containsPattern(query.q);
      const search = or(ilike(tasks.title, pattern), ilike(tasks.description, pattern));
      if (search) filters.push(search);
    }
    if (query.cursor) filters.push(olderThan(tasks.createdAt, tasks.id, decodeCursor(query.cursor)));

    const rows = await db
      .select()
      .from(tasks)
      .where(and(...filters))
      .orderBy(desc(tasks.createdAt), desc(tasks.id))
      .limit(query.limit + 1);

    const page = pageOf(rows, query.limit);
    const grouped = await labelsForTasks(page.data.map((row) => row.id));
    res.json({
      data: page.data.map((row) => presentTask(row, grouped.get(row.id) ?? [])),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    });
  },
);

export const createTaskHandler = withValidation(
  { params: projectIdParams, body: createTaskSchema },
  async (_req, res, { params, body }) => {
    await requireProject(params.projectId);
    const labelIds = await uniqueLabelIds(body.labelIds ?? []);

    const created = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(tasks)
        .values({
          projectId: params.projectId,
          title: body.title,
          description: nullableText(body.description),
          status: body.status ?? 'todo',
          priority: body.priority ?? 'medium',
        })
        .returning();
      const row = inserted[0];
      if (!row) throw serverError('Task was not created');
      if (labelIds.length > 0) {
        await tx.insert(taskLabels).values(labelIds.map((labelId) => ({ taskId: row.id, labelId })));
      }
      return row;
    });

    res.status(201).json(await presentTaskRow(created));
  },
);

tasksRouter.get(
  '/:taskId',
  requirePermission(TASKS_READ),
  withValidation({ params: taskIdParams }, async (_req, res, { params }) => {
    res.json(await presentTaskRow(await requireTask(params.taskId)));
  }),
);

tasksRouter.patch(
  '/:taskId',
  requirePermission(TASKS_WRITE),
  withValidation({ params: taskIdParams, body: updateTaskSchema }, async (_req, res, { params, body }) => {
    await requireTask(params.taskId);
    const labelIds = body.labelIds === undefined ? undefined : await uniqueLabelIds(body.labelIds);

    const updated = await db.transaction(async (tx) => {
      const rows = await tx
        .update(tasks)
        .set({
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.description !== undefined ? { description: nullableText(body.description) } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.priority !== undefined ? { priority: body.priority } : {}),
          updatedAt: new Date(),
        })
        .where(eq(tasks.id, params.taskId))
        .returning();
      const row = rows[0];
      if (!row) throw notFound('Task not found');

      if (labelIds !== undefined) {
        await tx.delete(taskLabels).where(eq(taskLabels.taskId, row.id));
        if (labelIds.length > 0) {
          await tx.insert(taskLabels).values(labelIds.map((labelId) => ({ taskId: row.id, labelId })));
        }
      }
      return row;
    });

    res.json(await presentTaskRow(updated));
  }),
);

tasksRouter.delete(
  '/:taskId',
  requirePermission(TASKS_WRITE),
  withValidation({ params: taskIdParams }, async (_req, res, { params }) => {
    const deleted = await db.delete(tasks).where(eq(tasks.id, params.taskId)).returning({ id: tasks.id });
    if (!deleted[0]) throw notFound('Task not found');
    res.status(204).send();
  }),
);

tasksRouter.use('/:taskId/comments', commentsRouter);
