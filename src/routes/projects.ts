import { and, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import { Router } from 'express';

import { requirePermission, TASKS_READ, TASKS_WRITE } from '../auth/middleware.js';
import { db } from '../db/client.js';
import { containsPattern, decodeCursor, olderThan, pageOf } from '../db/pagination.js';
import { requireProject } from '../db/reads.js';
import { projects } from '../db/schema.js';
import { notFound, serverError } from '../http/errors.js';
import { presentProject } from '../http/present.js';
import {
  createProjectSchema,
  nullableText,
  projectIdParams,
  projectListQuerySchema,
  projectListSchema,
  projectSchema,
  updateProjectSchema,
} from '../http/schemas.js';
import { withValidation } from '../http/validate.js';
import { bearerSecurity, jsonResponse, problemResponse, registry } from '../openapi/registry.js';
import { createTaskHandler, listTasksHandler } from './tasks.js';

export const projectsRouter = Router({ caseSensitive: true });

registry.registerPath({
  method: 'get',
  path: '/v1/projects',
  tags: ['Projects'],
  summary: 'List projects',
  operationId: 'listProjects',
  security: bearerSecurity,
  request: { query: projectListQuerySchema },
  responses: {
    200: jsonResponse('A page of projects.', projectListSchema),
    400: problemResponse('The cursor is not valid.'),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    422: problemResponse('A query parameter failed validation.'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/projects',
  tags: ['Projects'],
  summary: 'Create a project',
  operationId: 'createProject',
  security: bearerSecurity,
  request: { body: { content: { 'application/json': { schema: createProjectSchema } } } },
  responses: {
    201: jsonResponse('The created project.', projectSchema),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    415: problemResponse('The request body is not application/json.'),
    422: problemResponse('The body failed validation.'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/projects/{projectId}',
  tags: ['Projects'],
  summary: 'Get a project',
  operationId: 'getProject',
  security: bearerSecurity,
  request: { params: projectIdParams },
  responses: {
    200: jsonResponse('The project.', projectSchema),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    404: problemResponse('No project has this id.'),
    422: problemResponse('The project id is not a UUID.'),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/v1/projects/{projectId}',
  tags: ['Projects'],
  summary: 'Update a project',
  operationId: 'updateProject',
  security: bearerSecurity,
  request: {
    params: projectIdParams,
    body: { content: { 'application/json': { schema: updateProjectSchema } } },
  },
  responses: {
    200: jsonResponse('The updated project.', projectSchema),
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    404: problemResponse('No project has this id.'),
    415: problemResponse('The request body is not application/json.'),
    422: problemResponse('The request failed validation.'),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/v1/projects/{projectId}',
  tags: ['Projects'],
  summary: 'Delete a project',
  operationId: 'deleteProject',
  description: 'Deletes the project and its tasks and comments.',
  security: bearerSecurity,
  request: { params: projectIdParams },
  responses: {
    204: { description: 'The project was deleted.' },
    401: problemResponse('X-Unkey-Principal is missing or malformed.'),
    403: problemResponse('The key is missing tasks.write.'),
    404: problemResponse('No project has this id.'),
    422: problemResponse('The project id is not a UUID.'),
  },
});

projectsRouter.get(
  '/',
  requirePermission(TASKS_READ),
  withValidation({ query: projectListQuerySchema }, async (_req, res, { query }) => {
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(projects.status, query.status));
    if (query.q) {
      const pattern = containsPattern(query.q);
      const search = or(ilike(projects.name, pattern), ilike(projects.description, pattern));
      if (search) filters.push(search);
    }
    if (query.cursor) filters.push(olderThan(projects.createdAt, projects.id, decodeCursor(query.cursor)));

    const rows = await db
      .select()
      .from(projects)
      .where(filters.length > 0 ? and(...filters) : undefined)
      .orderBy(desc(projects.createdAt), desc(projects.id))
      .limit(query.limit + 1);

    const page = pageOf(rows, query.limit);
    res.json({
      data: page.data.map((row) => presentProject(row)),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    });
  }),
);

projectsRouter.post(
  '/',
  requirePermission(TASKS_WRITE),
  withValidation({ body: createProjectSchema }, async (_req, res, { body }) => {
    const inserted = await db
      .insert(projects)
      .values({
        name: body.name,
        description: nullableText(body.description),
        status: body.status ?? 'active',
      })
      .returning();
    const row = inserted[0];
    if (!row) throw serverError('Project was not created');
    res.status(201).json(presentProject(row));
  }),
);

projectsRouter.get(
  '/:projectId',
  requirePermission(TASKS_READ),
  withValidation({ params: projectIdParams }, async (_req, res, { params }) => {
    res.json(presentProject(await requireProject(params.projectId)));
  }),
);

projectsRouter.patch(
  '/:projectId',
  requirePermission(TASKS_WRITE),
  withValidation({ params: projectIdParams, body: updateProjectSchema }, async (_req, res, { params, body }) => {
    await requireProject(params.projectId);
    const updated = await db
      .update(projects)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: nullableText(body.description) } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        updatedAt: new Date(),
      })
      .where(eq(projects.id, params.projectId))
      .returning();
    const row = updated[0];
    if (!row) throw notFound('Project not found');
    res.json(presentProject(row));
  }),
);

projectsRouter.delete(
  '/:projectId',
  requirePermission(TASKS_WRITE),
  withValidation({ params: projectIdParams }, async (_req, res, { params }) => {
    const deleted = await db.delete(projects).where(eq(projects.id, params.projectId)).returning({ id: projects.id });
    if (!deleted[0]) throw notFound('Project not found');
    res.status(204).send();
  }),
);

projectsRouter.get('/:projectId/tasks', requirePermission(TASKS_READ), listTasksHandler);
projectsRouter.post('/:projectId/tasks', requirePermission(TASKS_WRITE), createTaskHandler);
