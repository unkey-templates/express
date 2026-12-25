import { Router, type Response } from 'express';

import { decodeCursor, pageOf } from '../db/pagination.js';
import type { SampleData, SampleTask } from '../demo/sample-data.js';
import { loadDemoData } from '../demo/store.js';
import { notFound } from '../http/errors.js';
import { presentComment, presentLabel, presentProject, presentTask } from '../http/present.js';
import {
  commentListQuerySchema,
  commentListSchema,
  labelListQuerySchema,
  labelListSchema,
  projectIdParams,
  projectListQuerySchema,
  projectListSchema,
  taskIdParams,
  taskListQuerySchema,
  taskListSchema,
  taskSchema,
} from '../http/schemas.js';
import { withValidation } from '../http/validate.js';
import { jsonResponse, problemResponse, registry } from '../openapi/registry.js';

/**
 * Public, read-only copies of the `/v1` list routes over the sample workspace. They sit
 * outside `/v1/`, so the gateway's Key Auth policy does not cover them. Keep them GET
 * only, and keep them on sample rows: see `loadDemoData`.
 */
export const demoRouter = Router({ caseSensitive: true });

const DEMO_DESCRIPTION = 'Public and read-only. Returns sample data in the same shape as the /v1 route.';

registry.registerPath({
  method: 'get',
  path: '/demo/projects',
  tags: ['Demo'],
  summary: 'List sample projects',
  operationId: 'listDemoProjects',
  description: DEMO_DESCRIPTION,
  request: { query: projectListQuerySchema },
  responses: {
    200: jsonResponse('A page of sample projects.', projectListSchema),
    400: problemResponse('The cursor is not valid.'),
    422: problemResponse('A query parameter failed validation.'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/demo/projects/{projectId}/tasks',
  tags: ['Demo'],
  summary: 'List tasks in a sample project',
  operationId: 'listDemoTasks',
  description: DEMO_DESCRIPTION,
  request: { params: projectIdParams, query: taskListQuerySchema },
  responses: {
    200: jsonResponse('A page of sample tasks.', taskListSchema),
    400: problemResponse('The cursor is not valid.'),
    404: problemResponse('No sample project has this id.'),
    422: problemResponse('A parameter failed validation.'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/demo/tasks/{taskId}',
  tags: ['Demo'],
  summary: 'Get a sample task',
  operationId: 'getDemoTask',
  description: DEMO_DESCRIPTION,
  request: { params: taskIdParams },
  responses: {
    200: jsonResponse('The sample task.', taskSchema),
    404: problemResponse('No sample task has this id.'),
    422: problemResponse('The task id is not a UUID.'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/demo/tasks/{taskId}/comments',
  tags: ['Demo'],
  summary: 'List comments on a sample task',
  operationId: 'listDemoComments',
  description: DEMO_DESCRIPTION,
  request: { params: taskIdParams, query: commentListQuerySchema },
  responses: {
    200: jsonResponse('A page of sample comments.', commentListSchema),
    400: problemResponse('The cursor is not valid.'),
    404: problemResponse('No sample task has this id.'),
    422: problemResponse('A parameter failed validation.'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/demo/labels',
  tags: ['Demo'],
  summary: 'List sample labels',
  operationId: 'listDemoLabels',
  description: DEMO_DESCRIPTION,
  request: { query: labelListQuerySchema },
  responses: {
    200: jsonResponse('A page of sample labels.', labelListSchema),
    400: problemResponse('The cursor is not valid.'),
    422: problemResponse('A query parameter failed validation.'),
  },
});

type Dated = { id: string; createdAt: Date };

function byNewest(left: Dated, right: Dated): number {
  const byDate = right.createdAt.getTime() - left.createdAt.getTime();
  if (byDate !== 0 || left.id === right.id) return byDate;
  return left.id < right.id ? 1 : -1;
}

/** The in-memory version of the `/v1` query: newest first, resumed after the cursor row. */
function pageRows<T extends Dated>(rows: T[], query: { cursor?: string | undefined; limit: number }) {
  const sorted = [...rows].sort(byNewest);
  if (!query.cursor) return pageOf(sorted.slice(0, query.limit + 1), query.limit);
  const cursor = decodeCursor(query.cursor);
  return pageOf(sorted.filter((row) => byNewest(cursor, row) < 0).slice(0, query.limit + 1), query.limit);
}

function matches(q: string | undefined, ...fields: (string | null)[]): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  return fields.some((field) => field?.toLowerCase().includes(needle));
}

function presentSampleTask(task: SampleTask, data: SampleData) {
  return presentTask(task, data.labels.filter((label) => task.labelIds.includes(label.id)).map(presentLabel));
}

function requireSampleTask(data: SampleData, taskId: string): SampleTask {
  const task = data.tasks.find((row) => row.id === taskId);
  if (!task) throw notFound('Task not found');
  return task;
}

async function demoData(res: Response): Promise<SampleData> {
  const { data, source } = await loadDemoData();
  res.setHeader('X-Demo-Source', source);
  return data;
}

demoRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

demoRouter.get(
  '/projects',
  withValidation({ query: projectListQuerySchema }, async (_req, res, { query }) => {
    const data = await demoData(res);
    const rows = data.projects.filter(
      (row) => (!query.status || row.status === query.status) && matches(query.q, row.name, row.description),
    );
    const page = pageRows(rows, query);
    res.json({ data: page.data.map(presentProject), nextCursor: page.nextCursor, hasMore: page.hasMore });
  }),
);

demoRouter.get(
  '/projects/:projectId/tasks',
  withValidation({ params: projectIdParams, query: taskListQuerySchema }, async (_req, res, { params, query }) => {
    const data = await demoData(res);
    if (!data.projects.some((row) => row.id === params.projectId)) throw notFound('Project not found');
    const rows = data.tasks.filter(
      (row) =>
        row.projectId === params.projectId &&
        (!query.status || row.status === query.status) &&
        (!query.priority || row.priority === query.priority) &&
        (!query.label || row.labelIds.includes(query.label)) &&
        matches(query.q, row.title, row.description),
    );
    const page = pageRows(rows, query);
    res.json({ data: page.data.map((row) => presentSampleTask(row, data)), nextCursor: page.nextCursor, hasMore: page.hasMore });
  }),
);

demoRouter.get(
  '/tasks/:taskId',
  withValidation({ params: taskIdParams }, async (_req, res, { params }) => {
    const data = await demoData(res);
    res.json(presentSampleTask(requireSampleTask(data, params.taskId), data));
  }),
);

demoRouter.get(
  '/tasks/:taskId/comments',
  withValidation({ params: taskIdParams, query: commentListQuerySchema }, async (_req, res, { params, query }) => {
    const data = await demoData(res);
    requireSampleTask(data, params.taskId);
    const rows = data.comments.filter((row) => row.taskId === params.taskId && matches(query.q, row.body));
    const page = pageRows(rows, query);
    res.json({ data: page.data.map(presentComment), nextCursor: page.nextCursor, hasMore: page.hasMore });
  }),
);

demoRouter.get(
  '/labels',
  withValidation({ query: labelListQuerySchema }, async (_req, res, { query }) => {
    const data = await demoData(res);
    const page = pageRows(data.labels.filter((row) => matches(query.q, row.name)), query);
    res.json({ data: page.data.map(presentLabel), nextCursor: page.nextCursor, hasMore: page.hasMore });
  }),
);
